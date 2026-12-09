import logging

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException  # 也涵蓋路由不存在的 404

from . import auth, db
from .config import settings
from .deps import get_operator
from .errors import BusinessError, business_error_handler
from .routers import auth as auth_router
from .routers import bookings, clients, employees, masters, purchases, reports, settlements

logging.basicConfig(level=logging.INFO)

app = FastAPI(title="自費物理治療預約與客戶管理系統 API")

if settings.cors_origin_list:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_methods=["*"],
        allow_headers=["*"],
    )

# 錯誤回應一律是 {"code": ..., "message": ...}，前端直接顯示 message
app.add_exception_handler(BusinessError, business_error_handler)


@app.exception_handler(db.DatabaseError)
async def database_error_handler(_: Request, __: db.DatabaseError) -> JSONResponse:
    return JSONResponse(status_code=500, content={"code": 500, "message": "資料庫發生錯誤，請稍後再試"})


@app.exception_handler(auth.AuthConfigError)
async def auth_config_error_handler(_: Request, exc: auth.AuthConfigError) -> JSONResponse:
    logging.getLogger(__name__).error("登入設定有誤：%s", exc)
    return JSONResponse(status_code=500, content={"code": 500, "message": "伺服器的登入設定有誤，請聯絡管理員"})


@app.exception_handler(HTTPException)
async def http_error_handler(_: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"code": exc.status_code, "message": str(exc.detail)})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", [])[1:])
    message = first.get("msg", "輸入資料格式錯誤").removeprefix("Value error, ")
    # 不回傳 exc.errors() 本身：裡面可能有 ValueError 物件，無法轉成 JSON
    return JSONResponse(status_code=422, content={"code": 422, "message": f"{field}：{message}" if field else message})


@app.get("/api/health", tags=["系統"])
def health():
    db.run("SELECT 1 AS ok")
    return {"status": "ok", "auth_mode": settings.auth_mode}


# /auth/login 與 /health 不需要登入；其他 API（包括讀取）一律要登入，沒有 token 或已離職回 401。
# 各 API 另外以 CurrentOperator 取得操作者（分院隔離、傳給 SP 的 @operator）；
# FastAPI 在同一個 request 內只執行一次同一個 dependency，所以只查一次員工資料
app.include_router(auth_router.router, prefix="/api")
_login_required = [Depends(get_operator)]
_data_routers = (
    masters.router,
    employees.router,
    bookings.router,
    clients.router,
    purchases.router,
    reports.router,
    settlements.router,
)
for _router in _data_routers:
    app.include_router(_router, prefix="/api", dependencies=_login_required)
