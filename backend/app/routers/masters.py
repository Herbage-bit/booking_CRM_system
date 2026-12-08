"""基本資料：分院、職位、療程。下拉選單用，全公司共用的清單，不分院隔離。

員工清單在 employees router（非管理員只列自己分院的人）。
"""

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


@router.get("/positions")
def list_positions():
    """員工的職位（新增、修改員工的下拉選單）。3 = 客戶不是員工的職位，不列出（usp_add_employee 51005）。"""
    return db.run(
        "SELECT position_id, position_name FROM dbo.vw_position_details WHERE position_id IN (1, 2)"
        " ORDER BY position_id"
    )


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
