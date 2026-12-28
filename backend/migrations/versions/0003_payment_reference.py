"""Add the UPI or card payment reference to bills."""

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("bills", sa.Column("payment_reference", sa.String(100)))


def downgrade() -> None:
    raise NotImplementedError("Refusing to drop payment references")
