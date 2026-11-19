import asyncio
import os
from typing import Optional
import httpx
from datetime import datetime, timezone, timedelta
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text
from src.models.notification import TelegramAlertLog
from src.models.audit import AuditLog
from src.core.backup_service import BackupService
from src.db.session import AsyncSessionLocal

from dotenv import load_dotenv
load_dotenv()

TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")
TELEGRAM_CHAT_ID = os.getenv("TELEGRAM_CHAT_ID")

# Multi-Group Routing: allows 3 separate groups for Operations, Alerts, and Security/Management
GROUP_CHAT_MAPPINGS = {
    "stock_in": os.getenv("TELEGRAM_CHAT_ID_OPERATIONS") or os.getenv("TELEGRAM_CHAT_ID_STOCK_IN") or "-1004442163700",
    "stock_out": os.getenv("TELEGRAM_CHAT_ID_OPERATIONS") or os.getenv("TELEGRAM_CHAT_ID_STOCK_OUT") or "-1004442163700",
    "inventory_alerts": os.getenv("TELEGRAM_CHAT_ID_ALERTS") or os.getenv("TELEGRAM_CHAT_ID_INVENTORY") or "-1004398380189",
    "security_audit": os.getenv("TELEGRAM_CHAT_ID_SECURITY") or os.getenv("TELEGRAM_CHAT_ID_OWNER") or "-1004497848747",
    "management_reports": os.getenv("TELEGRAM_CHAT_ID_SECURITY") or os.getenv("TELEGRAM_CHAT_ID_REPORTS") or os.getenv("TELEGRAM_CHAT_ID_OWNER") or "-1004497848747",
}

TOPIC_MAPPINGS = {
    "stock_in": os.getenv("TELEGRAM_TOPIC_ID_STOCK_IN"),
    "stock_out": os.getenv("TELEGRAM_TOPIC_ID_STOCK_OUT"),
    "inventory_alerts": os.getenv("TELEGRAM_TOPIC_ID_ALERTS"),
    "security_audit": os.getenv("TELEGRAM_TOPIC_ID_SECURITY"),
    "management_reports": os.getenv("TELEGRAM_TOPIC_ID_REPORTS")
}

