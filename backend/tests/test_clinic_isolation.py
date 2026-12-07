"""分院資料隔離：非管理員只能讀寫自己分院的資料，管理員不受影響。

以 seed 的治療師 Amy（台中，clinic_id 2）登入；台北（clinic_id 1）是「其他分院」。
寫入的測試都應該在呼叫 SP 前被擋下，不會改到資料。
"""

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import auth
from app.main import app

from .conftest import DEV_PASSWORD

AMY_ID = 5
OWN, OTHER = 2, 1  # Amy 的分院（台中）、其他分院（台北）
SAM_ID = 2  # 台北的治療師
NOT_FOUND = {"code": 404}


def _bearer(token: str) -> TestClient:
    return TestClient(app, headers={"Authorization": f"Bearer {token}"})


@pytest.fixture(scope="module")
def amy(anon_client):
    r = anon_client.post("/api/auth/login", json={"username": "amy", "password": DEV_PASSWORD})
    assert r.status_code == 200
    assert r.json()["employee"]["clinic_id"] == OWN
    return _bearer(r.json()["access_token"])


def _range(days: int = 30) -> dict:
    now = datetime.now().replace(microsecond=0)
    return {"from": (now - timedelta(days=days)).isoformat(), "to": (now + timedelta(days=days)).isoformat()}


def _one_client(client, clinic_id: int) -> dict:
    return client.get("/api/clients", params={"clinic_id": clinic_id, "limit": 1}).json()[0]


def _one_booking(client, clinic_id: int, status: str) -> dict:
    rows = client.get("/api/bookings", params={**_range(), "clinic_id": clinic_id, "status": [status]}).json()
    assert rows, f"分院 {clinic_id} 沒有 {status} 的時段"
    return rows[0]


def _one_purchase(client, clinic_id: int) -> dict:
    return client.get("/api/purchases", params={"clinic_id": clinic_id, "limit": 1}).json()[0]


def _future_slot(employee_id: int, days: int = 30) -> dict:
    start = (datetime.now() + timedelta(days=days)).replace(hour=10, minute=0, second=0, microsecond=0)
    return {"employee_id": employee_id, "started_at": start.isoformat(), "ended_at": (start + timedelta(hours=1)).isoformat()}


def _assert_hidden(r, missing):
    """其他分院的資料與不存在的資料回應完全相同，不洩漏存在與否。"""
    assert r.status_code == 404
    assert r.json() == missing.json()


# ---------- 列表：沒帶 clinic_id 時只看到自己分院；帶別的分院 403 ----------


@pytest.mark.parametrize(
    "path, params, column",
    [
        ("/api/clients", {"limit": 100}, "clinic_visit"),
        ("/api/bookings", _range(), "clinic_id"),
        ("/api/purchases", {"limit": 500}, "clinic_visit"),
        ("/api/employees", {}, "clinic_id"),
    ],
)
def test_lists_are_scoped_to_own_clinic(amy, client, path, params, column):
    rows = amy.get(path, params=params).json()
    assert rows and all(r[column] == OWN for r in rows)
    # 管理員看得到其他分院
    assert any(r[column] != OWN for r in client.get(path, params=params).json())


@pytest.mark.parametrize(
    "path, params",
    [
        ("/api/clients", {}),
        ("/api/bookings", _range()),
        ("/api/purchases", {}),
        ("/api/employees", {}),
        ("/api/reports/performance", _range()),
        ("/api/reports/revenue", _range()),
        ("/api/reports/rebuy-rate", {"before": datetime.now().isoformat()}),
    ],
)
def test_other_clinic_param_is_forbidden(amy, client, path, params):
    r = amy.get(path, params={**params, "clinic_id": OTHER})
    assert r.status_code == 403
    assert r.json()["message"] == "不能查詢或操作其他分院的資料"
    # 帶自己的分院可以；管理員帶任何分院都可以
    assert amy.get(path, params={**params, "clinic_id": OWN}).status_code == 200
    assert client.get(path, params={**params, "clinic_id": OTHER}).status_code == 200


def test_search_by_record_no_of_other_clinic_finds_nothing(amy, client):
    other = _one_client(client, OTHER)
    rows = amy.get("/api/clients", params={"q": str(other["client_id"])}).json()
    assert other["client_id"] not in {r["client_id"] for r in rows}
    assert all(r["clinic_visit"] == OWN for r in rows)


# ---------- 報表 ----------


def test_reports_only_show_own_clinic(amy, client):
    for path in ("/api/reports/performance", "/api/reports/revenue"):
        mine = amy.get(path, params={**_range(), "group_by": "clinic"}).json()
        assert mine["rows"] and all(r["group_key"] == OWN for r in mine["rows"])
        # 與管理員查自己分院的結果相同
        assert mine == client.get(path, params={**_range(), "group_by": "clinic", "clinic_id": OWN}).json()


