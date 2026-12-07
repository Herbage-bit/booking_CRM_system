"""客戶：搜尋、建檔、修改、購課、預約紀錄、治療紀錄。讀取查 view，寫入呼叫 SP。"""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from .. import db
from ..deps import CurrentOperator, Operator
from ..schemas import ClientCreate, ClientUpdate, PurchaseCourse
from .bookings import BOOKING_COLUMNS, DETAIL_COLUMNS
from .purchases import PURCHASE_COLUMNS, get_purchase

router = APIRouter(prefix="/clients", tags=["客戶"])

CLIENT_COLUMNS = (
    "client_id, client_name, phone, email, sex, birth_on, first_visit_on, clinic_visit, clinic_name, is_line_bound"
)


def _get_client(client_id: int, operator: Operator) -> dict:
    """其他分院的客戶也回 404，不讓人試出別的分院有哪些病歷號。"""
    rows = db.run(f"SELECT {CLIENT_COLUMNS} FROM dbo.vw_client_details WHERE client_id = ?", [client_id])
    if not rows or not operator.can_access(rows[0]["clinic_visit"]):
        raise HTTPException(status_code=404, detail="客戶不存在")
    return rows[0]


def _check_client(client_id: int, operator: Operator) -> None:
    """寫入前的分院檢查。非管理員：不存在與其他分院一律回同一個 404；
    管理員不先查，客戶不存在時由 SP 回原本的錯誤代碼（例如 50607）。"""
    if not operator.is_admin:
        _get_client(client_id, operator)


@router.get("")
def search_clients(
    operator: CurrentOperator,
    q: str | None = None,
    clinic_id: int | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
):
    """q：姓名、電話或 email 的部分字串，或病歷號（client_id，完全相符）。
    clinic_id：只查這間分院的客戶（客戶資料依分院隔離，約課時一定要帶）。非管理員一律是自己的分院，傳別的分院回 403。
    依病歷號（client_id）小到大；病歷號完全相符的排在最前面（打「12」時電話含 12 的客戶也會列出來）。
    """
    where, params = [], []
    record_no = None
    if q and q.strip():
        text = q.strip()
        pattern = db.like_pattern(text)
        conditions = ["client_name LIKE ?", "phone LIKE ?", "email LIKE ?"]
        params += [pattern, pattern, pattern]
        record_no = db.as_id(text)
        if record_no is not None:
            conditions.append("client_id = ?")
            params.append(record_no)
        where.append(f"({' OR '.join(conditions)})")
    clinic_id = operator.clinic_filter(clinic_id)
    if clinic_id is not None:
        where.append("clinic_visit = ?")
        params.append(clinic_id)
    sql = f"SELECT TOP (?) {CLIENT_COLUMNS} FROM dbo.vw_client_details"
    if where:
        sql += " WHERE " + " AND ".join(where)
    if record_no is None:
        return db.run(sql + " ORDER BY client_id", [limit, *params])
    order = " ORDER BY CASE WHEN client_id = ? THEN 0 ELSE 1 END, client_id"
    return db.run(sql + order, [limit, *params, record_no])


@router.post("", status_code=201)
def create_client(body: ClientCreate, operator: CurrentOperator):
    # usp_add_client 沒有 @operator（客戶資料不記操作者）；非管理員只能建在自己的分院
    operator.require_clinic(body.clinic_visit)
    result = db.call_procedure(
        "usp_add_client",
        {"client_name": body.client_name, "clinic_visit": body.clinic_visit, "phone": body.phone,
         "email": body.email, "sex": body.sex, "birth_on": body.birth_on, "first_visit_on": body.first_visit_on},
        outputs={"client_id": "INT"},
    )
    return _get_client(result["client_id"], operator)


@router.get("/{client_id}")
def get_client(client_id: int, operator: CurrentOperator):
    return _get_client(client_id, operator)


@router.put("/{client_id}")
def update_client(client_id: int, body: ClientUpdate, operator: CurrentOperator):
    """整筆覆蓋。所屬分院不能改（V011），所以先確認客戶在操作者的分院即可。"""
    _check_client(client_id, operator)
    db.call_procedure(
        "usp_update_client",
        {"client_id": client_id, "client_name": body.client_name, "phone": body.phone, "email": body.email,
         "sex": body.sex, "birth_on": body.birth_on, "first_visit_on": body.first_visit_on},
    )
    return _get_client(client_id, operator)


@router.get("/{client_id}/purchases")
def list_client_purchases(client_id: int, operator: CurrentOperator, usable: bool = False):
    """usable=true：只列未退費、還有剩餘堂數的購買紀錄（約課、換療程時選擇用）。"""
    _get_client(client_id, operator)
    sql = f"SELECT {PURCHASE_COLUMNS} FROM dbo.vw_client_purchased WHERE client_id = ?"
    if usable:
        sql += " AND refund_at IS NULL AND remaining_count > 0"
    return db.run(sql + " ORDER BY purchased_at DESC, purchased_id DESC", [client_id])


@router.post("/{client_id}/purchases", status_code=201)
def purchase_course(client_id: int, body: PurchaseCourse, operator: CurrentOperator):
    _check_client(client_id, operator)  # 不能替其他分院的客戶購課（usp_purchase_course 不檢查分院）
    result = db.call_procedure(
        "usp_purchase_course",
        {"client_id": client_id, "purchased_list_id": body.purchased_list_id, "operator": operator.employee_id},
        outputs={"purchased_id": "BIGINT"},
    )
    return get_purchase(result["purchased_id"], operator)


@router.get("/{client_id}/bookings")
def list_client_bookings(client_id: int, operator: CurrentOperator):
    """客戶的預約紀錄（新的在前）。

    bookings：掛著這位客戶購買紀錄的時段，含完課、未到課、已預約，以及治療師取消（canceled 保留購買紀錄）。
    client_cancels：客戶自己取消的紀錄。客戶取消時時段回到 pending、清掉購買紀錄，
    所以只查得到 booking_log（那筆 log 的 purchased_id 記被取消的購買紀錄）。
    客戶只能約所屬分院的時段（usp_booking_client 50111），所以確認客戶的分院就夠了。
    """
    _get_client(client_id, operator)
    bookings = db.run(
        f"SELECT {BOOKING_COLUMNS} FROM dbo.vw_booking_detail WHERE client_id = ?"
        " ORDER BY started_at DESC, booking_id DESC",
        [client_id],
    )
    client_cancels = db.run(
        "SELECT log_id, booking_id, acted_at, operator_name, employee_id, employee_name, clinic_name,"
        " started_at, ended_at, purchased_id, list_name, reason"
        " FROM dbo.vw_booking_log_detail"
        " WHERE client_id = ? AND action = N'cancel' AND canceled_by = N'client'"
        " ORDER BY acted_at DESC, log_id DESC",
        [client_id],
    )
    return {"bookings": bookings, "client_cancels": client_cancels}


@router.get("/{client_id}/therapy-records")
def list_client_therapy_records(client_id: int, operator: CurrentOperator):
    """客戶的治療紀錄：每一堂完課（completed）一列，含 therapy_record（還沒寫的是 null），新的在前。
    寫紀錄用 POST /bookings/{booking_id}/therapy-record。"""
    _get_client(client_id, operator)
    return db.run(
        f"SELECT {DETAIL_COLUMNS} FROM dbo.vw_booking_detail WHERE client_id = ? AND status = N'completed'"
        " ORDER BY started_at DESC, booking_id DESC",
        [client_id],
    )