class TelegramAlertWorker:
    """
    Background worker that polls queued alerts and sends them via the Telegram Bot API.
    Supports routing across multiple groups or forum topics.
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    async def process_queue(self) -> int:
        res = await self.db.execute(
            select(TelegramAlertLog).where(TelegramAlertLog.status == "queued")
        )
        alerts = res.scalars().all()
        processed = 0

        if not alerts:
            return 0

        async with httpx.AsyncClient() as client:
            for alert in alerts:
                # Determine target Chat ID (Group specific -> Fallback default)
                target_chat_id = GROUP_CHAT_MAPPINGS.get(alert.topic) or TELEGRAM_CHAT_ID

                if not TELEGRAM_BOT_TOKEN or not target_chat_id:
                    print(f"TELEGRAM_BOT_TOKEN or target chat ID missing for topic '{alert.topic}'. Marking as failed.")
                    alert.status = "failed"
                    alert.message = "[Missing Credentials] " + alert.message
                    processed += 1
                    continue
                
                url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
                payload = {
                    "chat_id": target_chat_id,
                    "text": f"<b>[{alert.topic.upper()}]</b>\n\n{alert.message}",
                    "parse_mode": "HTML",
                }
                
                # Apply Topic mapping if configured
                topic_id = TOPIC_MAPPINGS.get(alert.topic)
                if topic_id:
                    payload["message_thread_id"] = int(topic_id)
                
                try:
                    response = await client.post(url, json=payload, timeout=10.0)
                    response.raise_for_status()
                    
                    alert.status = "sent"
                    alert.sent_at = datetime.now(timezone.utc)
                except httpx.HTTPStatusError as e:
                    err_data = {}
                    try:
                        err_data = e.response.json()
                    except Exception:
                        pass

                    # 1. Automatic Supergroup Migration Handling
                    migrate_to = err_data.get("parameters", {}).get("migrate_to_chat_id")
                    if migrate_to:
                        new_chat_id = str(migrate_to)
                        print(f"Telegram chat migrated from {target_chat_id} to supergroup {new_chat_id}. Retrying...")
                        payload["chat_id"] = new_chat_id
                        GROUP_CHAT_MAPPINGS[alert.topic] = new_chat_id
                        try:
                            migrated_res = await client.post(url, json=payload, timeout=10.0)
                            migrated_res.raise_for_status()
                            alert.status = "sent"
                            alert.sent_at = datetime.now(timezone.utc)
                            processed += 1
                            continue
                        except Exception as mg_err:
                            print(f"Failed to deliver to migrated supergroup: {mg_err}")

                    # 2. Fallback: if Telegram rejects due to HTML entity formatting, strip tags and send as plain text
                    if e.response.status_code == 400:
                        import re
                        plain_text = re.sub(r'<[^>]+>', '', payload["text"])
                        payload["text"] = plain_text
                        payload.pop("parse_mode", None)
                        try:
                            fallback_res = await client.post(url, json=payload, timeout=10.0)
                            fallback_res.raise_for_status()
                            alert.status = "sent"
                            alert.sent_at = datetime.now(timezone.utc)
                        except Exception as fb_err:
                            alert.status = "failed"
                            desc = err_data.get("description", str(fb_err))
                            alert.message += f"\n[Error: {desc}]"
                    else:
                        alert.status = "failed"
                        desc = err_data.get("description", str(e))
                        alert.message += f"\n[Error: {desc}]"
                except Exception as e:
                    print(f"Failed to send Telegram message: {e}")
                    alert.status = "failed"
                    alert.message += f"\n[Error: {str(e)}]"
                
                processed += 1
        
        await self.db.commit()
        return processed


_last_backup_date: Optional[str] = None


async def check_and_run_daily_backup(db: AsyncSession):
    """
    Checks if today's automated database backup has run.
    Runs strictly ONCE per day during the 02:00 AM IST window.
    """
    global _last_backup_date
    ist_tz = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist_tz)
    today_date_str = now_ist.strftime("%Y-%m-%d")

    # If already performed today, skip immediately
    if _last_backup_date == today_date_str:
        return

    # Trigger only at 02:00 AM IST (2:00 AM to 2:59 AM)
    if now_ist.hour == 2:
        try:
            today_start_utc = datetime(now_ist.year, now_ist.month, now_ist.day, tzinfo=ist_tz).astimezone(timezone.utc)
            res = await db.execute(
                text("SELECT COUNT(*) FROM audit_logs WHERE action = 'system_daily_backup' AND timestamp >= :since"),
                {"since": today_start_utc}
            )
            count = res.scalar() or 0
            if count > 0:
                _last_backup_date = today_date_str
                return

            print(f"⏰ [Daily Backup] Triggering automated daily backup for {today_date_str}...")
            _last_backup_date = today_date_str

            backup = await BackupService.dump_database(db=db)
            delivered = await BackupService.send_to_telegram(
                backup_result=backup,
                trigger_source="Automated Daily Schedule (02:00 AM IST)",
                triggered_by="telegram_worker",
            )

            # Retrieve admin user_id to satisfy foreign key requirement
            admin_res = await db.execute(
                text("SELECT id FROM users WHERE role = 'owner' LIMIT 1")
            )
            admin_id = admin_res.scalar()
            if not admin_id:
                any_user = await db.execute(text("SELECT id FROM users LIMIT 1"))
                admin_id = any_user.scalar()

            now_utc = datetime.now(timezone.utc)
            audit = AuditLog(
                user_id=admin_id,
                action="system_daily_backup",
                entity_type="system",
                entity_id="00000000-0000-0000-0000-000000000000",
                changes={
                    "action": "DAILY_AUTO_BACKUP",
                    "date": today_date_str,
                    "filename": backup["filename"],
                    "size_kb": backup["size_kb"],
                    "sha256": backup["sha256"],
                    "telegram_delivered": delivered,
                },
                previous_hash="0" * 64,
                timestamp=now_utc,
            )
            audit.current_hash = audit.calculate_hash()
            db.add(audit)
            await db.commit()
            print(f"✅ [Daily Backup] Automated backup complete. Telegram delivered: {delivered}")
        except Exception as e:
            print(f"❌ [Daily Backup] Error during automated daily backup: {e}")


async def main():
    print("🚀 Telegram Worker starting with Daily Backup scheduler...")
    last_backup_check = 0.0

    while True:
        try:
            async with AsyncSessionLocal() as db:
                worker = TelegramAlertWorker(db)
                processed = await worker.process_queue()
                if processed > 0:
                    print(f"Processed {processed} Telegram alerts.")

                # Check daily backup every ~60 seconds
                loop_time = asyncio.get_event_loop().time()
                if loop_time - last_backup_check > 60:
                    last_backup_check = loop_time
                    await check_and_run_daily_backup(db)

        except Exception as e:
            print(f"Error in Telegram worker loop: {e}")
        
        await asyncio.sleep(5)

if __name__ == "__main__":
    asyncio.run(main())
