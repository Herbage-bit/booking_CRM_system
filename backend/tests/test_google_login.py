"""Google 登入（白名單）。不連 Google：用測試產生的 RSA 金鑰簽 ID token，並換掉取公鑰的函式。

seed 員工的 email 是 <username>@example.com，所以測試把 example.com 當成 Google Workspace 網域（hd）。
"""

import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app import google_auth
from app.config import settings

CLIENT_ID = "pytest-client-id.apps.googleusercontent.com"
_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_REAL_SIGNING_KEY = google_auth._signing_key


@pytest.fixture
def google_enabled(client, monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", CLIENT_ID)
    monkeypatch.setattr(settings, "google_allowed_domains", "example.com, gmail.com")
    monkeypatch.setattr(google_auth, "_signing_key", lambda token: _KEY.public_key())


def _id_token(key=_KEY, **overrides):
    now = int(time.time())
    claims = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": "1234567890",
        "email": "sam@example.com",
        "email_verified": True,
        "hd": "example.com",
        "iat": now,
        "exp": now + 3600,
    }
    claims.update(overrides)
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test"})


def _google_login(anon_client, token):
    return anon_client.post("/api/auth/google", json={"credential": token})


def test_disabled_without_client_id(anon_client, monkeypatch):
    monkeypatch.setattr(settings, "google_client_id", "")
    assert anon_client.get("/api/auth/config").json() == {"google_client_id": None}
    r = _google_login(anon_client, _id_token())
    assert r.status_code == 404 and r.json()["message"] == "未啟用 Google 登入"


def test_config_exposes_client_id(anon_client, google_enabled):
    assert anon_client.get("/api/auth/config").json() == {"google_client_id": CLIENT_ID}


def test_whitelisted_employee_logs_in(anon_client, google_enabled):
    r = _google_login(anon_client, _id_token())
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["employee"]["username"] == "sam" and "password_hash" not in body["employee"]
    # 發的是一般的登入 token
    me = anon_client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200 and me.json()["employee_id"] == body["employee"]["employee_id"]


def test_email_match_ignores_case(anon_client, google_enabled):
    assert _google_login(anon_client, _id_token(email="Sam@Example.COM")).status_code == 200


@pytest.mark.parametrize(
    "claims",
    [
        {"aud": "someone-else.apps.googleusercontent.com"},
        {"iss": "https://evil.example.com"},
        {"exp": int(time.time()) - 60},
        {"email": None},  # 缺 email
    ],
    ids=["wrong-audience", "wrong-issuer", "expired", "no-email"],
)
def test_invalid_token_rejected(anon_client, google_enabled, claims):
    r = _google_login(anon_client, _id_token(**claims))
    assert r.status_code == 401 and r.json()["message"] == "Google 登入驗證失敗，請重新登入"


def test_wrong_signature_rejected(anon_client, google_enabled):
    r = _google_login(anon_client, _id_token(key=_OTHER_KEY))
    assert r.status_code == 401 and "驗證失敗" in r.json()["message"]


def test_garbage_token_rejected(anon_client, google_enabled, monkeypatch):
    # 用原本的取公鑰函式：格式錯的 token 在讀 header（kid）時就失敗，不會連到 Google
    monkeypatch.setattr(google_auth, "_signing_key", _REAL_SIGNING_KEY)
    assert _google_login(anon_client, "not-a-jwt").status_code == 401


@pytest.mark.parametrize(
    "claims",
    [
        {"email_verified": False},
        {"hd": "other-company.com"},  # Workspace 網域不在允許清單
        {"hd": None},  # 沒有 hd 的一般帳號只接受 gmail.com
        {"email": "nobody@example.com"},  # 不在員工資料（白名單）
        {"email": "leo@example.com"},  # 已離職
    ],
    ids=["unverified", "domain-not-allowed", "non-gmail-personal", "not-employee", "resigned"],
)
def test_not_allowed(anon_client, google_enabled, claims):
    r = _google_login(anon_client, _id_token(**claims))
    assert r.status_code == 401 and r.json()["message"] == "這個 Google 帳號沒有本系統的登入權限，請聯絡管理員"


def test_gmail_requires_gmail_in_allowed_domains(anon_client, google_enabled, monkeypatch):
    # gmail 帳號沒有 hd；沒有員工用這個 gmail，所以允許 gmail.com 時也是「沒有權限」，但會先過網域檢查
    claims = {"email": "someone@gmail.com", "hd": None}
    assert google_auth.allowed_email(jwt.decode(_id_token(**claims), options={"verify_signature": False})) is not None
    monkeypatch.setattr(settings, "google_allowed_domains", "example.com")
    assert google_auth.allowed_email(jwt.decode(_id_token(**claims), options={"verify_signature": False})) is None


def test_google_unreachable(anon_client, google_enabled, monkeypatch):
    def unreachable(token):
        raise google_auth.GoogleUnavailableError()

    monkeypatch.setattr(google_auth, "_signing_key", unreachable)
    assert _google_login(anon_client, _id_token()).status_code == 503
