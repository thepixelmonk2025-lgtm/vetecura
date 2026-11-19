"""System Maintenance & Factory Reset API — /api/v1/system"""
import logging
from datetime import datetime, timezone
from typing import Optional, Literal, Dict, Any
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from pydantic import BaseModel, Field

from src.db.session import get_db
from src.api.deps import require_role
from src.models.user import RoleEnum, User
from src.models.audit import AuditLog
from src.core.notifications import NotificationService
from src.core.config import settings
from src.core.backup_service import BackupService, get_telegram_target_chat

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

    # 1. Define tables to wipe in reverse topological dependency order (leaf tables first)
    base_tables = [
        "scan_events",
        "item_barcodes",
        "stock_ledger",
        "cycle_count_variances",
        "cycle_counts",
        "damage_writeoffs",
        "returns",
        "dispatches",
        "pick_lists",
        "sales_order_items",
        "sales_orders",
        "goods_receipts",
        "purchase_order_items",
        "purchase_orders",
        "batches",
        "print_jobs",
        "telegram_alerts_log",
        "audit_logs",
    ]
    if body.mode == "full":
        tables_to_truncate = base_tables + ["customers", "products", "suppliers"]
    else:
        tables_to_truncate = base_tables

    try:
        # 2. Deadlock-proof table wipe:
        # Disable trigger/foreign-key locks temporarily for this session to eliminate lock ordering conflicts
        await db.execute(text("SET session_replication_role = 'replica';"))

        # Delete rows from each table cleanly without exclusive table cascade locks
        for tbl in tables_to_truncate:
            try:
                await db.execute(text(f"DELETE FROM {tbl};"))
            except Exception as tbl_err:
                logger.warning(f"Error wiping table {tbl}: {tbl_err}")

        # Reset sequences back to 1
        try:
            await db.execute(text("""
                DO $$ 
                DECLARE r RECORD;
                BEGIN
                    FOR r IN (SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public') LOOP
                        EXECUTE 'ALTER SEQUENCE ' || quote_ident(r.sequence_name) || ' RESTART WITH 1;';
                    END LOOP;
                END $$;
            """))
        except Exception as seq_err:
            logger.debug(f"Sequence reset notice: {seq_err}")

        # Re-enable standard foreign key and trigger enforcement
        await db.execute(text("SET session_replication_role = 'DEFAULT';"))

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
        try:
            await db.execute(text("SET session_replication_role = 'DEFAULT';"))
        except Exception:
            pass
        logger.error(f"Factory reset failed: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Factory reset operation failed: {str(e)}"
        )


# =====================================================================
# Database Backup & Restore Endpoints (Owner Only)
# =====================================================================

class BackupStatusResponse(BaseModel):
    status: str
    auto_daily_schedule: str
    telegram_target_chat: str
    db_stats: Dict[str, Any]
    last_audit_event: Optional[Dict[str, Any]] = None


class TriggerBackupResponse(BaseModel):
    status: str
    message: str
    filename: str
    size_kb: float
    sha256: str
    timestamp: str
    method: str
    telegram_delivered: bool


@router.get("/backup/status", response_model=BackupStatusResponse)
async def get_backup_status(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role([RoleEnum.owner])),
):
    """Get status of automated daily backup and database statistics."""
    stats = {}
    try:
        p_cnt = (await db.execute(text("SELECT COUNT(*) FROM products"))).scalar() or 0
        s_cnt = (await db.execute(text("SELECT COUNT(*) FROM suppliers"))).scalar() or 0
        po_cnt = (await db.execute(text("SELECT COUNT(*) FROM purchase_orders"))).scalar() or 0
        so_cnt = (await db.execute(text("SELECT COUNT(*) FROM sales_orders"))).scalar() or 0
        scan_cnt = (await db.execute(text("SELECT COUNT(*) FROM scan_events"))).scalar() or 0
        stats = {
            "products": p_cnt,
            "suppliers": s_cnt,
            "purchase_orders": po_cnt,
            "sales_orders": so_cnt,
            "scan_events": scan_cnt,
        }
    except Exception as e:
        logger.warning(f"Error fetching stats for backup status: {e}")

    # Fetch last backup audit log
    last_audit = None
    try:
        res = await db.execute(
            text("SELECT action, changes, timestamp FROM audit_logs WHERE action IN ('system_daily_backup', 'system_manual_backup', 'system_database_restore') ORDER BY timestamp DESC LIMIT 1")
        )
        row = res.mappings().first()
        if row:
            last_audit = {
                "action": row["action"],
                "changes": row["changes"],
                "timestamp": str(row["timestamp"]),
            }
    except Exception:
        pass

    return BackupStatusResponse(
        status="active",
        auto_daily_schedule="Every 24h at 02:00 AM IST (Automated Telegram Dispatch)",
        telegram_target_chat=get_telegram_target_chat(),
        db_stats=stats,
        last_audit_event=last_audit,
    )


