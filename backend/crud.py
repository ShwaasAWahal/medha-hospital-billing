"""Database create, read, update, and delete operations."""

from collections.abc import Iterable, Callable, Mapping, Sequence
from datetime import UTC, date, datetime, time, timedelta, timezone
from decimal import Decimal
import threading
from typing import Any, TypeVar

from sqlalchemy import Select, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, contains_eager, joinedload, selectinload

from config import get_settings
from models import Bill, BillItem, Employee, EmployeeRole, Patient, Service, HospitalSetting, AuditLog, InvoiceSequence
from utils import calculate_bill, money


ModelType = TypeVar("ModelType", Bill, BillItem, Employee, Patient, Service, HospitalSetting, AuditLog, InvoiceSequence)

# The hospital's clock. India has no daylight saving time, so the offset is fixed.
HOSPITAL_TIMEZONE = timezone(timedelta(hours=5, minutes=30))

PATIENT_FIELDS = {
    "patient_code",
    "full_name",
    "gender",
    "age",
    "phone",
    "address",
}
BILL_CREATE_FIELDS = {
    "patient_id",
    "employee_id",
    "discount",
    "payment_mode",
    "payment_reference",
    "request_key",
}
BILL_UPDATE_FIELDS = {"patient_id", "discount", "payment_mode", "payment_reference"}
BILL_ITEM_FIELDS = {"service_name", "quantity", "unit_price"}
EMPLOYEE_FIELDS = {"username", "password_hash", "full_name", "role"}
SERVICE_FIELDS = {"name", "price"}


def _validated_values(
    values: Mapping[str, Any], allowed_fields: set[str]
) -> dict[str, Any]:
    unknown_fields = set(values) - allowed_fields
    if unknown_fields:
        names = ", ".join(sorted(unknown_fields))
        raise ValueError(f"Unsupported fields: {names}")
    return dict(values)


def _save(db: Session, instance: ModelType) -> ModelType:
    try:
        db.add(instance)
        db.commit()
        db.refresh(instance)
    except Exception:
        db.rollback()
        raise
    return instance


def _delete(db: Session, instance: ModelType) -> None:
    try:
        db.delete(instance)
        db.commit()
    except Exception:
        db.rollback()
        raise


def _apply_updates(
    db: Session,
    instance: ModelType,
    values: Mapping[str, Any],
    allowed_fields: set[str],
) -> ModelType:
    for field, value in _validated_values(values, allowed_fields).items():
        setattr(instance, field, value)
    return _save(db, instance)


def _with_pagination(
    statement: Select[Any], offset: int, limit: int | None
) -> Select[Any]:
    statement = statement.offset(offset)
    return statement.limit(limit) if limit is not None else statement


def _count(db: Session, statement: Select[Any]) -> int:
    return db.scalar(
        statement.with_only_columns(func.count(), maintain_column_froms=True)
    )


def _today() -> date:
    return datetime.now(HOSPITAL_TIMEZONE).date()


def _start_of(day: date) -> datetime:
    # Half-typed dates such as year 0002 would overflow when converted to UTC.
    day = min(max(day, date(1970, 1, 1)), date(2100, 1, 1))
    return datetime.combine(day, time.min, tzinfo=HOSPITAL_TIMEZONE)


def _patient_matches(query: str):
    return or_(
        Patient.full_name.icontains(query, autoescape=True),
        Patient.patient_code.icontains(query, autoescape=True),
        Patient.phone.icontains(query, autoescape=True),
    )


# Patients


def _highest_number(values: Iterable[str], prefix: str) -> int:
    """Return the highest number used after a prefix, or 0 if there is none."""
    suffixes = (value.removeprefix(prefix) for value in values)
    return max((int(suffix) for suffix in suffixes if suffix.isdigit()), default=0)


