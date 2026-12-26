"""Initial tables.

Every step is skipped if it already exists, because databases created before
Alembic was added already contain these tables.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def _created_at() -> sa.Column:
    return sa.Column(
        "created_at",
        sa.DateTime(timezone=True),
        server_default=sa.func.now(),
        nullable=False,
    )


def _index(table: str, column: str, unique: bool = False) -> None:
    op.create_index(
        f"ix_{table}_{column}", table, [column], unique=unique, if_not_exists=True
    )


def upgrade() -> None:
    role = postgresql.ENUM(
        "Admin", "Receptionist", name="employee_role", create_type=False
    )
    role.create(op.get_bind(), checkfirst=True)

    op.create_table(
        "employees",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("username", sa.String(100), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("full_name", sa.String(150), nullable=False),
        sa.Column("role", role, nullable=False),
        _created_at(),
        if_not_exists=True,
    )
    _index("employees", "username", unique=True)

    op.create_table(
        "patients",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("patient_code", sa.String(50), nullable=False),
        sa.Column("full_name", sa.String(150), nullable=False),
        sa.Column("gender", sa.String(30), nullable=False),
        sa.Column("age", sa.Integer(), nullable=False),
        sa.Column("phone", sa.String(20)),
        sa.Column("address", sa.Text()),
        _created_at(),
        if_not_exists=True,
    )
    _index("patients", "patient_code", unique=True)

    op.create_table(
        "bills",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("invoice_number", sa.String(50), nullable=False),
        sa.Column(
            "patient_id", sa.Integer(), sa.ForeignKey("patients.id"), nullable=False
        ),
        sa.Column(
            "employee_id", sa.Integer(), sa.ForeignKey("employees.id"), nullable=False
        ),
        sa.Column("subtotal", sa.Numeric(12, 2), nullable=False),
        sa.Column("discount", sa.Numeric(12, 2), nullable=False),
        sa.Column("tax", sa.Numeric(12, 2), nullable=False),
        sa.Column("grand_total", sa.Numeric(12, 2), nullable=False),
        sa.Column("payment_mode", sa.String(50), nullable=False),
        _created_at(),
        if_not_exists=True,
    )
    _index("bills", "invoice_number", unique=True)
    _index("bills", "patient_id")
    _index("bills", "employee_id")

    op.create_table(
        "bill_items",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "bill_id",
            sa.Integer(),
            sa.ForeignKey("bills.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("service_name", sa.String(200), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.Numeric(12, 2), nullable=False),
        sa.Column("total", sa.Numeric(12, 2), nullable=False),
        if_not_exists=True,
    )
    _index("bill_items", "bill_id")

    op.create_table(
        "services",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("price", sa.Numeric(12, 2), nullable=False),
        if_not_exists=True,
    )
    _index("services", "name", unique=True)

    op.create_table(
        "hospital_settings",
        sa.Column("key", sa.String(100), primary_key=True),
        sa.Column("value", sa.Text(), nullable=False),
        if_not_exists=True,
    )

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("employee_id", sa.Integer()),
        sa.Column("action", sa.String(50), nullable=False),
        sa.Column("target_table", sa.String(100), nullable=False),
        sa.Column("target_id", sa.String(100), nullable=False),
        sa.Column("previous_state", sa.Text()),
        sa.Column("new_state", sa.Text()),
        sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False),
        if_not_exists=True,
    )

    op.create_table(
        "invoice_sequences",
        sa.Column("prefix", sa.String(100), primary_key=True),
        sa.Column("next_value", sa.Integer(), nullable=False),
        if_not_exists=True,
    )

    op.create_table(
        "login_attempts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("username", sa.String(100), nullable=False),
        sa.Column("ip_address", sa.String(64), nullable=False),
        sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=False),
        if_not_exists=True,
    )
    _index("login_attempts", "username")
    _index("login_attempts", "ip_address")
    _index("login_attempts", "attempted_at")


def downgrade() -> None:
    raise NotImplementedError("Refusing to drop the hospital's data")