def test_rebuy_rate_scoped_to_own_clinic(amy, client):
    before = {"before": datetime.now().isoformat()}
    mine = amy.get("/api/reports/rebuy-rate", params=before).json()
    assert mine["by_employee"] and all(e["clinic_id"] == OWN for e in mine["by_employee"])
    assert mine == client.get("/api/reports/rebuy-rate", params={**before, "clinic_id": OWN}).json()
    # 全公司的客戶數比單一分院多
    everyone = client.get("/api/reports/rebuy-rate", params=before).json()
    assert everyone["overall"]["client_count"] > mine["overall"]["client_count"] > 0


# ---------- 以 id 取單筆：其他分院回 404，與不存在相同 ----------


@pytest.mark.parametrize("suffix", ["", "/purchases", "/bookings", "/therapy-records"])
def test_other_clinic_client_is_not_found(amy, client, suffix):
    other = _one_client(client, OTHER)
    _assert_hidden(amy.get(f"/api/clients/{other['client_id']}{suffix}"), amy.get(f"/api/clients/999999999{suffix}"))
    assert client.get(f"/api/clients/{other['client_id']}{suffix}").status_code == 200
    own = _one_client(client, OWN)
    assert amy.get(f"/api/clients/{own['client_id']}{suffix}").status_code == 200


@pytest.mark.parametrize("suffix", ["", "/logs"])
def test_other_clinic_booking_is_not_found(amy, client, suffix):
    other = _one_booking(client, OTHER, "completed")
    _assert_hidden(amy.get(f"/api/bookings/{other['booking_id']}{suffix}"), amy.get(f"/api/bookings/999999999{suffix}"))
    assert client.get(f"/api/bookings/{other['booking_id']}{suffix}").status_code == 200
    own = _one_booking(client, OWN, "completed")
    assert amy.get(f"/api/bookings/{own['booking_id']}{suffix}").status_code == 200


# ---------- 寫入：不能操作其他分院 ----------


def test_cannot_create_client_in_other_clinic(amy):
    body = {"client_name": "跨分院測試", "clinic_visit": OTHER, "sex": "unknown", "birth_on": "1990-01-01"}
    r = amy.post("/api/clients", json=body)
    assert r.status_code == 403


def test_cannot_update_or_purchase_for_other_clinic_client(amy, client):
    other = _one_client(client, OTHER)
    body = {k: other[k] for k in ("client_name", "phone", "email", "sex", "birth_on", "first_visit_on")}
    _assert_hidden(amy.put(f"/api/clients/{other['client_id']}", json=body), amy.put("/api/clients/999999999", json=body))
    therapy = client.get("/api/therapies", params={"active": True}).json()[0]
    purchase = {"purchased_list_id": therapy["list_id"]}
    _assert_hidden(
        amy.post(f"/api/clients/{other['client_id']}/purchases", json=purchase),
        amy.post("/api/clients/999999999/purchases", json=purchase),
    )


def test_cannot_refund_other_clinic_purchase(amy, client):
    other = _one_purchase(client, OTHER)
    _assert_hidden(
        amy.post(f"/api/purchases/{other['purchased_id']}/refund", json={}),
        amy.post("/api/purchases/999999999/refund", json={}),
    )


@pytest.mark.parametrize(
    "action, body",
    [
        ("book", {"client_id": 1, "purchased_id": 1}),
        ("change-purchase", {"purchased_id": 1}),
        ("status", {"status": "canceled", "canceled_by": "employee"}),
        ("therapy-record", {"therapy_record": "跨分院"}),
    ],
)
def test_cannot_write_other_clinic_booking(amy, client, action, body):
    other = _one_booking(client, OTHER, "pending")
    _assert_hidden(
        amy.post(f"/api/bookings/{other['booking_id']}/{action}", json=body),
        amy.post(f"/api/bookings/999999999/{action}", json=body),
    )
    assert client.get(f"/api/bookings/{other['booking_id']}").json()["status"] == "pending"


def test_cannot_open_slot_for_other_clinic_therapist(amy):
    assert amy.post("/api/bookings", json=_future_slot(SAM_ID)).status_code == 403
    r = amy.post("/api/bookings/batch", json={"items": [_future_slot(AMY_ID, 40), _future_slot(SAM_ID, 41)]})
    assert r.status_code == 403  # 整批不開


def test_cannot_move_own_slot_to_other_clinic(amy, client):
    own = _one_booking(client, OWN, "pending")
    r = amy.post(f"/api/bookings/{own['booking_id']}/reschedule", json=_future_slot(SAM_ID))
    assert r.status_code == 403
    assert client.get(f"/api/bookings/{own['booking_id']}").json()["clinic_id"] == OWN


# ---------- 操作者的分院與在職狀態以資料庫為準 ----------


def test_clinic_comes_from_database_not_token(anon_client):
    # token 裡的分院、職位過時（例如登入後才轉調）：仍以資料庫的台中、治療師為準
    stale = auth.create_token({"employee_id": AMY_ID, "username": "amy", "position_id": 1, "clinic_id": OTHER})
    rows = _bearer(stale).get("/api/clients", params={"limit": 100}).json()
    assert rows and all(r["clinic_visit"] == OWN for r in rows)


def test_resigned_operator_cannot_read(anon_client):
    token = auth.create_token({"employee_id": 11, "username": "leo", "position_id": 2, "clinic_id": OWN})
    assert _bearer(token).get("/api/clients").status_code == 401