def _next_patient_code(db: Session) -> str:
    prefix = "P-"
    
    # Try to get the sequence from InvoiceSequence table with row-level lock
    seq_row = db.query(InvoiceSequence).filter(InvoiceSequence.prefix == prefix).with_for_update().first()
    if seq_row is None:
        # Initialize sequence from maximum digits suffix in current patients table
        statement = select(Patient.patient_code).where(Patient.patient_code.like(f"{prefix}%"))
        codes = db.scalars(statement).all()
        
        seq_row = InvoiceSequence(prefix=prefix, next_value=_highest_number(codes, prefix) + 1)
        try:
            with db.begin_nested():
                db.add(seq_row)
        except Exception:
            pass
            
        seq_row = db.query(InvoiceSequence).filter(InvoiceSequence.prefix == prefix).with_for_update().first()
        
    sequence = seq_row.next_value
    seq_row.next_value = sequence + 1
    db.flush()
    
    return f"{prefix}{sequence:05d}"


def create_patient(db: Session, values: Mapping[str, Any]) -> Patient:
    patient_values = dict(_validated_values(values, PATIENT_FIELDS))
    if not patient_values.get("patient_code"):
        patient_values["patient_code"] = _next_patient_code(db)
    patient = Patient(**patient_values)
    return _save(db, patient)


def update_patient(
    db: Session, patient_id: int, values: Mapping[str, Any]
) -> Patient | None:
    patient = db.get(Patient, patient_id)
    if patient is None:
        return None
    return _apply_updates(db, patient, values, PATIENT_FIELDS)


def delete_patient(db: Session, patient_id: int) -> bool:
    patient = db.get(Patient, patient_id)
    if patient is None:
        return False
    _delete(db, patient)
    return True


def search_patients_by_phone(db: Session, phone: str) -> list[Patient]:
    statement = select(Patient).where(Patient.phone == phone).order_by(Patient.id)
    return list(db.scalars(statement).all())


def get_patient_by_code(db: Session, patient_code: str) -> Patient | None:
    statement = select(Patient).where(Patient.patient_code == patient_code)
    return db.scalar(statement)


def get_patient_by_id(db: Session, patient_id: int) -> Patient | None:
    return db.get(Patient, patient_id)


def get_all_patients(
    db: Session, offset: int = 0, limit: int | None = None
) -> list[Patient]:
    statement = _with_pagination(
        select(Patient).order_by(Patient.id), offset, limit
    )
    return list(db.scalars(statement).all())


def search_patients(
    db: Session, query: str, offset: int, limit: int
) -> tuple[list[Patient], int]:
    statement = select(Patient)
    if query := query.strip():
        statement = statement.where(_patient_matches(query))
    page = _with_pagination(statement.order_by(Patient.id), offset, limit)
    return list(db.scalars(page).all()), _count(db, statement)


# Bills

_invoice_lock = threading.Lock()


def _get_financial_year(dt: datetime) -> str:
    # Financial year starts on April 1st
    if dt.month >= 4:
        start_year = dt.year
        end_year = (dt.year + 1) % 100
    else:
        start_year = dt.year - 1
        end_year = dt.year % 100
    return f"{start_year}-{end_year:02d}"


def _next_invoice_number(db: Session) -> str:
    with _invoice_lock:
        now = datetime.now(UTC)
        financial_year = _get_financial_year(now)
        
        # Get hospital name from database settings
        settings_dict = get_hospital_settings(db)
        hospital_name = settings_dict.get("name", "MEDHA HOSPITAL")
        hospital_code = "".join(c for c in hospital_name.split()[0] if c.isalnum() or c == ".").upper()

        prefix = f"{hospital_code}/{financial_year}/"
        
        # Find or create sequential row in invoice_sequences table with row-level locking
        seq_row = db.query(InvoiceSequence).filter(InvoiceSequence.prefix == prefix).with_for_update().first()
        if seq_row is None:
            # Continue after bills that were saved before this counter existed.
            numbers = db.scalars(
                select(Bill.invoice_number).where(Bill.invoice_number.like(f"{prefix}%"))
            ).all()
            first_value = _highest_number(numbers, prefix) + 1
            try:
                # Use a nested transaction/savepoint to handle concurrent inserts safely
                with db.begin_nested():
                    seq_row = InvoiceSequence(prefix=prefix, next_value=first_value)
                    db.add(seq_row)
            except Exception:
                # Concurrent insert completed in another thread/transaction
                pass
            
            # Select the newly created/existing row with row-level lock
            seq_row = db.query(InvoiceSequence).filter(InvoiceSequence.prefix == prefix).with_for_update().first()
            
        sequence = seq_row.next_value
        seq_row.next_value = sequence + 1
        db.flush()

        return f"{prefix}{sequence:04d}"


