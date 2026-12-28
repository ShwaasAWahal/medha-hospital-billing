"""FastAPI route declarations."""

from collections.abc import Callable
from datetime import date
from typing import Annotated, Literal, TypeVar

from fastapi import APIRouter, Depends, Form, HTTPException, Query, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import crud
from auth import (
    authenticate_employee,
    create_access_token,
    get_current_employee,
    hash_password,
    require_roles,
)
from database import get_db
from login_limit import WINDOW, clear_attempts, get_client_ip, register_attempt
from models import Employee, EmployeeRole
from schemas import (
    BillCancel,
    AuditLogPage,
    BillCreate,
    BillDetailResponse,
    BillPage,
    BillResponse,
    BillUpdate,
    DashboardResponse,
    DashboardSummary,
    EmployeeCreate,
    EmployeeResponse,
    EmployeeUpdate,
    MessageResponse,
    PatientCreate,
    PatientPage,
    PatientResponse,
    PatientUpdate,
    ReportSummary,
    ServiceCreate,
    ServiceResponse,
    ServiceUpdate,
    HospitalSettingsResponse,
    HospitalSettingsUpdate,
    AuditLogResponse,
    Token,
)


router = APIRouter()
ResultType = TypeVar("ResultType")

AuthenticatedEmployee = Annotated[Employee, Depends(get_current_employee)]
StaffEmployee = Annotated[
    Employee,
    Depends(require_roles(EmployeeRole.ADMIN, EmployeeRole.RECEPTIONIST)),
]
AdminEmployee = Annotated[
    Employee,
    Depends(require_roles(EmployeeRole.ADMIN)),
]


SearchText = Annotated[str, Query(max_length=200)]
Offset = Annotated[int, Query(ge=0, le=10_000_000)]
Limit = Annotated[int, Query(ge=1, le=100)]


def _write(operation: Callable[[], ResultType]) -> ResultType:
    try:
        return operation()
    except IntegrityError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The operation conflicts with existing database data",
        ) from error
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(error),
        ) from error


def _hash_password(password: str) -> str:
    try:
        return hash_password(password)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(error),
        ) from error


@router.post("/login", response_model=Token, tags=["authentication"])
def login(
    request: Request,
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
    db: Annotated[Session, Depends(get_db)],
    remember: Annotated[bool, Form()] = False,
) -> Token:
    client_ip = get_client_ip(request)
    if not register_attempt(db, form_data.username, client_ip):
        window_seconds = int(WINDOW.total_seconds())
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                "Too many failed login attempts. "
                f"Please try again in {window_seconds // 60} minutes."
            ),
            headers={"Retry-After": str(window_seconds)},
        )

    employee = authenticate_employee(db, form_data.username, form_data.password)
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    clear_attempts(db, form_data.username, client_ip)
    return Token(access_token=create_access_token(employee, remember))


@router.get("/dashboard", response_model=DashboardResponse, tags=["dashboard"])
def dashboard(current_employee: AuthenticatedEmployee) -> DashboardResponse:
    return DashboardResponse(
        message="Hospital billing dashboard",
        employee=EmployeeResponse.model_validate(current_employee),
    )


