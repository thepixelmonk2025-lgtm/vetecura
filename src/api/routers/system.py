"""System Maintenance & Factory Reset API — /api/v1/system"""
import logging
from datetime import datetime, timezone
from typing import Optional, Literal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from pydantic import BaseModel, Field

from src.db.session import get_db
from src.api.deps import require_role
from src.models.user import RoleEnum, User
from src.models.audit import AuditLog
from src.core.notifications import NotificationService
from src.core.config import settings

router = APIRouter()
logger = logging.getLogger("vetecura.system")


class FactoryResetRequest(BaseModel):
    confirmation_phrase: str = Field(..., description="Must exactly match 'CONFIRM-FACTORY-RESET'")
    mode: Literal["full", "transactions_only"] = Field(
        "full",
        description="'full': Wipe all test inventory, orders, barcodes AND catalog (products/suppliers/customers).\n'transactions_only': Wipe inventory, orders, and barcodes but keep product/supplier/customer master data."
    )
    reason: Optional[str] = Field("Production deployment reset", description="Audit justification for factory reset")


class FactoryResetResponse(BaseModel):
    status: str
    message: str
    mode: str
    timestamp: str
    wiped_tables: list[str]
    retained_admin: str


@router.post("/factory-reset", response_model=FactoryResetResponse)
async def factory_reset_system(
    body: FactoryResetRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role([RoleEnum.owner])),
):
    """
    DANGER ZONE: Factory Reset Vetecura IMS.
    Restricted strictly to 'owner' (Admin) role.
    
    Wipes out test transactions, scans, barcodes, ledger records, and orders
    so the system is 100% clean and ready for live production use from zero.
    
    Requires typing 'CONFIRM-FACTORY-RESET' to prevent accidental execution.
    """
    clean_phrase = body.confirmation_phrase.strip().upper()
    if clean_phrase != "CONFIRM-FACTORY-RESET":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid confirmation phrase. You must type 'CONFIRM-FACTORY-RESET' to proceed."
        )

    logger.warning(
        f"🚨 FACTORY RESET INITIATED by {current_user.email} (ID: {current_user.id}) | Mode: {body.mode}"
    )

    # 1. Define tables to truncate based on chosen mode
    if body.mode == "full":
        tables_to_truncate = [
            "scan_events",
            "item_barcodes",
            "stock_ledger",
            "batches",
            "goods_receipts",
            "purchase_order_items",
            "purchase_orders",
            "dispatches",
            "pick_lists",
            "sales_order_items",
            "sales_orders",
            "damage_writeoffs",
            "returns",
            "cycle_count_variances",
            "cycle_counts",
            "print_jobs",
            "telegram_alerts_log",
            "audit_logs",
            "customers",
            "products",
            "suppliers",
        ]
    else:  # transactions_only
        tables_to_truncate = [
            "scan_events",
            "item_barcodes",
            "stock_ledger",
            "batches",
            "goods_receipts",
            "purchase_order_items",
            "purchase_orders",
            "dispatches",
            "pick_lists",
            "sales_order_items",
            "sales_orders",
            "damage_writeoffs",
            "returns",
            "cycle_count_variances",
            "cycle_counts",
            "print_jobs",
            "telegram_alerts_log",
            "audit_logs",
        ]

    try:
        # 2. Truncate tables with CASCADE in PostgreSQL
        truncate_sql = f"TRUNCATE TABLE {', '.join(tables_to_truncate)} CASCADE;"
        await db.execute(text(truncate_sql))

        # 3. Ensure primary warehouse and default rack exist
        await db.execute(text("""
            INSERT INTO warehouses (id, name, address, is_damage_warehouse)
            SELECT '00000000-0000-0000-0000-000000000001', 'Main Warehouse', 'Warehouse Dock 1', false
            WHERE NOT EXISTS (SELECT 1 FROM warehouses WHERE name = 'Main Warehouse');
        """))
        await db.execute(text("""
            INSERT INTO racks (id, warehouse_id, code, capacity_units, qr_label_code)
            SELECT '00000000-0000-0000-0000-000000000002', 
                   (SELECT id FROM warehouses WHERE name = 'Main Warehouse' LIMIT 1), 
                   'RACK-A01', 500, 'RACK-A01-QR'
            WHERE NOT EXISTS (SELECT 1 FROM racks WHERE code = 'RACK-A01');
        """))

        # 4. Initialize clean SHA-256 genesis audit record
        now = datetime.now(timezone.utc)
        genesis_log = AuditLog(
            user_id=current_user.id,
            action="system_factory_reset",
            entity_type="system",
            entity_id="00000000-0000-0000-0000-000000000000",
            changes={
                "action": "FACTORY_RESET",
                "mode": body.mode,
                "reason": body.reason,
                "executed_by": current_user.email,
                "wiped_tables_count": len(tables_to_truncate),
                "status": "production_zero_state_ready",
            },
            previous_hash="0" * 64,
            timestamp=now,
        )
        genesis_log.current_hash = genesis_log.calculate_hash()
        db.add(genesis_log)
        await db.flush()

        # 5. Enqueue high-priority telegram alert
        try:
            await NotificationService.enqueue(
                db=db,
                topic="security_audit",
                message=(
                    f"🚨 [FACTORY RESET EXECUTED]\n\n"
                    f"👤 Admin: {current_user.email}\n"
                    f"⚙️ Mode: {body.mode.upper()}\n"
                    f"📝 Reason: {body.reason}\n"
                    f"✨ All test transactions and inventory wiped. System is in zero-state for production."
                ),
                entity_type="system",
                entity_id=genesis_log.id,
            )
        except Exception as e:
            logger.warning(f"Could not enqueue factory reset notification: {e}")

        await db.commit()

        # 6. Flush Redis cache / queue if available
        try:
            import redis.asyncio as aioredis
            r = aioredis.from_url(settings.REDIS_URL)
            await r.flushdb()
            await r.close()
        except Exception as e:
            logger.info(f"Redis flush notice during reset: {e}")

        logger.info(f"✅ Factory reset completed successfully by {current_user.email}")

        return FactoryResetResponse(
            status="success",
            message="Factory reset complete! System is clean and ready for production from zero.",
            mode=body.mode,
            timestamp=now.isoformat(),
            wiped_tables=tables_to_truncate,
            retained_admin=current_user.email,
        )

    except Exception as e:
        await db.rollback()
        logger.error(f"Factory reset failed: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Factory reset operation failed: {str(e)}"
        )