def _item_values(item: BillItem) -> dict[str, Any]:
    return {
        "service_name": item.service_name,
        "quantity": item.quantity,
        "unit_price": item.unit_price,
    }


def _set_bill_calculation(
    bill: Bill,
    calculated_items: Sequence[Mapping[str, Any]],
    totals: Mapping[str, Decimal],
) -> None:
    for item, calculated_item in zip(bill.items, calculated_items, strict=True):
        item.service_name = calculated_item["service_name"]
        item.quantity = calculated_item["quantity"]
        item.unit_price = calculated_item["unit_price"]
        item.total = calculated_item["total"]

    bill.subtotal = totals["subtotal"]
    bill.discount = totals["discount"]
    bill.tax = totals["tax"]
    bill.grand_total = totals["grand_total"]


def _current_tax_rate(db: Session) -> Decimal:
    return money(get_hospital_settings(db).get("tax_rate", "18"))


def _get_bill_by_request_key(db: Session, request_key: str | None) -> Bill | None:
    if request_key is None:
        return None
    return db.scalar(select(Bill).where(Bill.request_key == request_key))


def _clean_payment_reference(payment_mode: str, reference: str | None) -> str | None:
    """Cash has no reference, and an empty one is stored as NULL."""
    return None if payment_mode == "Cash" else (reference or None)


def _already_saved_bill(
    bill: Bill,
    bill_values: Mapping[str, Any],
    discount_percent: Decimal,
    calculated_items: Sequence[Mapping[str, Any]],
) -> Bill:
    """Return the bill saved by an earlier try, unless the details differ."""

    def item_keys(items):
        return sorted(
            (item["service_name"], item["quantity"], item["unit_price"])
            for item in items
        )

    is_same = (
        bill.patient_id == bill_values["patient_id"]
        and bill.payment_mode == bill_values["payment_mode"]
        and bill.payment_reference == bill_values["payment_reference"]
        and bill.effective_discount_percent == discount_percent
        and bill.cancelled_at is None
        and item_keys(_item_values(item) for item in bill.items)
        == item_keys(calculated_items)
    )
    if not is_same:
        raise ValueError(
            f"This bill was already saved as {bill.invoice_number} with different "
            "details. Open it from the Bills page instead of saving again."
        )
    return bill


def _ensure_list_prices(
    db: Session, calculated_items: Sequence[Mapping[str, Any]]
) -> None:
    prices = {
        service.name.strip(): service.price for service in get_all_services(db)
    }
    for item in calculated_items:
        name = item["service_name"]
        if name not in prices:
            raise ValueError(
                f'"{name}" is not in the service list. Ask an admin to add it.'
            )
        if item["unit_price"] != prices[name]:
            raise ValueError(
                f'The price of "{name}" is {prices[name]}. Only an admin can '
                "charge a different price. Check the total and save again."
            )


def create_bill(
    db: Session,
    values: Mapping[str, Any],
    items: Sequence[Mapping[str, Any]] | None = None,
    *,
    allow_custom_prices: bool = False,
) -> Bill:
    bill_values = _validated_values(values, BILL_CREATE_FIELDS)
    discount_percent = bill_values.pop("discount", Decimal("0.00"))
    request_key = bill_values.get("request_key")
    bill_values["payment_reference"] = _clean_payment_reference(
        bill_values["payment_mode"], bill_values.get("payment_reference")
    )
    raw_items = [
        _validated_values(item_values, BILL_ITEM_FIELDS)
        for item_values in (items or ())
    ]
    tax_rate = _current_tax_rate(db)
    calculated_items, totals = calculate_bill(raw_items, discount_percent, tax_rate)

    existing = _get_bill_by_request_key(db, request_key)
    if existing is None:
        if not allow_custom_prices:
            _ensure_list_prices(db, calculated_items)
        bill = Bill(
            invoice_number=_next_invoice_number(db),
            discount_percent=discount_percent,
            tax_rate=tax_rate,
            **bill_values,
            **totals,
        )
        bill.items = [BillItem(**item_values) for item_values in calculated_items]
        try:
            return _save(db, bill)
        except IntegrityError:
            # The same request may have been saved a moment ago by another process.
            existing = _get_bill_by_request_key(db, request_key)
            if existing is None:
                raise
    return _already_saved_bill(
        existing, bill_values, discount_percent, calculated_items
    )


