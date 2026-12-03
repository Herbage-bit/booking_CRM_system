"""客戶查詢（日曆約課時使用，唯讀）。客戶建檔、修改、購課、退費在 CRM 階段再做。"""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from .. import db

router = APIRouter(prefix="/clients", tags=["客戶"])

CLIENT_COLUMNS = (
    "client_id, client_name, phone, sex, birth_on, first_visit_on, clinic_visit, clinic_name, is_line_bound"
)


def _like_pattern(text: str) -> str:
    # LIKE 的萬用字元當成一般字元
    escaped = text.replace("[", "[[]").replace("%", "[%]").replace("_", "[_]")
    return f"%{escaped}%"


@router.get("")
def search_clients(
    q: str | None = None,
    clinic_id: int | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
):
    """q：姓名或電話的部分字串。clinic_id：只查這間分院的客戶（客戶資料依分院隔離，約課時一定要帶）。"""
    where, params = [], []
    if q and q.strip():
        pattern = _like_pattern(q.strip())
        where.append("(client_name LIKE ? OR phone LIKE ?)")
        params += [pattern, pattern]
    if clinic_id is not None:
        where.append("clinic_visit = ?")
        params.append(clinic_id)
    sql = f"SELECT TOP (?) {CLIENT_COLUMNS} FROM dbo.vw_client_details"
    if where:
        sql += " WHERE " + " AND ".join(where)
    return db.run(sql + " ORDER BY client_name, client_id", [limit, *params])


@router.get("/{client_id}")
def get_client(client_id: int):
    rows = db.run(f"SELECT {CLIENT_COLUMNS} FROM dbo.vw_client_details WHERE client_id = ?", [client_id])
    if not rows:
        raise HTTPException(status_code=404, detail="客戶不存在")
    return rows[0]


@router.get("/{client_id}/purchases")
def list_client_purchases(client_id: int, usable: bool = False):
    """usable=true：只列未退費、還有剩餘堂數的購買紀錄（約課、換療程時選擇用）。"""
    sql = (
        "SELECT purchased_id, client_id, client_name, purchased_list_id, list_name, session_count,"
        " used_count, remaining_count, purchased_at, refund_at, refund_reason"
        " FROM dbo.vw_client_purchased WHERE client_id = ?"
    )
    if usable:
        sql += " AND refund_at IS NULL AND remaining_count > 0"
    return db.run(sql + " ORDER BY purchased_at DESC, purchased_id DESC", [client_id])
