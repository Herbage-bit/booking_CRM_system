"""登入。密碼比對在這裡以 bcrypt 進行；資料庫只透過 usp_get_employee_login 提供 hash。"""

from datetime import date

from fastapi import APIRouter, HTTPException

from .. import auth, db
from ..deps import UNAUTHORIZED, CurrentEmployee
from ..schemas import LoginRequest

router = APIRouter(prefix="/auth", tags=["登入"])

# 帳號不存在、已離職、密碼錯誤一律回同一個訊息，避免試出哪些帳號存在
LOGIN_FAILED = "帳號或密碼錯誤"


def _employee_profile(employee_id: int) -> dict | None:
    """在職員工的基本資料（含職位、分院名稱）；不存在或已離職回傳 None。
    在職的定義與 SP 的操作者檢查相同：到離職日當天才失去權限。"""
    rows = db.run(
        "SELECT employee_id, employee_name, username, position_id, position_name, clinic_id, clinic_name"
        " FROM dbo.vw_employee_details"
        " WHERE employee_id = ? AND (resigned_on IS NULL OR resigned_on > ?)",
        [employee_id, date.today()],
    )
    return rows[0] if rows else None


@router.post("/login")
def login(body: LoginRequest):
    rows = db.run("EXEC dbo.usp_get_employee_login @username = ?", [body.username])
    employee = rows[0] if rows else None
    # 找不到帳號時 verify_password 也會用假 hash 跑一次 bcrypt，回應時間與密碼錯誤相同
    if not auth.verify_password(body.password, employee["password_hash"] if employee else None):
        raise HTTPException(status_code=401, detail=LOGIN_FAILED)
    assert employee is not None
    profile = _employee_profile(employee["employee_id"])
    if profile is None:  # SP 查完到這裡之間剛好離職，極少發生
        raise HTTPException(status_code=401, detail=LOGIN_FAILED)
    # password_hash 只在這個函式裡用，不回傳給前端
    return {"access_token": auth.create_token(employee), "token_type": "bearer", "employee": profile}


@router.get("/me")
def me(employee_id: CurrentEmployee):
    """目前登入的員工。前端重新整理時用來確認 token 還有效；已離職的員工回 401。"""
    profile = _employee_profile(employee_id)
    if profile is None:
        raise HTTPException(status_code=401, detail=UNAUTHORIZED)
    return profile