def get_bill(db: Session, bill_id: int) -> Bill | None:
    statement = (
        select(Bill)
        .options(
            joinedload(Bill.patient),
            joinedload(Bill.employee),
            joinedload(Bill.cancelled_by),
            selectinload(Bill.items),
        )
        .where(Bill.id == bill_id)
    )
    return db.scalar(statement)


def get_all_bills(
    db: Session, offset: int = 0, limit: int | None = None
) -> list[Bill]:
    statement = _with_pagination(
        select(Bill)
        .options(selectinload(Bill.items), selectinload(Bill.cancelled_by))
        .order_by(Bill.id),
        offset,
        limit,
    )
    return list(db.scalars(statement).all())


# IDs rise with time and are always indexed, so they stand in for the date.
_INVOICE_ORDER = (func.length(Bill.invoice_number), Bill.invoice_number)
BILL_SORT_ORDERS = {
    "date-desc": (Bill.id.desc(),),
    "date-asc": (Bill.id,),
    "invoice-asc": _INVOICE_ORDER,
    "invoice-desc": tuple(column.desc() for column in _INVOICE_ORDER),
    "total-asc": (Bill.grand_total, Bill.id),
    "total-desc": (Bill.grand_total.desc(), Bill.id.desc()),
}


def search_bills(
    db: Session,
    *,
    invoice: str = "",
    patient: str = "",
    day: date | None = None,
    sort: str = "date-desc",
    offset: int = 0,
    limit: int,
) -> tuple[list[Bill], int]:
    statement = select(Bill).join(Bill.patient)
    if invoice := invoice.strip():
        statement = statement.where(
            or_(
                Bill.invoice_number.icontains(invoice, autoescape=True),
                Bill.payment_reference.icontains(invoice, autoescape=True),
            )
        )
    if patient := patient.strip():
        statement = statement.where(_patient_matches(patient))
    if day is not None:
        statement = statement.where(
            Bill.created_at >= _start_of(day),
            Bill.created_at < _start_of(day) + timedelta(days=1),
        )
    page = _with_pagination(
        statement.options(contains_eager(Bill.patient)).order_by(
            *BILL_SORT_ORDERS[sort]
        ),
        offset,
        limit,
    )
    return list(db.scalars(page).all()), _count(db, statement)


def get_dashboard_summary(db: Session) -> dict[str, Any]:
    today = _start_of(_today())
    revenue, bill_count = db.execute(
        select(func.coalesce(func.sum(Bill.grand_total), 0), func.count()).where(
            Bill.created_at >= today, Bill.cancelled_at.is_(None)
        )
    ).one()
    patient_count = db.scalar(
        select(func.count()).select_from(Patient).where(Patient.created_at >= today)
    )
    recent_bills = db.scalars(
        select(Bill)
        .options(joinedload(Bill.patient))
        .order_by(Bill.id.desc())
        .limit(5)
    ).all()
    return {
        "today_revenue": revenue,
        "bills_today": bill_count,
        "patients_today": patient_count,
        "recent_bills": list(recent_bills),
    }


