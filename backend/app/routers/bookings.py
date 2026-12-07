"""預約（時段）：日曆讀取與所有寫入操作。寫入一律呼叫 SP，SP 會同時寫 booking_log。"""

from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from .. import db
from ..deps import CurrentEmployee
from ..errors import BusinessError
from ..schemas import BookClient, ChangePurchase, ChangeStatus, CreateBooking, CreateBookingBatch, Reschedule, TherapyRecord

router = APIRouter(prefix="/bookings", tags=["預約"])

MAX_RANGE = timedelta(days=62)

BOOKING_COLUMNS = (
    "booking_id, status, employee_id, employee_name, clinic_id, clinic_name,"
    " client_id, client_name, client_clinic_id, client_clinic_name, purchased_id, purchased_list_id, list_name, session_count,"
    " started_at, ended_at, created_at, booked_at, completed_at"
)
# 單筆查詢才帶治療紀錄（最多 2000 字），日曆列表不需要
DETAIL_COLUMNS = BOOKING_COLUMNS + ", therapy_record"


def _get_booking(booking_id: int) -> dict:
    rows = db.run(f"SELECT {DETAIL_COLUMNS} FROM dbo.vw_booking_detail WHERE booking_id = ?", [booking_id])
    if not rows:
        raise HTTPException(status_code=404, detail="預約不存在")
    return rows[0]


@router.get("")
def list_bookings(
    from_: Annotated[datetime, Query(alias="from")],
    to: datetime,
    clinic_id: int | None = None,
    employee_id: int | None = None,
    client_id: int | None = None,
    status: Annotated[list[str] | None, Query()] = None,
):
    """依開始時間篩選（from 含、to 不含），最多 62 天。"""
    if to <= from_:
        raise HTTPException(status_code=422, detail="to 必須晚於 from")
    if to - from_ > MAX_RANGE:
        raise HTTPException(status_code=422, detail="查詢區間最多 62 天")

    where, params = ["started_at >= ?", "started_at < ?"], [from_, to]
    for column, value in (("clinic_id", clinic_id), ("employee_id", employee_id), ("client_id", client_id)):
        if value is not None:
            where.append(f"{column} = ?")
            params.append(value)
    if status:
        where.append(f"status IN ({', '.join('?' for _ in status)})")
        params.extend(status)

    sql = f"SELECT {BOOKING_COLUMNS} FROM dbo.vw_booking_detail WHERE {' AND '.join(where)}"
    return db.run(sql + " ORDER BY started_at, booking_id", params)


@router.get("/{booking_id}")
def get_booking(booking_id: int):
    return _get_booking(booking_id)


@router.get("/{booking_id}/logs")
def list_booking_logs(booking_id: int):
    """操作歷程，依時間排序；「改了什麼」由前端比較相鄰兩筆的快照。"""
    return db.run(
        "SELECT log_id, booking_id, action, from_status, to_status, canceled_by, actor_type, operator, operator_name,"
        " acted_at, employee_id, employee_name, clinic_id, clinic_name, started_at, ended_at,"
        " purchased_id, client_id, client_name, purchased_list_id, list_name, reason, note"
        " FROM dbo.vw_booking_log_detail WHERE booking_id = ? ORDER BY acted_at, log_id",
        [booking_id],
    )


@router.post("", status_code=201)
def create_booking(body: CreateBooking, operator: CurrentEmployee):
    result = db.call_procedure(
        "usp_create_booking",
        {"operator": operator, "employee_id": body.employee_id,
         "started_at": body.started_at, "ended_at": body.ended_at},
        outputs={"booking_id": "BIGINT"},
    )
    return {"booking_id": result["booking_id"]}


@router.post("/batch")
def create_booking_batch(body: CreateBookingBatch, operator: CurrentEmployee):
    """一次開多個時段。逐筆呼叫 usp_create_booking，不包成同一個 transaction；回傳每筆的結果。"""
    results = []
    for item in body.items:
        entry = {"employee_id": item.employee_id, "started_at": item.started_at, "ended_at": item.ended_at}
        try:
            result = db.call_procedure(
                "usp_create_booking",
                {"operator": operator, **entry},
                outputs={"booking_id": "BIGINT"},
            )
            results.append({**entry, "booking_id": result["booking_id"], "error": None})
        except BusinessError as exc:
            results.append({**entry, "booking_id": None, "error": {"code": exc.code, "message": exc.message}})
    return {
        "created": sum(1 for r in results if r["booking_id"] is not None),
        "failed": sum(1 for r in results if r["booking_id"] is None),
        "results": results,
    }


@router.post("/{booking_id}/book")
def book_client(booking_id: int, body: BookClient, operator: CurrentEmployee):
    db.call_procedure(
        "usp_booking_client",
        {"operator": operator, "booking_id": booking_id,
         "client_id": body.client_id, "purchased_id": body.purchased_id},
    )
    return _get_booking(booking_id)


@router.post("/{booking_id}/reschedule")
def reschedule(booking_id: int, body: Reschedule, operator: CurrentEmployee):
    db.call_procedure(
        "usp_reschedule_booking",
        {"operator": operator, "booking_id": booking_id, "employee_id": body.employee_id,
         "started_at": body.started_at, "ended_at": body.ended_at, "reason": body.reason},
    )
    return _get_booking(booking_id)


@router.post("/{booking_id}/change-purchase")
def change_purchase(booking_id: int, body: ChangePurchase, operator: CurrentEmployee):
    db.call_procedure(
        "usp_change_booking_purchase",
        {"operator": operator, "booking_id": booking_id,
         "purchased_id": body.purchased_id, "reason": body.reason},
    )
    return _get_booking(booking_id)


@router.post("/{booking_id}/status")
def change_status(booking_id: int, body: ChangeStatus, operator: CurrentEmployee):
    """完課、爽約、取消。客戶取消時同一個時段回到可預約（pending），取消紀錄留在操作歷程。"""
    db.call_procedure(
        "usp_change_status",
        {"booking_id": booking_id, "operator": operator, "status": body.status,
         "canceled_by": body.canceled_by, "reason": body.reason},
    )
    return {"booking": _get_booking(booking_id)}


@router.post("/{booking_id}/therapy-record")
def add_therapy_record(booking_id: int, body: TherapyRecord, operator: CurrentEmployee):
    """寫治療紀錄：接在原本的紀錄後面（不覆蓋），每段開頭由 SP 標上 [時間 操作者]。
    只限已完課（50904），完課後仍可補寫；空白 50902，接上去超過 2000 字 50905。"""
    db.call_procedure(
        "usp_save_therapy_record",
        {"booking_id": booking_id, "therapy_record": body.therapy_record, "operator": operator},
    )
    return _get_booking(booking_id)
