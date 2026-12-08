"""密碼雜湊與 JWT。密碼一律在這裡以 bcrypt 處理，資料庫只存、只收 hash。"""

from datetime import UTC, datetime, timedelta
from typing import Any

import bcrypt
import jwt

from .config import settings

_ALGORITHM = "HS256"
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
    now = datetime.now(UTC)
    claims = {
        "sub": str(employee["employee_id"]),
        "username": employee["username"],
        "position_id": employee["position_id"],
        "clinic_id": employee["clinic_id"],
        "iat": now,
        "exp": now + timedelta(hours=settings.jwt_expire_hours),
    }
    return jwt.encode(claims, _secret(), algorithm=_ALGORITHM)


def decode_token(token: str) -> dict[str, Any] | None:
    """驗證簽章與到期時間；無效時回傳 None。"""
    try:
        return jwt.decode(token, _secret(), algorithms=[_ALGORITHM], options={"require": ["sub", "exp"]})
    except jwt.InvalidTokenError:
        return None
