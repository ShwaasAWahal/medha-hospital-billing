"""Store bill percentages, cancellation details and the save request key.

All columns are nullable, so the previous app version keeps working while a new
one is being deployed.
"""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("bills", sa.Column("discount_percent", sa.Numeric(5, 2)))
    op.add_column("bills", sa.Column("tax_rate", sa.Numeric(5, 2)))
    op.add_column("bills", sa.Column("request_key", sa.String(64)))
    op.add_column("bills", sa.Column("cancelled_at", sa.DateTime(timezone=True)))
    op.add_column("bills", sa.Column("cancelled_by_id", sa.Integer()))
    op.add_column("bills", sa.Column("cancellation_reason", sa.String(255)))
    op.create_foreign_key(
        "bills_cancelled_by_id_fkey", "bills", "employees", ["cancelled_by_id"], ["id"]
    )
    op.create_index("ix_bills_request_key", "bills", ["request_key"], unique=True)


def downgrade() -> None:
    raise NotImplementedError("Refusing to drop cancellation records")
