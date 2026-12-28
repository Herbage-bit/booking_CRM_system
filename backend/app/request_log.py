"""請求紀錄：每個 /api/* 請求一行，寫到標準輸出（ECS 由 awslogs 送到 CloudWatch）。

不記查詢字串（客戶搜尋帶姓名、電話）、header（Authorization）與 request body。
"""

import ipaddress
import logging
import time
from collections.abc import Awaitable, Callable
from urllib.parse import quote

from fastapi import Request, Response

from .config import settings

logger = logging.getLogger(__name__)


def _valid_ip(value: str) -> str | None:
    # 帶 zone 的 IPv6（fe80::1%...）% 後面可以是任何文字，不接受，避免把別人寫的內容記進 log
    if "%" in value:
        return None
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return None


def client_ip(request: Request) -> str:
    """真實來源 IP：X-Forwarded-For 從後面數第 trusted_proxy_count 個。

    每一層代理把「連進來的那一端」的 IP 加在最後，所以只有最後 N 個是自己的代理寫的；
    更前面的是使用者自己送來的，可以偽造。0 層、位址數不足、不是合法 IP 時，用連線的來源 IP。
    """
    count = settings.trusted_proxy_count
    if count > 0:
        # 同名的 header 可能有好幾個，要全部接起來（headers.get 只拿第一個，那個是使用者送的）
        addresses = ",".join(request.headers.getlist("X-Forwarded-For")).split(",")
        if len(addresses) >= count and (ip := _valid_ip(addresses[-count].strip())):
            return ip
    return request.client.host if request.client else "-"


async def log_request(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    # scope["path"] 不含查詢字串，但已經解碼過：重新編碼，網址裡的 %0A 才不會變成換行、偽造出另一行紀錄
    path = quote(request.scope["path"])
    if not path.startswith("/api/"):
        return await call_next(request)
    started = time.perf_counter()
    status = 500  # 沒處理的例外由更外層的 Starlette 回 500，這裡拿不到那個回應
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        logger.info(
            "ip=%s method=%s path=%s status=%d duration_ms=%.0f",
            client_ip(request),
            request.method,
            path,
            status,
            (time.perf_counter() - started) * 1000,
        )
