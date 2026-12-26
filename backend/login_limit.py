"""Database-backed login rate limiting.

Attempts are stored in the database, not in memory, so the limits also hold
when the API runs as several serverless instances.
"""

from datetime import UTC, datetime, timedelta
import os

from fastapi import Request
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from models import LoginAttempt


WINDOW = timedelta(minutes=15)
MAX_PER_USERNAME_AND_IP = 5
# Higher, because all hospital computers may share one public IP address.
MAX_PER_IP = 30
# Limits guessing at one account from many different addresses.
MAX_PER_USERNAME = 50


def get_client_ip(request: Request) -> str:
    # Vercel overwrites X-Forwarded-For, so it can be trusted there. Elsewhere
    # a client could send any value and avoid the per-IP limits.
    if os.getenv("VERCEL"):
        forwarded_for = request.headers.get("x-forwarded-for", "")
        client_ip = forwarded_for.split(",")[0].strip()
        if client_ip:
            return client_ip[:64]
    return request.client.host[:64] if request.client else "unknown"


def _normalized(username: str) -> str:
    return username.strip().lower()[:100]


def register_attempt(db: Session, username: str, ip_address: str) -> bool:
    """Record a login attempt and return whether it may proceed.

    The attempt is saved before counting, so simultaneous requests cannot all
    pass the check before any of them has been recorded.
    """
    username = _normalized(username)
    now = datetime.now(UTC)
    cutoff = now - WINDOW

    db.execute(delete(LoginAttempt).where(LoginAttempt.attempted_at < cutoff))
    attempt = LoginAttempt(
        username=username, ip_address=ip_address, attempted_at=now
    )
    db.add(attempt)
    db.commit()

    same_username = LoginAttempt.username == username
    same_ip = LoginAttempt.ip_address == ip_address

    def count(*conditions) -> int:
        statement = select(func.count()).select_from(LoginAttempt)
        return db.scalar(
            statement.where(LoginAttempt.attempted_at >= cutoff, *conditions)
        )

    allowed = (
        count(same_username, same_ip) <= MAX_PER_USERNAME_AND_IP
        and count(same_ip) <= MAX_PER_IP
        and count(same_username) <= MAX_PER_USERNAME
    )
    if not allowed:
        # Refused attempts are not kept, so retrying does not extend the block.
        db.delete(attempt)
        db.commit()
    return allowed


def clear_attempts(db: Session, username: str, ip_address: str) -> None:
    """Forget this user's attempts from this address after a successful login."""
    db.execute(
        delete(LoginAttempt).where(
            LoginAttempt.username == _normalized(username),
            LoginAttempt.ip_address == ip_address,
        )
    )
    db.commit()
