import pyodbc
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


@pytest.fixture(scope="session")
def client():
    # API 測試需要本機的 booking_sys（已灌 seed）；連不上就略過
    try:
        pyodbc.connect(settings.db_connection_string, timeout=3).close()
    except pyodbc.Error:
        pytest.skip("連不上資料庫，略過 API 測試")
    settings.auth_mode = "dev"
    return TestClient(app)


OPERATOR = {"X-Dev-Employee-Id": "1"}
