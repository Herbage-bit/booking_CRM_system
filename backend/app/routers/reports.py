"""報表：治療師業績、分院營收、續課率。

業績查 vw_employee_performance_detail、營收查 vw_revenue_detail，都在這裡 GROUP BY；續課率呼叫 fn_rebuy_rate。
非管理員的 clinic_id 一律是自己的分院（傳別的分院回 403），只看得到自己分院的數字。
"""

from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query

from .. import db
from ..deps import CurrentOperator

router = APIRouter(prefix="/reports", tags=["報表"])

MAX_RANGE = timedelta(days=366)

# group_by → (分組鍵, 顯示名稱, 排序)。只用這張表裡的運算式組 SQL，不接受外部傳入的欄位名
GROUPS: dict[str, tuple[str, str, str]] = {
    "employee": ("employee_id", "employee_name", "commission DESC, group_key"),
    "clinic": ("clinic_id", "clinic_name", "commission DESC, group_key"),
    "therapy": ("list_id", "list_name", "commission DESC, group_key"),
    "day": ("CAST(started_at AS DATE)", "CONVERT(NVARCHAR(10), CAST(started_at AS DATE), 23)", "group_key"),
}


@router.get("/performance")
def performance(
    operator: CurrentOperator,
    from_: Annotated[datetime, Query(alias="from")],
    to: datetime,
    group_by: Literal["employee", "clinic", "therapy", "day"] = "employee",
    clinic_id: int | None = None,
    employee_id: int | None = None,
):
    """完課業績（只有 completed 認列）。依 started_at 篩選（from 含、to 不含），最多 366 天。

    每組回傳：堂數、認列營收（單堂價加總）、抽成（單堂價 × 抽成比例，逐堂四捨五入後加總）。
    分院以時段所在的分院（booking.clinic_id）歸屬，治療師之後轉調不影響過去的業績。
    """
    if to <= from_:
        raise HTTPException(status_code=422, detail="to 必須晚於 from")
    if to - from_ > MAX_RANGE:
        raise HTTPException(status_code=422, detail="查詢區間最多 366 天")

    clinic_id = operator.clinic_filter(clinic_id)
    where, params = ["started_at >= ?", "started_at < ?"], [from_, to]
    for column, value in (("clinic_id", clinic_id), ("employee_id", employee_id)):
        if value is not None:
            where.append(f"{column} = ?")
            params.append(value)

    key, label, order = GROUPS[group_by]
    sql = (
        f"SELECT {key} AS group_key, {label} AS group_label,"
        " COUNT(*) AS session_count,"
        " SUM(single_session_price) AS revenue,"
        " SUM(employee_commission) AS commission"
        " FROM dbo.vw_employee_performance_detail"
        f" WHERE {' AND '.join(where)}"
        f" GROUP BY {key}, {label}"
        f" ORDER BY {order}"
    )
    rows = db.run(sql, params)
    total = {
        "session_count": sum(r["session_count"] for r in rows),
        "revenue": sum(r["revenue"] for r in rows),
        "commission": sum(r["commission"] for r in rows),
    }
    return {"group_by": group_by, "rows": rows, "total": total}


# 營收的 group_by → (分組鍵, 顯示名稱, 排序)，同 GROUPS 只用白名單組 SQL
REVENUE_GROUPS: dict[str, tuple[str, str, str]] = {
    "clinic": ("clinic_id", "clinic_name", "net DESC, group_key"),
    "therapy": ("purchased_list_id", "list_name", "net DESC, group_key"),
    "month": ("CONVERT(CHAR(7), occurred_at, 23)", "CONVERT(CHAR(7), occurred_at, 23)", "group_key"),
}
REVENUE_TOTALS = ("sales", "refunds", "net", "purchase_count", "refund_count")


