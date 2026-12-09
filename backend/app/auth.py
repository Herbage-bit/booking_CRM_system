"""密碼雜湊與 JWT。密碼一律在這裡以 bcrypt 處理，資料庫只存、只收 hash。"""

from datetime import UTC, datetime, timedelta
from typing import Any

import bcrypt
import jwt

from .config import settings

_ALGORITHM = "HS256"
# token 是發給誰的（JWT 的 aud）。之後 LINE LIFF 的客戶 token 用 "client"，兩種 token 互相不能通用：
# 沒有 aud 時，客戶 token 的 sub（客戶編號）會被員工 API 當成 employee_id
AUDIENCE_EMPLOYEE = "employee"
# bcrypt 只看前 72 bytes，bcrypt 5 超過會直接丟 ValueError
MAX_PASSWORD_BYTES = 72
# 設定密碼（新增員工、重設密碼）時的最短長度；登入時不檢查
MIN_PASSWORD_LENGTH = 8

# 帳號不存在時也拿這個 hash 跑一次比對，讓「帳號不存在」與「密碼錯誤」花的時間相同，
# 不然看回應快慢就能猜出帳號是否存在
_DUMMY_HASH = bcrypt.hashpw(b"dummy-password-for-timing", bcrypt.gensalt())


class AuthConfigError(RuntimeError):
    """JWT_SECRET 沒設定或太短。"""


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("ascii")


def verify_password(password: str, password_hash: str | None) -> bool:
    """password_hash 為 None（帳號不存在或已離職）時，仍以假 hash 比對一次再回傳 False。"""
    data = password.encode("utf-8")
    if len(data) > MAX_PASSWORD_BYTES:
        data = b""  # 超過長度一定不是正確密碼（設定密碼時就擋掉了）；仍跑一次比對，時間才一致
    target = password_hash.encode("utf-8") if password_hash else _DUMMY_HASH
    try:
        ok = bcrypt.checkpw(data, target)
    except ValueError:
        # 資料庫裡的 hash 不是 bcrypt 格式（例如舊的佔位字串）：當成登入失敗
        bcrypt.checkpw(data, _DUMMY_HASH)
        return False
    return ok and password_hash is not None


def _secret() -> str:
    if len(settings.jwt_secret) < 32:
        raise AuthConfigError("JWT_SECRET 未設定或少於 32 字元")
    return settings.jwt_secret


def create_token(employee: dict[str, Any]) -> str:
    """員工的 token（aud = employee）。"""
    now = datetime.now(UTC)
    claims = {
        "aud": AUDIENCE_EMPLOYEE,
        "sub": str(employee["employee_id"]),
        "username": employee["username"],
        "position_id": employee["position_id"],
        "clinic_id": employee["clinic_id"],
        "iat": now,
        "exp": now + timedelta(hours=settings.jwt_expire_hours),
    }
    return jwt.encode(claims, _secret(), algorithm=_ALGORITHM)


def decode_token(token: str, *, audience: str) -> dict[str, Any] | None:
    """驗證簽章、到期時間與 aud；無效時回傳 None。

    audience 一定要指定（keyword-only），呼叫端要明講自己收哪一種 token。
    沒有 aud 的 token（加上 aud 之前簽的）、aud 不符的 token 都視為無效。
    """
    try:
        return jwt.decode(
            token,
            _secret(),
            algorithms=[_ALGORITHM],
            audience=audience,
            options={"require": ["sub", "exp", "aud"]},
        )
    except jwt.InvalidTokenError:
        return None
