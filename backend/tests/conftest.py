import os

import pyodbc
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


@pytest.fixture(scope="session")
def client():
    # API 測試需要本機的 booking_sys（已灌 seed）；連不上就略過。
    # CI 設 REQUIRE_DB=1：連不上就算失敗，避免測試全被略過卻顯示通過
    try:
        pyodbc.connect(settings.db_connection_string, timeout=3).close()
    except pyodbc.Error as e:
        if os.environ.get("REQUIRE_DB") == "1":
            pytest.fail(f"REQUIRE_DB=1 但連不上資料庫：{e}")
        pytest.skip("連不上資料庫，略過 API 測試")
    settings.auth_mode = "dev"
    # CI 沒有 .env：用測試專用的金鑰簽 token
    if len(settings.jwt_secret) < 32:
        settings.jwt_secret = "pytest-only-secret-" + "x" * 32
    # 所有資料 API 都要登入：預設以管理員（dev header）呼叫
    return TestClient(app, headers=OPERATOR)


@pytest.fixture(scope="session")
def anon_client(client):
    """沒有登入（不帶 token、也不帶 dev header）。依賴 client，確保已確認資料庫可連線並設定好 settings。"""
    return TestClient(app)


OPERATOR = {"X-Dev-Employee-Id": "1"}
# seed 員工的開發用密碼，要與 db/seed/seed_mock_data.sql 開頭的說明一致
DEV_PASSWORD = "crm-dev-pass"