@router.get("/revenue")
def revenue(
    operator: CurrentOperator,
    from_: Annotated[datetime, Query(alias="from")],
    to: datetime,
    group_by: Literal["clinic", "therapy", "month"] = "clinic",
    clinic_id: int | None = None,
):
    """分院營收（實收）：購買記正數、退費記負數（全額），依發生時間 occurred_at 篩選（from 含、to 不含），最多 366 天。

    每組回傳：銷售額 sales、退費 refunds（負數）、淨營收 net、購買筆數、退費筆數。
    分院是客戶的所屬分院；退費認列在退費當期，所以某月的退費可能是更早以前的購買。
    """
    if to <= from_:
        raise HTTPException(status_code=422, detail="to 必須晚於 from")
    if to - from_ > MAX_RANGE:
        raise HTTPException(status_code=422, detail="查詢區間最多 366 天")

    clinic_id = operator.clinic_filter(clinic_id)
    where, params = ["occurred_at >= ?", "occurred_at < ?"], [from_, to]
    if clinic_id is not None:
        where.append("clinic_id = ?")
        params.append(clinic_id)

    key, label, order = REVENUE_GROUPS[group_by]
    sql = (
        f"SELECT {key} AS group_key, {label} AS group_label,"
        " SUM(CASE WHEN revenue_type = N'purchase' THEN amount ELSE 0 END) AS sales,"
        " SUM(CASE WHEN revenue_type = N'refund' THEN amount ELSE 0 END) AS refunds,"
        " SUM(amount) AS net,"
        " SUM(CASE WHEN revenue_type = N'purchase' THEN 1 ELSE 0 END) AS purchase_count,"
        " SUM(CASE WHEN revenue_type = N'refund' THEN 1 ELSE 0 END) AS refund_count"
        " FROM dbo.vw_revenue_detail"
        f" WHERE {' AND '.join(where)}"
        f" GROUP BY {key}, {label}"
        f" ORDER BY {order}"
    )
    rows = db.run(sql, params)
    total = {name: sum(r[name] for r in rows) for name in REVENUE_TOTALS}
    return {"group_by": group_by, "rows": rows, "total": total}


@router.get("/rebuy-rate")
def rebuy_rate(
    operator: CurrentOperator,
    before: datetime,
    employee_id: int | None = None,
    therapy_list_id: int | None = None,
    clinic_id: int | None = None,
):
    """續課率（定義見 fn_rebuy_rate）：before 之前（不含），有 2 筆以上有效購買的客戶 ÷ 有 1 筆以上的客戶。

    clinic_id：只算這間分院的客戶（客戶的所屬分院），overall 與 by_employee 都套用。
    overall：整體，或帶 employee_id 時只算這位治療師。
    by_employee：不帶 employee_id 時，另外回傳每位治療師（clinic_id 另外篩治療師目前所屬的分院）。
    """
    clinic_id = operator.clinic_filter(clinic_id)
    overall = db.run(
        "SELECT client_count, client_rebuy_count, rebuy_rate FROM dbo.fn_rebuy_rate(?, ?, ?, ?)",
        [before, employee_id, therapy_list_id, clinic_id],
    )[0]
    result = {"overall": overall}
    if employee_id is None:
        sql = (
            "SELECT e.employee_id, e.employee_name, e.clinic_id, e.clinic_name, e.resigned_on,"
            " r.client_count, r.client_rebuy_count, r.rebuy_rate"
            " FROM dbo.vw_employee_details AS e"
            " CROSS APPLY dbo.fn_rebuy_rate(?, e.employee_id, ?, ?) AS r"
            " WHERE e.position_id = 2"
        )
        params: list = [before, therapy_list_id, clinic_id]
        if clinic_id is not None:
            sql += " AND e.clinic_id = ?"
            params.append(clinic_id)
        # 沒有客戶的治療師（rebuy_rate 為 NULL）排在最後
        sql += " ORDER BY CASE WHEN r.rebuy_rate IS NULL THEN 1 ELSE 0 END, r.rebuy_rate DESC, e.employee_id"
        result["by_employee"] = db.run(sql, params)
    return result
