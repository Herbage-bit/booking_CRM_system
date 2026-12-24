"""請求紀錄（app/request_log.py）：來源 IP 的取法，以及紀錄裡不能有的內容。
不需要資料庫：打一個不存在的路徑，回 404 也會留下紀錄。"""

import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings, settings
from app.main import app

PATH = "/api/__no_such_path__"
PEER = "10.0.1.23"  # 連線的來源 IP：部署後是 ALB 的內部 IP
USER = "203.0.113.7"
CLOUDFRONT = "130.176.1.1"
FORGED = "1.2.3.4"


@pytest.fixture
def logged(monkeypatch, caplog):
    """設定代理層數、送出請求，回傳留下的那一行紀錄。"""
    monkeypatch.setattr(settings, "origin_secret", "")

    def _logged(proxies: int, forwarded=(), path: str = PATH, method: str = "GET", **kwargs) -> str:
        monkeypatch.setattr(settings, "trusted_proxy_count", proxies)
        caplog.clear()
        headers = [("X-Forwarded-For", v) for v in forwarded] + kwargs.pop("headers", [])
        with caplog.at_level(logging.INFO, logger="app.request_log"):
            TestClient(app, client=(PEER, 50000)).request(method, path, headers=headers, **kwargs)
        lines = [r.getMessage() for r in caplog.records if r.name == "app.request_log"]
        assert len(lines) == 1
        return lines[0]

    return _logged


def _ip(line: str) -> str:
    return line.split()[0].removeprefix("ip=")


def test_two_proxies_uses_second_from_last(logged):
    assert _ip(logged(2, [f"{USER}, {CLOUDFRONT}"])) == USER


def test_forged_addresses_are_ignored(logged):
    assert _ip(logged(2, [f"{FORGED}, 5.6.7.8, {USER}, {CLOUDFRONT}"])) == USER


def test_forged_separate_header_is_ignored(logged):
    # 使用者另外送一個同名的 header：要接起來再從後面數，不能只看第一個
    assert _ip(logged(2, [f"{FORGED}, 5.6.7.8", f"{USER}, {CLOUDFRONT}"])) == USER


def test_ipv6(logged):
    assert _ip(logged(2, [f"2001:db8::1, {CLOUDFRONT}"])) == "2001:db8::1"


def test_no_header_falls_back_to_peer(logged):
    # ALB 直接打 /api/health 的健康檢查
    assert _ip(logged(2)) == PEER


@pytest.mark.parametrize("value", [CLOUDFRONT, ""])
def test_too_few_addresses_falls_back_to_peer(logged, value):
    assert _ip(logged(2, [value])) == PEER


@pytest.mark.parametrize("value", ["unknown", "", "999.1.1.1", "203.0.113.7:443", "fe80::1%x status=200"])
def test_invalid_address_falls_back_to_peer(logged, value):
    assert _ip(logged(2, [f"{value}, {CLOUDFRONT}"])) == PEER


def test_zero_proxies_ignores_header(logged):
    assert _ip(logged(0, [f"{USER}, {CLOUDFRONT}"])) == PEER


def test_default_is_zero_and_negative_is_rejected(monkeypatch):
    monkeypatch.delenv("TRUSTED_PROXY_COUNT", raising=False)
    assert Settings(_env_file=None).trusted_proxy_count == 0
    with pytest.raises(ValidationError):
        Settings(_env_file=None, trusted_proxy_count=-1)


def test_line_has_no_query_header_or_body(logged):
    line = logged(
        0,
        path=f"{PATH}?q=王小明&phone=0912345678",
        method="POST",
        headers=[("Authorization", "Bearer secret-token")],
        json={"password": "secret-password"},
    )
    prefix, duration = line.rsplit("=", 1)
    assert prefix == f"ip={PEER} method=POST path={PATH} status=404 duration_ms"
    assert duration.isdigit()


def test_newline_in_path_stays_on_one_line(logged):
    line = logged(0, path="/api/x%0Aip=1.2.3.4%20method=GET")
    assert "\n" not in line
    assert "path=/api/x%0Aip%3D1.2.3.4%20method%3DGET status=404" in line


def test_rejected_by_origin_check_is_logged(logged, monkeypatch):
    monkeypatch.setattr(settings, "origin_secret", "x" * 32)
    assert "status=403" in logged(0)


def test_unhandled_exception_is_logged_as_500(monkeypatch, caplog):
    def boom(*_):
        raise RuntimeError("boom")

    monkeypatch.setattr(settings, "origin_secret", "")
    monkeypatch.setattr("app.main.db.run", boom)
    with caplog.at_level(logging.INFO, logger="app.request_log"):
        r = TestClient(app, raise_server_exceptions=False).get("/api/health")
    assert r.status_code == 500
    assert [r.getMessage() for r in caplog.records if r.name == "app.request_log"][0].count("status=500") == 1


def test_non_api_path_is_not_logged(caplog):
    with caplog.at_level(logging.INFO, logger="app.request_log"):
        TestClient(app).get("/no-such-page")
    assert not [r for r in caplog.records if r.name == "app.request_log"]


def test_uvicorn_access_log_is_disabled():
    # uvicorn 的存取紀錄含查詢字串，不能重新打開
    assert logging.getLogger("uvicorn.access").disabled
