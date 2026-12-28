"""Alembic setup. Uses the same DATABASE_URL as the application."""

from alembic import context
from sqlalchemy import text

import models
from database import engine


def run_migrations() -> None:
    with engine.connect() as connection:
        context.configure(
            connection=connection, target_metadata=models.Base.metadata
        )
        with context.begin_transaction():
            if connection.dialect.name == "postgresql":
                # Several server instances may start at once; let one migrate.
                connection.execute(text("SELECT pg_advisory_xact_lock(727001)"))
            context.run_migrations()


if context.is_offline_mode():
    raise SystemExit("Offline (--sql) mode is not supported")
run_migrations()
