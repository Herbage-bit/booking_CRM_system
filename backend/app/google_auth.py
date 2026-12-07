"""Google 登入：驗證前端從 Google Identity Services 拿到的 ID token，決定能不能登入。

白名單：不另外記 Google 帳號（sub），Google 帳號的 email = 在職員工的 email（employee.email，全系統唯一）
就能登入。所以只接受 Google 有驗證過、而且歸屬由 Google 管理的 email：
  - email_verified 一定要是 true；
  - Google Workspace 帳號（ID token 有 hd）：hd 要在 GOOGLE_ALLOWED_DOMAINS 裡；
  - 一般帳號（沒有 hd）：只接受 @gmail.com（而且 gmail.com 要在 GOOGLE_ALLOWED_DOMAINS 裡）。
    用其他信箱註冊的 Google 帳號，信箱的歸屬不由 Google 管理，不接受。
GOOGLE_CLIENT_ID 沒設定時整個功能不啟用。
"""

from typing import Any

import jwt

from .config import settings

GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")
_GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs"
GMAIL_DOMAIN = "gmail.com"

# Google 的公鑰會輪替；PyJWKClient 依 token 的 kid 取對應的公鑰並快取，找不到 kid 時才重新下載
_jwk_client: jwt.PyJWKClient | None = None


class GoogleUnavailableError(RuntimeError):
    """連不上 Google 取得公鑰（不是 token 本身的問題）。"""


def enabled() -> bool:
    return bool(settings.google_client_id)


def _signing_key(token: str) -> Any:
    global _jwk_client
    if _jwk_client is None:
        _jwk_client = jwt.PyJWKClient(_GOOGLE_CERTS_URL, cache_keys=True, lifespan=3600, timeout=10)
    try:
        return _jwk_client.get_signing_key_from_jwt(token).key
    except jwt.PyJWKClientConnectionError as exc:
        raise GoogleUnavailableError("無法取得 Google 的公鑰") from exc


def verify_id_token(token: str) -> dict[str, Any] | None:
    """驗證簽章（Google 的公鑰）、aud（我們的 client ID）、iss、到期時間；無效時回傳 None。"""
    try:
        return jwt.decode(
            token,
            _signing_key(token),
            algorithms=["RS256"],
            audience=settings.google_client_id,
            issuer=GOOGLE_ISSUERS,
            options={"require": ["exp", "iat", "iss", "aud", "sub", "email"]},
        )
    except (jwt.InvalidTokenError, jwt.PyJWKClientError):
        # PyJWKClientError：token 格式錯、或 kid 不是 Google 的公鑰
        return None


def allowed_email(claims: dict[str, Any]) -> str | None:
    """符合白名單規則時回傳 email（小寫），否則 None。是不是在職員工另外查資料庫。"""
    if claims.get("email_verified") is not True:
        return None
    email = str(claims.get("email", "")).strip().lower()
    local, _, domain = email.rpartition("@")
    if not local or not domain:
        return None
    allowed = settings.google_allowed_domain_list
    hosted_domain = str(claims.get("hd") or "").lower()
    if hosted_domain:
        return email if hosted_domain in allowed else None
    return email if domain == GMAIL_DOMAIN and GMAIL_DOMAIN in allowed else None
