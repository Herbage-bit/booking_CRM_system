"""購買紀錄：療程管理的查詢、退費。購課在 clients router（POST /clients/{id}/purchases）。"""

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query

from .. import db
from ..deps import CurrentEmployee
from ..schemas import Refund

router = APIRouter(prefix="/purchases", tags=["購買紀錄"])

PURCHASE_COLUMNS = (
    "purchased_id, client_id, client_name, phone, clinic_visit, clinic_name,"
    " purchased_list_id, list_name, price, session_count, used_count, remaining_count,"
    " purchased_at, purchased_operator, purchased_operator_name,"
    " refund_at, refund_reason, refund_operator, refund_operator_name"
)

# status → WHERE 條件。只用這張表裡的條件組 SQL
STATUS_FILTERS: dict[str, str] = {
    "active": "refund_at IS NULL AND remaining_count > 0",
    "used_up": "refund_at IS NULL AND remaining_count <= 0",
    "refunded": "refund_at IS NOT NULL",
}


def get_purchase(purchased_id: int) -> dict:
    rows = db.run(f"SELECT {PURCHASE_COLUMNS} FROM dbo.vw_client_purchased WHERE purchased_id = ?", [purchased_id])
    if not rows:
        raise HTTPException(status_code=404, detail="購買紀錄不存在")
    return rows[0]


@router.get("")
def list_purchases(
    clinic_id: int | None = None,
    q: str | None = None,
    list_id: int | None = None,
    status: Literal["active", "used_up", "refunded"] | None = None,
    date_field: Literal["purchased_at", "refund_at"] = "purchased_at",
    from_: Annotated[datetime | None, Query(alias="from")] = None,
    to: datetime | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
):
    """療程管理：查購買或退費紀錄，依 date_field 新到舊排序。

    clinic_id：客戶所屬分院。q：客戶姓名或電話的部分字串，或病歷號（client_id，完全相符）。
    date_field 決定 from / to（前含後不含）篩哪個時間：purchased_at = 購買紀錄，refund_at = 退費紀錄
    （refund_at 為 NULL 的不會出現在退費紀錄）。
    """
    where, params = [], []
    if clinic_id is not None:
        where.append("clinic_visit = ?")
        params.append(clinic_id)
    if q and q.strip():
        text = q.strip()
        pattern = db.like_pattern(text)
        conditions = ["client_name LIKE ?", "phone LIKE ?"]
        params += [pattern, pattern]
        record_no = db.as_id(text)
        if record_no is not None:  # 病歷號（client_id）完全相符
            conditions.append("client_id = ?")
            params.append(record_no)
        where.append(f"({' OR '.join(conditions)})")
    if list_id is not None:
        where.append("purchased_list_id = ?")
        params.append(list_id)
    if status is not None:
        where.append(STATUS_FILTERS[status])
    if date_field == "refund_at":
        where.append("refund_at IS NOT NULL")
    # date_field 只會是 Literal 的兩個欄位名稱之一，可以直接放進 SQL
    if from_ is not None:
        where.append(f"{date_field} >= ?")
        params.append(from_)
    if to is not None:
        where.append(f"{date_field} < ?")
        params.append(to)

    sql = f"SELECT TOP (?) {PURCHASE_COLUMNS} FROM dbo.vw_client_purchased"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += f" ORDER BY {date_field} DESC, purchased_id DESC"
    return db.run(sql, [limit, *params])


@router.post("/{purchased_id}/refund")
def refund(purchased_id: int, body: Refund, operator: CurrentEmployee):
    """還有已預約（booked）的課時不能退費，要先取消（50804）；全部堂數都完課的不能退費（50805），部分完課可以。"""
    db.call_procedure(
        "usp_refund",
        {"purchased_id": purchased_id, "operator": operator, "refund_reason": body.refund_reason},
    )
    return get_purchase(purchased_id)
