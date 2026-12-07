"""登入。密碼比對在這裡以 bcrypt 進行；資料庫只透過 usp_get_employee_login 提供 hash。
Google 登入以白名單判斷（見 app/google_auth.py），成功後發的 token 與密碼登入相同。"""

from typing import Any

from fastapi import APIRouter, HTTPException

from .. import auth, db, google_auth
from ..config import settings
from ..deps import UNAUTHORIZED, CurrentEmployee, employee_profile, employee_profile_by_email
from ..schemas import GoogleLoginRequest, LoginRequest

router = APIRouter(prefix="/auth", tags=["登入"])

# 帳號不存在、已離職、密碼錯誤一律回同一個訊息，避免試出哪些帳號存在
LOGIN_FAILED = "帳號或密碼錯誤"
GOOGLE_DISABLED = "未啟用 Google 登入"
GOOGLE_INVALID = "Google 登入驗證失敗，請重新登入"
# 不在白名單、已離職、網域不符一律同一個訊息
GOOGLE_NOT_ALLOWED = "這個 Google 帳號沒有本系統的登入權限，請聯絡管理員"
GOOGLE_UNAVAILABLE = "暫時無法連線到 Google，請稍後再試或改用帳號密碼登入"


def _login_response(profile: dict[str, Any]) -> dict[str, Any]:
    return {"access_token": auth.create_token(profile), "token_type": "bearer", "employee": profile}


@router.get("/config")
def auth_config():
    """登入頁需要的設定（不需要登入）。google_client_id 為 null 時不顯示 Google 登入按鈕。"""
    return {"google_client_id": settings.google_client_id or None}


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
    return _login_response(profile)


@router.post("/google")
def google_login(body: GoogleLoginRequest):
    """前端以 Google Identity Services 取得 ID token（credential）後呼叫。
    驗證 token 後，email 符合白名單規則、而且是在職員工的 email 才發 token。"""
    if not google_auth.enabled():
        raise HTTPException(status_code=404, detail=GOOGLE_DISABLED)
    try:
        claims = google_auth.verify_id_token(body.credential)
    except google_auth.GoogleUnavailableError:
        raise HTTPException(status_code=503, detail=GOOGLE_UNAVAILABLE) from None
    if claims is None:
        raise HTTPException(status_code=401, detail=GOOGLE_INVALID)
    email = google_auth.allowed_email(claims)
    profile = employee_profile_by_email(email) if email else None
    if profile is None:
        raise HTTPException(status_code=401, detail=GOOGLE_NOT_ALLOWED)
    return _login_response(profile)


@router.get("/me")
def me(employee_id: CurrentEmployee):
    """目前登入的員工。前端重新整理時用來確認 token 還有效；已離職的員工回 401。"""
    profile = employee_profile(employee_id)
    if profile is None:
        raise HTTPException(status_code=401, detail=UNAUTHORIZED)
    return profile
