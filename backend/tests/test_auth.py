"""登入與目前操作者：需要 seed 的員工（密碼見 conftest.DEV_PASSWORD）。
驗證 token 的測試用 anon_client：client 預設帶 dev header，沒有有效 token 時會被它接手。"""

from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app import auth
from app.config import settings

from .conftest import DEV_PASSWORD


def _login(client, username: str, password: str = DEV_PASSWORD):
    return client.post("/api/auth/login", json={"username": username, "password": password})


def test_login_success_returns_token_and_profile(client):
    r = _login(client, "admin")
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer"
    assert body["employee"]["employee_id"] == 1
    assert body["employee"]["position_id"] == 1
    assert "password_hash" not in body["employee"]
    claims = jwt.decode(body["access_token"], settings.jwt_secret, algorithms=["HS256"], audience="employee")
    assert claims["sub"] == "1" and claims["clinic_id"] == body["employee"]["clinic_id"]
    assert claims["aud"] == "employee"


def test_login_trims_and_ignores_case_of_username(client):
    assert _login(client, "  SAM ").status_code == 200


@pytest.mark.parametrize(
    "username, password",
    [
        ("admin", "wrong-password"),  # 密碼錯誤
        ("no_such_user", DEV_PASSWORD),  # 帳號不存在
        ("leo", DEV_PASSWORD),  # 已離職（seed 的 Leo）
        ("admin", "x" * 100),  # 超過 bcrypt 72 bytes
    ],
)
def test_login_failures_share_one_message(client, username, password):
    r = _login(client, username, password)
    assert r.status_code == 401
    assert r.json() == {"code": 401, "message": "帳號或密碼錯誤"}


def test_login_validation(client):
    assert client.post("/api/auth/login", json={"username": "", "password": "x"}).status_code == 422


def test_me_with_token(anon_client):
    token = _login(anon_client, "amy").json()["access_token"]
    r = anon_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
    assert r.json()["username"] == "amy"
    assert r.json()["clinic_name"]


@pytest.mark.parametrize(
    "header",
    [
        "Bearer not-a-jwt",
        "Basic YWRtaW46eA==",
    ],
)
def test_bad_authorization_is_401(anon_client, header):
    r = anon_client.get("/api/auth/me", headers={"Authorization": header})
    assert r.status_code == 401


def test_expired_token_is_401(anon_client):
    past = datetime.now(UTC) - timedelta(hours=1)
    token = jwt.encode({"sub": "1", "exp": past}, settings.jwt_secret, algorithm="HS256")
    assert anon_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_token_signed_with_other_secret_is_401(anon_client):
    token = jwt.encode(
        {"sub": "1", "exp": datetime.now(UTC) + timedelta(hours=1)}, "another-secret-" + "y" * 32, algorithm="HS256"
    )
    assert anon_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


@pytest.mark.parametrize(
    "extra",
    [
        {},  # 沒有 aud（加上 aud 之前簽的 token）
        {"aud": "client"},  # 之後 LINE LIFF 的客戶 token：sub 是客戶，不能被當成 employee_id
    ],
)
def test_token_without_employee_audience_is_401(anon_client, extra):
    # 簽章正確、sub 指向在職的管理員，只差 aud
    claims = {"sub": "1", "exp": datetime.now(UTC) + timedelta(hours=1), **extra}
    token = jwt.encode(claims, settings.jwt_secret, algorithm="HS256")
    assert anon_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    assert anon_client.get("/api/clinics", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_resigned_employee_token_is_rejected_by_me(anon_client):
    # 登入後才離職的情況：token 還沒過期，但 /auth/me 依在職判斷
    token = auth.create_token({"employee_id": 11, "username": "leo", "position_id": 2, "clinic_id": 2})
    assert anon_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_dev_header_only_in_dev_mode(client, monkeypatch):
    assert client.get("/api/auth/me", headers={"X-Dev-Employee-Id": "1"}).status_code == 200
    monkeypatch.setattr(settings, "auth_mode", "jwt")
    r = client.get("/api/auth/me", headers={"X-Dev-Employee-Id": "1"})
    assert r.status_code == 401
    # jwt 模式下 token 照常可用
    token = _login(client, "admin").json()["access_token"]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 200


def test_missing_secret_is_500(client, monkeypatch):
    monkeypatch.setattr(settings, "jwt_secret", "")
    r = _login(client, "admin")
    assert r.status_code == 500
    assert r.json()["message"] == "伺服器的登入設定有誤，請聯絡管理員"


def test_verify_password_handles_non_bcrypt_hash():
    # 舊 seed 的佔位字串（含中文、不是 bcrypt 格式）：當成登入失敗，不丟錯
    assert auth.verify_password("x", "!seed-placeholder: 不是 bcrypt") is False
    assert auth.verify_password("x", None) is False
    assert auth.verify_password("pw", auth.hash_password("pw")) is True
