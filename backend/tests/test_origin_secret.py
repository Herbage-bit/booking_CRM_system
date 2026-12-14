"""來源檢查（ORIGIN_SECRET）：有設定時只接受帶正確 X-Origin-Verify 的請求。
不需要資料庫：被擋下時不會進到路由；通過時打一個不存在的路徑，回 404 就代表通過了檢查。"""

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import ORIGIN_HEADER, app

SECRET = "origin-secret-for-pytest-" + "x" * 16
MISSING_PATH = "/api/__no_such_path__"


@pytest.fixture
def raw_client(monkeypatch):
    monkeypatch.setattr(settings, "origin_secret", SECRET)
    return TestClient(app)


def test_missing_header_is_rejected(raw_client):
    r = raw_client.get(MISSING_PATH)
    assert r.status_code == 403
    assert r.json()["code"] == 403


def test_wrong_header_is_rejected(raw_client):
    r = raw_client.get(MISSING_PATH, headers={ORIGIN_HEADER: SECRET + "x"})
    assert r.status_code == 403


def test_login_is_also_rejected(raw_client):
    # 不需要登入的 API 也一樣要經過 CloudFront
    r = raw_client.post("/api/auth/login", json={"username": "a", "password": "b"})
    assert r.status_code == 403


def test_correct_header_passes(raw_client):
    r = raw_client.get(MISSING_PATH, headers={ORIGIN_HEADER: SECRET})
    assert r.status_code == 404


def test_not_checked_when_secret_is_empty(monkeypatch):
    monkeypatch.setattr(settings, "origin_secret", "")
    r = TestClient(app).get(MISSING_PATH)
    assert r.status_code == 404
