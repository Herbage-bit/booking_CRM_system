"""員工管理：職位清單、員工詳細資料、新增、修改（離職）、重設密碼。

新增員工的測試會在資料庫留下一位員工（帳號 pytest_ 開頭、測完登記今天離職，不出現在在職名單）。
"""

import uuid
from datetime import date, timedelta

from .conftest import OPERATOR

AMY = {"X-Dev-Employee-Id": "5"}  # 台中的治療師，不是管理員


def _new_employee(**overrides):
    suffix = uuid.uuid4().hex[:10]
    body = {
        "employee_name": "測試員工",
        "position_id": 2,
        "clinic_id": 3,
        "username": f"pytest_{suffix}",
        "password": "first-pass-123",
        "email": f"pytest-{suffix}@example.com",
        "phone": None,
        "sex": "unknown",
        "birth_on": "1995-05-05",
        "on_board_date": date.today().isoformat(),
    }
    return {**body, **overrides}


def _update_body(employee: dict, **overrides):
    keys = ("employee_name", "position_id", "clinic_id", "email", "phone", "sex", "birth_on", "on_board_date",
            "resigned_on")
    return {**{k: employee[k] for k in keys}, **overrides}


def _login(anon_client, username, password):
    return anon_client.post("/api/auth/login", json={"username": username, "password": password})


def test_positions_are_employee_positions_only(client):
    positions = client.get("/api/positions").json()
    assert [p["position_id"] for p in positions] == [1, 2]


def test_employee_detail_list_for_admin(client):
    rows = client.get("/api/employees", params={"detail": True}).json()
    assert rows and {"username", "email", "phone", "sex", "birth_on"} <= rows[0].keys()
    assert all("password_hash" not in r for r in rows)
    # 管理員看得到所有分院
    assert len({r["clinic_id"] for r in rows}) > 1


def test_plain_list_has_no_contact_fields(client):
    rows = client.get("/api/employees").json()
    assert rows and "email" not in rows[0] and "username" not in rows[0]


def test_non_admin_cannot_read_employee_details(client):
    assert client.get("/api/employees", params={"detail": True}, headers=AMY).status_code == 403
    assert client.get("/api/employees/2", headers=AMY).status_code == 403
    # 一般的列表（下拉選單）照常可以讀
    assert client.get("/api/employees", headers=AMY).status_code == 200


def test_non_admin_cannot_write_employees(client):
    assert client.post("/api/employees", json=_new_employee(), headers=AMY).status_code == 403
    me = client.get("/api/employees/5").json()
    assert client.put("/api/employees/5", json=_update_body(me), headers=AMY).status_code == 403
    r = client.post("/api/employees/5/password", json={"password": "another-pass-1"}, headers=AMY)
    assert r.status_code == 403


def test_get_missing_employee(client):
    assert client.get("/api/employees/999999").status_code == 404


def test_create_rejects_short_password(client):
    r = client.post("/api/employees", json=_new_employee(password="short"), headers=OPERATOR)
    assert r.status_code == 422 and "至少 8" in r.json()["message"]


def test_create_rejects_password_over_bcrypt_limit(client):
    # 25 個中文字 = 75 bytes，超過 bcrypt 的 72 bytes
    r = client.post("/api/employees", json=_new_employee(password="密" * 25), headers=OPERATOR)
    assert r.status_code == 422 and "太長" in r.json()["message"]


def test_create_rejects_duplicate_username(client):
    r = client.post("/api/employees", json=_new_employee(username="sam"), headers=OPERATOR)
    assert r.status_code == 409 and r.json()["code"] == 51014


def test_create_rejects_client_position(client):
    r = client.post("/api/employees", json=_new_employee(position_id=3), headers=OPERATOR)
    assert r.status_code == 409 and r.json()["code"] == 51005


def test_update_requires_resigned_on_field(client):
    me = client.get("/api/employees/2").json()
    body = _update_body(me)
    del body["resigned_on"]  # 漏傳不能當成「撤銷離職」
    assert client.put("/api/employees/2", json=body, headers=OPERATOR).status_code == 422


def test_update_missing_employee(client):
    me = client.get("/api/employees/2").json()
    r = client.put("/api/employees/999999", json=_update_body(me), headers=OPERATOR)
    assert r.status_code == 404 and r.json()["code"] == 51112


def test_resign_blocked_by_booked_slots(client):
    today = date.today()
    booked = client.get(
        "/api/bookings",
        params={"from": f"{today}T00:00:00", "to": f"{today + timedelta(days=60)}T00:00:00", "status": "booked"},
    ).json()
    assert booked, "seed 應該有未來已預約的時段"
    slot = booked[0]
    employee = client.get(f"/api/employees/{slot['employee_id']}").json()
    r = client.put(
        f"/api/employees/{employee['employee_id']}",
        json=_update_body(employee, resigned_on=slot["started_at"][:10]),
        headers=OPERATOR,
    )
    assert r.status_code == 409 and r.json()["code"] == 51115
    assert client.get(f"/api/employees/{employee['employee_id']}").json()["resigned_on"] is None


def test_reset_password_for_missing_employee(client):
    r = client.post("/api/employees/999999/password", json={"password": "another-pass-1"}, headers=OPERATOR)
    assert r.status_code == 404 and r.json()["code"] == 51203


def test_create_login_reset_and_resign(client, anon_client):
    body = _new_employee()
    r = client.post("/api/employees", json=body, headers=OPERATOR)
    assert r.status_code == 201, r.text
    created = r.json()
    assert created["username"] == body["username"] and created["clinic_name"] and "password_hash" not in created
    employee_id = created["employee_id"]

    # 後端雜湊後存進資料庫，可以用設定的密碼登入
    assert _login(anon_client, body["username"], body["password"]).status_code == 200

    # 管理員重設密碼：舊密碼失效、新密碼可用
    r = client.post(f"/api/employees/{employee_id}/password", json={"password": "second-pass-456"}, headers=OPERATOR)
    assert r.status_code == 204
    assert _login(anon_client, body["username"], body["password"]).status_code == 401
    assert _login(anon_client, body["username"], "second-pass-456").status_code == 200

    # 修改資料並登記今天離職：當天起不能登入
    r = client.put(
        f"/api/employees/{employee_id}",
        json=_update_body(created, phone="0900000000", resigned_on=date.today().isoformat()),
        headers=OPERATOR,
    )
    assert r.status_code == 200, r.text
    assert r.json()["phone"] == "0900000000" and r.json()["resigned_on"] == date.today().isoformat()
    assert _login(anon_client, body["username"], "second-pass-456").status_code == 401
