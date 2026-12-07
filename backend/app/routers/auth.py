"""登入。密碼比對在這裡以 bcrypt 進行；資料庫只透過 usp_get_employee_login 提供 hash。"""

from fastapi import APIRouter, HTTPException

from .. import auth, db
from ..deps import UNAUTHORIZED, CurrentEmployee, employee_profile
from ..schemas import LoginRequest

router = APIRouter(prefix="/auth", tags=["登入"])

# 帳號不存在、已離職、密碼錯誤一律回同一個訊息，避免試出哪些帳號存在
LOGIN_FAILED = "帳號或密碼錯誤"


@router.post("/login")
def login(body: LoginRequest):
    rows = db.run("EXEC dbo.usp_get_employee_login @username = ?", [body.username])
    employee = rows[0] if rows else None
    # 找不到帳號時 verify_password 也會用假 hash 跑一次 bcrypt，回應時間與密碼錯誤相同
    if not auth.verify_password(body.password, employee["password_hash"] if employee else None):
        raise HTTPException(status_code=401, detail=LOGIN_FAILED)
    assert employee is not None
    profile = employee_profile(employee["employee_id"])
    if profile is None:  # SP 查完到這裡之間剛好離職，極少發生
        raise HTTPException(status_code=401, detail=LOGIN_FAILED)
    # password_hash 只在這個函式裡用，不回傳給前端
    return {"access_token": auth.create_token(employee), "token_type": "bearer", "employee": profile}


@router.get("/me")
def me(employee_id: CurrentEmployee):
    """目前登入的員工。前端重新整理時用來確認 token 還有效；已離職的員工回 401。"""
    profile = employee_profile(employee_id)
    if profile is None:
        raise HTTPException(status_code=401, detail=UNAUTHORIZED)
    return profile
