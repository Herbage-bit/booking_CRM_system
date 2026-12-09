"""每日結帳：核對某間分院某一天的收款（購買 − 退費），確認無誤或記下短少的金額。

一天的明細讀 vw_client_purchased（客戶、療程、操作者），合計讀 vw_revenue_detail（與營收報表、usp_settle_daily 同一套規則）；
結帳寫入 usp_settle_daily，結帳紀錄讀 vw_daily_settlement_details。
分院是客戶的所屬分院；非管理員只能看、只能結自己的分院（傳別的分院回 403）。
"""

from datetime import date, datetime, time, timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from .. import db
from ..deps import CurrentOperator, Operator
from ..schemas import SettleDaily

router = APIRouter(prefix="/settlements", tags=["每日結帳"])

SETTLEMENT_COLUMNS = (
    "settlement_id, clinic_id, clinic_name, settled_on, expected_amount, short_amount, actual_amount,"
    " settled_at, settled_operator, settled_operator_name"
)

# 一天的購買與退費明細：退費記負數，認列在退費時間（同 vw_revenue_detail）
DAY_ITEMS_SQL = (
    "SELECT N'purchase' AS revenue_type, purchased_id, client_id, client_name, list_name,"
    " price AS amount, purchased_at AS occurred_at, purchased_operator_name AS operator_name"
    " FROM dbo.vw_client_purchased WHERE clinic_visit = ? AND purchased_at >= ? AND purchased_at < ?"
    " UNION ALL"
    " SELECT N'refund', purchased_id, client_id, client_name, list_name,"
    " -price, refund_at, refund_operator_name"
    " FROM dbo.vw_client_purchased WHERE clinic_visit = ? AND refund_at >= ? AND refund_at < ?"
    " ORDER BY occurred_at, purchased_id"
)

DAY_TOTAL_SQL = (
    "SELECT"
    " COALESCE(SUM(CASE WHEN revenue_type = N'purchase' THEN amount END), 0) AS sales,"
    " COALESCE(SUM(CASE WHEN revenue_type = N'refund' THEN amount END), 0) AS refunds,"
    " COALESCE(SUM(amount), 0) AS net"
    " FROM dbo.vw_revenue_detail WHERE clinic_id = ? AND occurred_at >= ? AND occurred_at < ?"
)


def _clinic(operator: Operator, clinic_id: int | None) -> int:
    """結帳以分院為單位：管理員要指定分院，其他人一律是自己的分院。"""
    clinic_id = operator.clinic_filter(clinic_id)
    if clinic_id is None:
        raise HTTPException(status_code=422, detail="請指定分院")
    return clinic_id


def _get_settlement(clinic_id: int, settled_on: date) -> dict | None:
    rows = db.run(
        f"SELECT {SETTLEMENT_COLUMNS} FROM dbo.vw_daily_settlement_details WHERE clinic_id = ? AND settled_on = ?",
        [clinic_id, settled_on],
    )
    return rows[0] if rows else None


@router.get("/day")
def get_day(operator: CurrentOperator, on: date, clinic_id: int | None = None):
    """某間分院某一天的收款明細、合計與結帳紀錄（還沒結帳時 settlement 為 null）。

    total.net 是現在的系統金額；結帳後當天又有購買或退費時，會和 settlement.expected_amount 不同。
    """
    clinic_id = _clinic(operator, clinic_id)
    start = datetime.combine(on, time.min)
    end = start + timedelta(days=1)
    items = db.run(DAY_ITEMS_SQL, [clinic_id, start, end, clinic_id, start, end])
    total = db.run(DAY_TOTAL_SQL, [clinic_id, start, end])[0]
    return {
        "clinic_id": clinic_id,
        "on": on,
        "items": items,
        "total": total,
        "settlement": _get_settlement(clinic_id, on),
    }


@router.get("")
def list_settlements(
    operator: CurrentOperator,
    clinic_id: int | None = None,
    from_: Annotated[date | None, Query(alias="from")] = None,
    to: date | None = None,
    limit: Annotated[int, Query(ge=1, le=366)] = 90,
):
    """結帳紀錄，新到舊。from / to 篩結帳日（前含後不含）；管理員不傳 clinic_id = 全部分院。"""
    where, params = [], []
    clinic_id = operator.clinic_filter(clinic_id)
    if clinic_id is not None:
        where.append("clinic_id = ?")
        params.append(clinic_id)
    if from_ is not None:
        where.append("settled_on >= ?")
        params.append(from_)
    if to is not None:
        where.append("settled_on < ?")
        params.append(to)

    sql = f"SELECT TOP (?) {SETTLEMENT_COLUMNS} FROM dbo.vw_daily_settlement_details"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY settled_on DESC, clinic_id"
    return db.run(sql, [limit, *params])


@router.post("", status_code=201)
def settle(body: SettleDaily, operator: CurrentOperator):
    """結帳：short_amount = 0 是金額無誤，> 0 是短少的金額。系統金額由 SP 計算。
    一間分院一天只能結一次（51305），不能結今天以後（51303）。"""
    operator.require_clinic(body.clinic_id)
    db.call_procedure(
        "usp_settle_daily",
        {
            "clinic_id": body.clinic_id,
            "settled_on": body.settled_on,
            "short_amount": body.short_amount,
            "operator": operator.employee_id,
        },
        outputs={"settlement_id": "INT"},
    )
    return _get_settlement(body.clinic_id, body.settled_on)
