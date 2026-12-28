"""FastAPI application entry point."""

from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import crud
from auth import hash_password
from config import get_settings
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import Session
from database import SessionLocal
from models import EmployeeRole, HospitalSetting
from routes import router
import audit


settings = get_settings()
BACKEND_FOLDER = Path(__file__).parent


def default_settings() -> dict[str, str]:
    return {
        "name": os.getenv("VITE_HOSPITAL_NAME", "MEDHA HOSPITAL"),
        "address": os.getenv("VITE_HOSPITAL_ADDRESS", "Hospital Address"),
        "city": "City",
        "state": "State",
        "pin": "PIN",
        "phone": os.getenv("VITE_HOSPITAL_PHONE", "+91 XXXXX XXXXX"),
        "email": os.getenv("VITE_HOSPITAL_EMAIL", "billing@hospital.example"),
        "gstin": os.getenv("VITE_HOSPITAL_GSTIN", "GSTIN Placeholder"),
        "tax_rate": os.getenv("VITE_TAX_RATE_PERCENT", "18"),
    }


def initialize_settings(db: Session) -> None:
    for key, val in default_settings().items():
        existing = db.get(HospitalSetting, key)
        if existing is None:
            db.add(HospitalSetting(key=key, value=val))
    db.commit()


def is_database_ready(db: Session) -> bool:
    """Check with one query whether the setup below can be skipped.

    Startup happens while a user waits, so the usual case must be quick.
    Migration files are named by revision: 0001_..., 0002_... and so on.
    """
    latest_revision = max(
        (path.name.split("_")[0]
        for path in (BACKEND_FOLDER / "migrations" / "versions").glob("[0-9]*.py")),
        default="",
    )
    try:
        revision, has_employees, setting_count = db.execute(
            text(
                "SELECT (SELECT version_num FROM alembic_version),"
                " EXISTS (SELECT 1 FROM employees),"
                " (SELECT count(*) FROM hospital_settings WHERE key = ANY(:keys))"
            ),
            {"keys": list(default_settings())},
        ).one()
    except ProgrammingError:  # The tables do not exist yet.
        return False
    # A newer revision is fine: it means an older app version was restored.
    return (
        revision is not None
        and revision >= latest_revision
        and has_employees
        and setting_count == len(default_settings())
    )


def initialize_database() -> None:
    with SessionLocal() as db:
        if is_database_ready(db):
            return

    # Imported only when needed, because it slows down every start.
    from alembic import command
    from alembic.config import Config

    # Creates missing tables and columns; does nothing if already up to date.
    command.upgrade(Config(BACKEND_FOLDER / "alembic.ini"), "head")

    with SessionLocal() as db:
        initialize_settings(db)

    if not settings.initial_admin_username:
        return

    with SessionLocal() as db:
        # Only for first-time setup. Checking for the username instead would
        # recreate this account after an admin renamed or deleted it.
        if not crud.get_all_employees(db, limit=1):
            crud.create_employee(
                db,
                {
                    "username": settings.initial_admin_username,
                    "password_hash": hash_password(settings.initial_admin_password),
                    "full_name": settings.initial_admin_full_name,
                    "role": EmployeeRole.ADMIN,
                },
            )


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(title=settings.app_name, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    max_age=7200,
)
app.include_router(router)


@app.get("/health", tags=["health"])
def health() -> dict[str, str]:
    """Wakes the server and its database connection before they are needed."""
    with SessionLocal() as db:
        db.execute(text("SELECT 1"))
    return {"status": "ok"}
