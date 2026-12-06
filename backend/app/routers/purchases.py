"""購買紀錄：退費。購課在 clients router（POST /clients/{id}/purchases）。"""

from fastapi import APIRouter, HTTPException

from .. import db
from ..deps import CurrentEmployee
from ..schemas import Refund

router = APIRouter(prefix="/purchases", tags=["購買紀錄"])

PURCHASE_COLUMNS = (
    "purchased_id, client_id, client_name, purchased_list_id, list_name, session_count,"
    " used_count, remaining_count, purchased_at, refund_at, refund_reason"
)


def get_purchase(purchased_id: int) -> dict:
    rows = db.run(f"SELECT {PURCHASE_COLUMNS} FROM dbo.vw_client_purchased WHERE purchased_id = ?", [purchased_id])
    if not rows:
        raise HTTPException(status_code=404, detail="購買紀錄不存在")
    return rows[0]


@router.post("/{purchased_id}/refund")
def refund(purchased_id: int, body: Refund, operator: CurrentEmployee):
    """還有已預約（booked）的課時不能退費，要先取消（50804）；已完課的照樣可以退費。"""
    db.call_procedure(
        "usp_refund",
        {"purchased_id": purchased_id, "operator": operator, "refund_reason": body.refund_reason},
    )
    return get_purchase(purchased_id)