@router.get(
    "/dashboard/summary", response_model=DashboardSummary, tags=["dashboard"]
)
def dashboard_summary(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> DashboardSummary:
    return crud.get_dashboard_summary(db)


@router.get("/reports/summary", response_model=ReportSummary, tags=["reports"])
def report_summary(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> ReportSummary:
    return crud.get_report_summary(db)


# Patients
#
# The unpaged lists (/patients, /bills, /audit-logs) load everything. They remain
# only for desktop apps up to version 1.0.1; use the /search routes instead.


@router.post(
    "/patients",
    response_model=PatientResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["patients"],
)
def create_patient(
    payload: PatientCreate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> PatientResponse:
    return _write(lambda: crud.create_patient(db, payload.model_dump()))


@router.get("/patients", response_model=list[PatientResponse], tags=["patients"])
def list_patients(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> list[PatientResponse]:
    return crud.get_all_patients(db)


@router.get("/patients/search", response_model=PatientPage, tags=["patients"])
def search_patients(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
    query: SearchText = "",
    offset: Offset = 0,
    limit: Limit = 20,
) -> PatientPage:
    items, total = crud.search_patients(db, query, offset, limit)
    return PatientPage(items=items, total=total)


@router.get(
    "/patients/{patient_id}", response_model=PatientResponse, tags=["patients"]
)
def get_patient(
    patient_id: int,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> PatientResponse:
    patient = crud.get_patient_by_id(db, patient_id)
    if patient is None:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient


@router.put(
    "/patients/{patient_id}", response_model=PatientResponse, tags=["patients"]
)
def update_patient(
    patient_id: int,
    payload: PatientUpdate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> PatientResponse:
    patient = _write(
        lambda: crud.update_patient(
            db, patient_id, payload.model_dump(exclude_unset=True)
        )
    )
    if patient is None:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient


@router.delete(
    "/patients/{patient_id}", response_model=MessageResponse, tags=["patients"]
)
def delete_patient(
    patient_id: int,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> MessageResponse:
    deleted = _write(lambda: crud.delete_patient(db, patient_id))
    if not deleted:
        raise HTTPException(status_code=404, detail="Patient not found")
    return MessageResponse(message="Patient deleted")


# Bills


@router.post(
    "/bills",
    response_model=BillResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["bills"],
)
def create_bill(
    payload: BillCreate,
    db: Annotated[Session, Depends(get_db)],
    current_employee: StaffEmployee,
) -> BillResponse:
    bill_values = payload.model_dump(exclude={"items"})
    bill_values["employee_id"] = current_employee.id
    item_values = [item.model_dump() for item in payload.items]
    bill = _write(
        lambda: crud.create_bill(
            db,
            bill_values,
            item_values,
            allow_custom_prices=current_employee.role == EmployeeRole.ADMIN,
        )
    )
    complete_bill = crud.get_bill(db, bill.id)
    if complete_bill is None:
        raise HTTPException(status_code=404, detail="Bill not found")
    return complete_bill


@router.get("/bills", response_model=list[BillResponse], tags=["bills"])
def list_bills(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> list[BillResponse]:
    return crud.get_all_bills(db)


@router.get("/bills/search", response_model=BillPage, tags=["bills"])
def search_bills(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
    invoice: SearchText = "",
    patient: SearchText = "",
    day: date | None = None,
    sort: Literal[
        "date-desc",
        "date-asc",
        "invoice-asc",
        "invoice-desc",
        "total-asc",
        "total-desc",
    ] = "date-desc",
    offset: Offset = 0,
    limit: Limit = 20,
) -> BillPage:
    items, total = crud.search_bills(
        db,
        invoice=invoice,
        patient=patient,
        day=day,
        sort=sort,
        offset=offset,
        limit=limit,
    )
    return BillPage(items=items, total=total)


@router.get("/bills/{bill_id}", response_model=BillDetailResponse, tags=["bills"])
def get_bill(
    bill_id: int,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> BillResponse:
    bill = crud.get_bill(db, bill_id)
    if bill is None:
        raise HTTPException(status_code=404, detail="Bill not found")
    return bill


@router.put("/bills/{bill_id}", response_model=BillResponse, tags=["bills"])
def update_bill(
    bill_id: int,
    payload: BillUpdate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> BillResponse:
    bill = _write(
        lambda: crud.update_bill(
            db, bill_id, payload.model_dump(exclude_unset=True)
        )
    )
    if bill is None:
        raise HTTPException(status_code=404, detail="Bill not found")
    refreshed_bill = crud.get_bill(db, bill_id)
    if refreshed_bill is None:
        raise HTTPException(status_code=404, detail="Bill not found")
    return refreshed_bill


@router.post(
    "/bills/{bill_id}/cancel", response_model=BillResponse, tags=["bills"]
)
def cancel_bill(
    bill_id: int,
    payload: BillCancel,
    db: Annotated[Session, Depends(get_db)],
    current_employee: AdminEmployee,
) -> BillResponse:
    bill = _write(
        lambda: crud.cancel_bill(db, bill_id, current_employee.id, payload.reason)
    )
    if bill is None:
        raise HTTPException(status_code=404, detail="Bill not found")
    return bill


# Employees (Admin only)


@router.post(
    "/employees",
    response_model=EmployeeResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["employees"],
)
def create_employee(
    payload: EmployeeCreate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> EmployeeResponse:
    values = payload.model_dump(exclude={"password"})
    values["password_hash"] = _hash_password(payload.password)
    return _write(lambda: crud.create_employee(db, values))


@router.get(
    "/employees", response_model=list[EmployeeResponse], tags=["employees"]
)
def list_employees(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> list[EmployeeResponse]:
    return crud.get_all_employees(db)


@router.put(
    "/employees/{employee_id}",
    response_model=EmployeeResponse,
    tags=["employees"],
)
def update_employee(
    employee_id: int,
    payload: EmployeeUpdate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> EmployeeResponse:
    values = payload.model_dump(exclude_unset=True, exclude={"password"})
    if payload.password is not None:
        values["password_hash"] = _hash_password(payload.password)
    employee = _write(lambda: crud.update_employee(db, employee_id, values))
    if employee is None:
        raise HTTPException(status_code=404, detail="Employee not found")
    return employee


@router.delete(
    "/employees/{employee_id}",
    response_model=MessageResponse,
    tags=["employees"],
)
def delete_employee(
    employee_id: int,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> MessageResponse:
    deleted = _write(lambda: crud.delete_employee(db, employee_id))
    if not deleted:
        raise HTTPException(status_code=404, detail="Employee not found")
    return MessageResponse(message="Employee deleted")


# Services

@router.post(
    "/services",
    response_model=ServiceResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["services"],
)
def create_service(
    payload: ServiceCreate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> ServiceResponse:
    return _write(lambda: crud.create_service(db, payload.model_dump()))


@router.get("/services", response_model=list[ServiceResponse], tags=["services"])
def list_services(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> list[ServiceResponse]:
    return crud.get_all_services(db)


@router.put("/services/{service_id}", response_model=ServiceResponse, tags=["services"])
def update_service(
    service_id: int,
    payload: ServiceUpdate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> ServiceResponse:
    service = _write(
        lambda: crud.update_service(
            db, service_id, payload.model_dump(exclude_unset=True)
        )
    )
    if service is None:
        raise HTTPException(status_code=404, detail="Service not found")
    return service


@router.delete(
    "/services/{service_id}", response_model=MessageResponse, tags=["services"]
)
def delete_service(
    service_id: int,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> MessageResponse:
    deleted = _write(lambda: crud.delete_service(db, service_id))
    if not deleted:
        raise HTTPException(status_code=404, detail="Service not found")
    return MessageResponse(message="Service deleted")


# Settings

@router.get("/settings", response_model=HospitalSettingsResponse, tags=["settings"])
def get_hospital_settings(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: StaffEmployee,
) -> HospitalSettingsResponse:
    settings_dict = crud.get_hospital_settings(db)
    return HospitalSettingsResponse(
        name=settings_dict.get("name", "MEDHA HOSPITAL"),
        address=settings_dict.get("address", "Hospital Address"),
        city=settings_dict.get("city", "City"),
        state=settings_dict.get("state", "State"),
        pin=settings_dict.get("pin", "PIN"),
        phone=settings_dict.get("phone", "+91 XXXXX XXXXX"),
        email=settings_dict.get("email", "billing@hospital.example"),
        gstin=settings_dict.get("gstin", "GSTIN Placeholder"),
        tax_rate=float(settings_dict.get("tax_rate", "18.0")),
    )


@router.put("/settings", response_model=HospitalSettingsResponse, tags=["settings"])
def update_hospital_settings(
    payload: HospitalSettingsUpdate,
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> HospitalSettingsResponse:
    settings_dict = payload.model_dump()
    updated = _write(lambda: crud.update_hospital_settings(db, settings_dict))
    return HospitalSettingsResponse(
        name=updated.get("name", "MEDHA HOSPITAL"),
        address=updated.get("address", "Hospital Address"),
        city=updated.get("city", "City"),
        state=updated.get("state", "State"),
        pin=updated.get("pin", "PIN"),
        phone=updated.get("phone", "+91 XXXXX XXXXX"),
        email=updated.get("email", "billing@hospital.example"),
        gstin=updated.get("gstin", "GSTIN Placeholder"),
        tax_rate=float(updated.get("tax_rate", "18.0")),
    )


# Audit Logs

@router.get("/audit-logs", response_model=list[AuditLogResponse], tags=["audit_logs"])
def get_audit_logs(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
) -> list[AuditLogResponse]:
    return crud.get_all_audit_logs(db)


@router.get("/audit-logs/search", response_model=AuditLogPage, tags=["audit_logs"])
def search_audit_logs(
    db: Annotated[Session, Depends(get_db)],
    _current_employee: AdminEmployee,
    query: SearchText = "",
    action: SearchText = "",
    table: SearchText = "",
    date_from: date | None = None,
    date_to: date | None = None,
    offset: Offset = 0,
    limit: Annotated[int, Query(ge=1, le=1000)] = 20,
) -> AuditLogPage:
    items, total = crud.search_audit_logs(
        db,
        query=query,
        action=action,
        table=table,
        date_from=date_from,
        date_to=date_to,
        offset=offset,
        limit=limit,
    )
    return AuditLogPage(items=items, total=total)