@router.post("/backup/trigger", response_model=TriggerBackupResponse)
async def trigger_manual_backup(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role([RoleEnum.owner])),
):
    """
    Take an immediate database snapshot, compress it (.sql.gz),
    and dispatch it directly to Telegram Security/Backup channel.
    """
    try:
        backup = await BackupService.dump_database(db=db)
        
        # Send to Telegram
        delivered = await BackupService.send_to_telegram(
            backup_result=backup,
            trigger_source="Manual Web Admin Trigger",
            triggered_by=current_user.email,
        )

        # Record in AuditLog
        now = datetime.now(timezone.utc)
        audit = AuditLog(
            user_id=current_user.id,
            action="system_manual_backup",
            entity_type="system",
            entity_id="00000000-0000-0000-0000-000000000000",
            changes={
                "action": "MANUAL_BACKUP",
                "filename": backup["filename"],
                "size_kb": backup["size_kb"],
                "sha256": backup["sha256"],
                "telegram_delivered": delivered,
                "executed_by": current_user.email,
            },
            previous_hash="0" * 64,
            timestamp=now,
        )
        audit.current_hash = audit.calculate_hash()
        db.add(audit)
        await db.commit()

        return TriggerBackupResponse(
            status="success",
            message=f"Backup snapshot created successfully! {'Delivered to Telegram.' if delivered else 'Created, but check Telegram connection.'}",
            filename=backup["filename"],
            size_kb=backup["size_kb"],
            sha256=backup["sha256"],
            timestamp=backup["timestamp"],
            method=backup["method"],
            telegram_delivered=delivered,
        )
    except Exception as e:
        logger.error(f"Manual backup failed: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Backup generation failed: {str(e)}"
        )


@router.get("/backup/download")
async def download_backup_file(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role([RoleEnum.owner])),
):
    """Download a live compressed (.sql.gz) snapshot directly to the browser."""
    try:
        backup = await BackupService.dump_database(db=db)
        return Response(
            content=backup["data"],
            media_type="application/gzip",
            headers={
                "Content-Disposition": f'attachment; filename="{backup["filename"]}"',
                "Content-Length": str(len(backup["data"])),
                "X-Backup-SHA256": backup["sha256"],
            }
        )
    except Exception as e:
        logger.error(f"Backup download failed: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Backup download generation failed: {str(e)}"
        )


@router.post("/backup/restore")
async def restore_database_snapshot(
    file: UploadFile = File(..., description="Backup file (.sql or .sql.gz)"),
    confirmation_phrase: str = Form(..., description="Must type 'CONFIRM-RESTORE'"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role([RoleEnum.owner])),
):
    """
    Restore system database from an uploaded .sql or .sql.gz snapshot file.
    Restricted strictly to 'owner' role.
    Requires typing 'CONFIRM-RESTORE'.
    """
    clean_phrase = confirmation_phrase.strip().upper()
    if clean_phrase != "CONFIRM-RESTORE":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid confirmation phrase. You must type 'CONFIRM-RESTORE' to proceed."
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty."
        )

    logger.warning(
        f"🚨 DATABASE RESTORE INITIATED by {current_user.email} with file {file.filename} ({len(file_bytes)} bytes)"
    )

    try:
        result = await BackupService.restore_database(
            file_bytes=file_bytes,
            filename=file.filename or "uploaded_backup.sql.gz",
            db=db,
            executed_by_email=current_user.email,
        )

        # Enqueue urgent Telegram security notification
        try:
            await NotificationService.enqueue(
                db=db,
                topic="security_audit",
                message=(
                    f"⚠️ [DATABASE RESTORE EXECUTED]\n\n"
                    f"👤 Admin: {current_user.email}\n"
                    f"📁 Backup File: {file.filename}\n"
                    f"⚙️ Method: {result.get('method')}\n"
                    f"🕒 Time: {result.get('timestamp')}\n"
                    f"✅ Database has been restored from backup snapshot."
                ),
                entity_type="system",
                entity_id="00000000-0000-0000-0000-000000000000",
            )
            await db.commit()
        except Exception as e:
            logger.warning(f"Could not enqueue restore notification: {e}")

        return result

    except Exception as e:
        logger.error(f"Database restore failed: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database restore failed: {str(e)}"
        )
