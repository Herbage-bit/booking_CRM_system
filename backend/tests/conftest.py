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
    return TestClient(app)


OPERATOR = {"X-Dev-Employee-Id": "1"}
