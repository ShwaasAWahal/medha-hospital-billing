"""FastAPI application entry point."""

from contextlib import asynccontextmanager
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import crud
from auth import hash_password
from config import get_settings
from sqlalchemy.orm import Session
from database import SessionLocal
from models import EmployeeRole
from routes import router
import audit


settings = get_settings()


def initialize_settings(db: Session) -> None:
    from models import HospitalSetting
    import os

    defaults = {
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

    for key, val in defaults.items():
        existing = db.get(HospitalSetting, key)
        if existing is None:
            db.add(HospitalSetting(key=key, value=val))
    db.commit()


def initialize_database() -> None:
    # Creates missing tables and columns; does nothing if already up to date.
    command.upgrade(Config(Path(__file__).with_name("alembic.ini")), "head")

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
)
app.include_router(router)
