"""員工：列表、新增、修改（含轉調分院、登記離職）、重設密碼。讀取查 vw_employee_details，寫入呼叫 SP。

列表（不帶 detail）是日曆、報表的治療師下拉選單，所有員工都能讀，非管理員只列自己分院的人。
其他（詳細資料、寫入）只限管理員：SP 也會檢查操作者（51001、51101、51201），
這裡先擋，免得非管理員也要先跑一次 bcrypt，而且看不到別人的聯絡資料。
密碼只在後端以 bcrypt 雜湊（app/auth.py），SP 只收 hash。
"""

from fastapi import APIRouter, HTTPException, Response

from .. import auth, db
from ..deps import CurrentOperator, Operator
from ..schemas import EmployeeCreate, EmployeeUpdate, PasswordReset

router = APIRouter(prefix="/employees", tags=["員工"])

LIST_COLUMNS = (
    "employee_id, employee_name, position_id, position_name, clinic_id, clinic_name, on_board_date, resigned_on"
)
# 管理員的員工管理頁用；password_hash 不在 view 裡
DETAIL_COLUMNS = LIST_COLUMNS + ", username, email, phone, sex, birth_on"

ADMIN_ONLY = "只有管理員可以管理員工資料"


def _require_admin(operator: Operator) -> None:
    if not operator.is_admin:
        raise HTTPException(status_code=403, detail=ADMIN_ONLY)


def _get_employee(employee_id: int) -> dict:
    rows = db.run(f"SELECT {DETAIL_COLUMNS} FROM dbo.vw_employee_details WHERE employee_id = ?", [employee_id])
    if not rows:
        raise HTTPException(status_code=404, detail="員工不存在")
    return rows[0]


@router.get("")
def list_employees(
    operator: CurrentOperator,
    clinic_id: int | None = None,
    position_id: int | None = None,
    active: bool = False,
    detail: bool = False,
):
    """active=true：只列沒有登記離職日的員工（可以開新時段的人）。非管理員的 clinic_id 一律是自己的分院。
    detail=true：多回傳帳號、email、電話、性別、生日（員工管理頁用，只限管理員）。"""
    if detail:
        _require_admin(operator)
    where, params = [], []
    clinic_id = operator.clinic_filter(clinic_id)
    if clinic_id is not None:
        where.append("clinic_id = ?")
        params.append(clinic_id)
    if position_id is not None:
        where.append("position_id = ?")
        params.append(position_id)
    if active:
        where.append("resigned_on IS NULL")
    sql = f"SELECT {DETAIL_COLUMNS if detail else LIST_COLUMNS} FROM dbo.vw_employee_details"
    if where:
        sql += " WHERE " + " AND ".join(where)
    return db.run(sql + " ORDER BY employee_id", params)


@router.get("/{employee_id}")
def get_employee(employee_id: int, operator: CurrentOperator):
    _require_admin(operator)
    return _get_employee(employee_id)


@router.post("", status_code=201)
def create_employee(body: EmployeeCreate, operator: CurrentOperator):
    _require_admin(operator)
    result = db.call_procedure(
        "usp_add_employee",
        {"employee_name": body.employee_name, "position_id": body.position_id, "clinic_id": body.clinic_id,
         "username": body.username, "password_hash": auth.hash_password(body.password), "sex": body.sex,
         "email": body.email, "phone": body.phone, "birth_on": body.birth_on,
         "on_board_date": body.on_board_date, "operator": operator.employee_id},
        outputs={"employee_id": "INT"},
    )
    return _get_employee(result["employee_id"])


@router.put("/{employee_id}")
def update_employee(employee_id: int, body: EmployeeUpdate, operator: CurrentOperator):
    """整筆覆蓋：資料、職位、轉調分院、離職日（null = 在職）。"""
    _require_admin(operator)
    db.call_procedure(
        "usp_update_employee",
        {"employee_id": employee_id, "employee_name": body.employee_name, "clinic_id": body.clinic_id,
         "position_id": body.position_id, "email": body.email, "sex": body.sex, "phone": body.phone,
         "birth_on": body.birth_on, "on_board_date": body.on_board_date, "operator": operator.employee_id,
         "resigned_on": body.resigned_on},
    )
    return _get_employee(employee_id)


@router.post("/{employee_id}/password", status_code=204)
def reset_password(employee_id: int, body: PasswordReset, operator: CurrentOperator):
    """管理員重設員工的密碼（不需要舊密碼）。員工自己改密碼另做，要比對舊密碼。
    已發出的 token 不會失效，到期（最多 JWT_EXPIRE_HOURS 小時）前仍可使用。"""
    _require_admin(operator)
    db.call_procedure(
        "usp_set_employee_password",
        {"employee_id": employee_id, "password_hash": auth.hash_password(body.password),
         "operator": operator.employee_id},
    )
    return Response(status_code=204)