def get_report_summary(db: Session) -> dict[str, Any]:
    """Revenue totals from bills that are not cancelled, in hospital time."""
    today = _today()
    week_start = today - timedelta(days=6)
    month_starts = []
    month = today.replace(day=1)
    for _ in range(6):
        month_starts.insert(0, month)
        month = (month - timedelta(days=1)).replace(day=1)

    active = Bill.cancelled_at.is_(None)
    total, bill_count = db.execute(
        select(func.coalesce(func.sum(Bill.grand_total), 0), func.count()).where(
            active
        )
    ).one()

    # A plain interval avoids depending on the database's time zone settings.
    bill_day = func.date(
        func.timezone("UTC", Bill.created_at)
        + HOSPITAL_TIMEZONE.utcoffset(None)
    ).label("bill_day")
    first_day = min(month_starts[0], week_start)
    by_day = {
        day: revenue
        for day, revenue in db.execute(
            select(bill_day, func.sum(Bill.grand_total))
            .where(active, Bill.created_at >= _start_of(first_day))
            .group_by(bill_day)
        )
    }

    def revenue_where(condition: Callable[[date], bool]) -> Decimal:
        return sum(
            (revenue for day, revenue in by_day.items() if condition(day)),
            Decimal("0.00"),
        )

    monthly = [
        {
            "start": start,
            "revenue": revenue_where(lambda day: day.replace(day=1) == start),
        }
        for start in month_starts
    ]
    return {
        "today_revenue": by_day.get(today, Decimal("0.00")),
        "weekly_revenue": revenue_where(lambda day: day >= week_start),
        "monthly_revenue": monthly[-1]["revenue"],
        "bill_count": bill_count,
        "average_bill_value": money(total / bill_count) if bill_count else Decimal("0.00"),
        "daily": [
            {
                "start": day,
                "revenue": by_day.get(day, Decimal("0.00")),
            }
            for day in (week_start + timedelta(days=index) for index in range(7))
        ],
        "monthly": monthly,
    }


def update_bill(
    db: Session, bill_id: int, values: Mapping[str, Any]
) -> Bill | None:
    bill_values = dict(_validated_values(values, BILL_UPDATE_FIELDS))
    bill = db.get(Bill, bill_id, with_for_update=True)
    if bill is None:
        return None
    if bill.cancelled_at is not None:
        raise ValueError("A cancelled bill cannot be edited")

    discount_percent = bill_values.pop("discount", bill.effective_discount_percent)
    for field, value in bill_values.items():
        setattr(bill, field, value)
    bill.payment_reference = _clean_payment_reference(
        bill.payment_mode, bill.payment_reference
    )

    # Amounts change only when the discount does, and always at the tax rate the
    # bill was made with, never at the rate currently in Settings.
    if discount_percent != bill.effective_discount_percent:
        tax_rate = bill.effective_tax_rate
        if tax_rate is None:
            tax_rate = _current_tax_rate(db)
        calculated_items, totals = calculate_bill(
            [_item_values(item) for item in bill.items], discount_percent, tax_rate
        )
        _set_bill_calculation(bill, calculated_items, totals)
        bill.discount_percent = discount_percent
        bill.tax_rate = tax_rate

    return _save(db, bill)


def cancel_bill(
    db: Session, bill_id: int, employee_id: int, reason: str
) -> Bill | None:
    """Mark a bill as cancelled. Bills are never deleted, so numbering has no gaps."""
    bill = db.get(Bill, bill_id, with_for_update=True)
    if bill is None:
        return None
    if bill.cancelled_at is not None:
        raise ValueError("This bill is already cancelled")
    bill.cancelled_at = datetime.now(UTC)
    bill.cancelled_by_id = employee_id
    bill.cancellation_reason = reason
    return _save(db, bill)


# Employees


def create_employee(db: Session, values: Mapping[str, Any]) -> Employee:
    employee = Employee(**_validated_values(values, EMPLOYEE_FIELDS))
    return _save(db, employee)


def _ensure_not_last_admin(db: Session, employee_id: int) -> None:
    # Lock the admin rows so two admins cannot remove each other simultaneously.
    admin_ids = db.scalars(
        select(Employee.id)
        .where(Employee.role == EmployeeRole.ADMIN)
        .order_by(Employee.id)
        .with_for_update()
    ).all()
    if list(admin_ids) == [employee_id]:
        raise ValueError("At least one admin account must remain")


def update_employee(
    db: Session, employee_id: int, values: Mapping[str, Any]
) -> Employee | None:
    employee = db.get(Employee, employee_id)
    if employee is None:
        return None
    if values.get("role", EmployeeRole.ADMIN) != EmployeeRole.ADMIN:
        _ensure_not_last_admin(db, employee_id)
    return _apply_updates(db, employee, values, EMPLOYEE_FIELDS)


