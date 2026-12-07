import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException  # 也涵蓋路由不存在的 404

from . import db
from .config import settings
from .errors import BusinessError, business_error_handler
from .routers import bookings, clients, masters, purchases, reports

logging.basicConfig(level=logging.INFO)

app = FastAPI(title="自費物理治療個案管理 CRM API")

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


app.include_router(masters.router, prefix="/api")
app.include_router(bookings.router, prefix="/api")
app.include_router(clients.router, prefix="/api")
app.include_router(purchases.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
