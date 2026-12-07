"""目前操作者：從 Authorization: Bearer <JWT> 讀取。

AUTH_MODE=dev 時，沒有帶 token 的請求另外接受 header X-Dev-Employee-Id（給 pytest 與 curl 用；
前端一律走登入）。正式環境不可設為 dev。
"""

from typing import Annotated

from fastapi import Depends, Header, HTTPException

from . import auth
from .config import settings

UNAUTHORIZED = "尚未登入或登入已過期，請重新登入"


def _bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    return token.strip() if scheme.lower() == "bearer" and token.strip() else None


def get_current_employee(
    authorization: Annotated[str | None, Header()] = None,
    x_dev_employee_id: Annotated[int | None, Header()] = None,
) -> int:
    token = _bearer_token(authorization)
    if token is not None:
        claims = auth.decode_token(token)
        if claims is None:
            raise HTTPException(status_code=401, detail=UNAUTHORIZED)
        # 員工是否存在、是否在職由各 SP 檢查（錯誤代碼 50001、50108 等）
        return int(claims["sub"])
    if settings.auth_mode == "dev" and x_dev_employee_id is not None:
        return x_dev_employee_id
    raise HTTPException(status_code=401, detail=UNAUTHORIZED)


CurrentEmployee = Annotated[int, Depends(get_current_employee)]