def delete_employee(db: Session, employee_id: int) -> bool:
    employee = db.get(Employee, employee_id)
    if employee is None:
        return False
    _ensure_not_last_admin(db, employee_id)
    _delete(db, employee)
    return True


def get_all_employees(
    db: Session, offset: int = 0, limit: int | None = None
) -> list[Employee]:
    statement = _with_pagination(
        select(Employee).order_by(Employee.id), offset, limit
    )
    return list(db.scalars(statement).all())


def get_employee_by_id(db: Session, employee_id: int) -> Employee | None:
    return db.get(Employee, employee_id)


def get_employee_by_username(db: Session, username: str) -> Employee | None:
    statement = select(Employee).where(Employee.username == username)
    return db.scalar(statement)


# Services

def create_service(db: Session, values: Mapping[str, Any]) -> Service:
    service = Service(**_validated_values(values, SERVICE_FIELDS))
    return _save(db, service)


def update_service(
    db: Session, service_id: int, values: Mapping[str, Any]
) -> Service | None:
    service = db.get(Service, service_id)
    if service is None:
        return None
    return _apply_updates(db, service, values, SERVICE_FIELDS)


def delete_service(db: Session, service_id: int) -> bool:
    service = db.get(Service, service_id)
    if service is None:
        return False
    _delete(db, service)
    return True


def get_service_by_id(db: Session, service_id: int) -> Service | None:
    return db.get(Service, service_id)


def get_all_services(
    db: Session, offset: int = 0, limit: int | None = None
) -> list[Service]:
    statement = _with_pagination(
        select(Service).order_by(Service.name), offset, limit
    )
    return list(db.scalars(statement).all())


def get_hospital_settings(db: Session) -> dict[str, str]:
    settings = db.scalars(select(HospitalSetting)).all()
    return {s.key: s.value for s in settings}


def update_hospital_settings(db: Session, settings_dict: Mapping[str, str]) -> dict[str, str]:
    for key, val in settings_dict.items():
        setting = db.get(HospitalSetting, key)
        if setting is not None:
            setting.value = str(val)
        else:
            setting = HospitalSetting(key=key, value=str(val))
            db.add(setting)
    db.commit()
    return get_hospital_settings(db)


def get_all_audit_logs(
    db: Session, offset: int = 0, limit: int | None = None
) -> list[AuditLog]:
    statement = _with_pagination(
        select(AuditLog).order_by(AuditLog.timestamp.desc()), offset, limit
    )
    return list(db.scalars(statement).all())


def search_audit_logs(
    db: Session,
    *,
    query: str = "",
    action: str = "",
    table: str = "",
    date_from: date | None = None,
    date_to: date | None = None,
    offset: int = 0,
    limit: int,
) -> tuple[list[dict[str, Any]], int]:
    statement = select(AuditLog, Employee.full_name).outerjoin(
        Employee, Employee.id == AuditLog.employee_id
    )
    if query := query.strip():
        matches = [
            AuditLog.target_table.icontains(query, autoescape=True),
            AuditLog.target_id.icontains(query, autoescape=True),
            Employee.full_name.icontains(query, autoescape=True),
        ]
        if query.lower() in "system":
            matches.append(AuditLog.employee_id.is_(None))
        statement = statement.where(or_(*matches))
    if action:
        statement = statement.where(AuditLog.action == action)
    if table:
        statement = statement.where(AuditLog.target_table == table)
    if date_from is not None:
        statement = statement.where(AuditLog.timestamp >= _start_of(date_from))
    if date_to is not None:
        statement = statement.where(
            AuditLog.timestamp < _start_of(date_to) + timedelta(days=1)
        )

    rows = db.execute(
        _with_pagination(statement.order_by(AuditLog.id.desc()), offset, limit)
    ).all()
    columns = AuditLog.__table__.columns.keys()
    items = [
        {**{name: getattr(log, name) for name in columns}, "employee_name": name_}
        for log, name_ in rows
    ]
    return items, _count(db, statement)
