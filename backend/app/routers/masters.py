"""基本資料：分院、員工、療程。下拉選單與日曆欄位用。"""

from fastapi import APIRouter

from .. import db

router = APIRouter(tags=["基本資料"])


@router.get("/clinics")
def list_clinics(active: bool = False):
    """active=true：只列營業中的分院。"""
    sql = "SELECT clinic_id, clinic_name, closed_on FROM dbo.vw_clinic_details"
    if active:
        sql += " WHERE closed_on IS NULL"
    return db.run(sql + " ORDER BY clinic_id")


@router.get("/employees")
def list_employees(clinic_id: int | None = None, position_id: int | None = None, active: bool = False):
    """active=true：只列沒有登記離職日的員工（可以開新時段的人）。"""
    where, params = [], []
    if clinic_id is not None:
        where.append("clinic_id = ?")
        params.append(clinic_id)
    if position_id is not None:
        where.append("position_id = ?")
        params.append(position_id)
    if active:
        where.append("resigned_on IS NULL")
    sql = (
        "SELECT employee_id, employee_name, position_id, position_name, clinic_id, clinic_name,"
        " on_board_date, resigned_on FROM dbo.vw_employee_details"
    )
    if where:
        sql += " WHERE " + " AND ".join(where)
    return db.run(sql + " ORDER BY employee_id", params)


@router.get("/therapies")
def list_therapies(active: bool = False):
    """active=true：只列販售中的療程。"""
    sql = (
        "SELECT list_id, list_name, price, commission_rate, session_count, retired_on"
        " FROM dbo.vw_therapy_list_details"
    )
    if active:
        sql += " WHERE retired_on IS NULL"
    return db.run(sql + " ORDER BY list_id")
