"""報表：治療師業績、續課率。業績查 vw_employee_performance_detail 後在這裡 GROUP BY；續課率呼叫 fn_rebuy_rate。"""

from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query

from .. import db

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


@router.get("/rebuy-rate")
def rebuy_rate(
    before: datetime,
    employee_id: int | None = None,
    therapy_list_id: int | None = None,
    clinic_id: int | None = None,
):
    """續課率（定義見 fn_rebuy_rate）：before 之前（不含），有 2 筆以上有效購買的客戶 ÷ 有 1 筆以上的客戶。

    overall：整體，或帶 employee_id 時只算這位治療師。
    by_employee：不帶 employee_id 時，另外回傳每位治療師（clinic_id 篩治療師目前所屬的分院）。
    """
    overall = db.run(
        "SELECT client_count, client_rebuy_count, rebuy_rate FROM dbo.fn_rebuy_rate(?, ?, ?)",
        [before, employee_id, therapy_list_id],
    )[0]
    result = {"overall": overall}
    if employee_id is None:
        sql = (
            "SELECT e.employee_id, e.employee_name, e.clinic_id, e.clinic_name, e.resigned_on,"
            " r.client_count, r.client_rebuy_count, r.rebuy_rate"
            " FROM dbo.vw_employee_details AS e"
            " CROSS APPLY dbo.fn_rebuy_rate(?, e.employee_id, ?) AS r"
            " WHERE e.position_id = 2"
        )
        params: list = [before, therapy_list_id]
        if clinic_id is not None:
            sql += " AND e.clinic_id = ?"
            params.append(clinic_id)
        # 沒有客戶的治療師（rebuy_rate 為 NULL）排在最後
        sql += " ORDER BY CASE WHEN r.rebuy_rate IS NULL THEN 1 ELSE 0 END, r.rebuy_rate DESC, e.employee_id"
        result["by_employee"] = db.run(sql, params)
    return result
