"""客戶 CRM 與報表 API。和 test_api.py 一樣：只做讀取，以及會被 SP 或驗證擋下、不會寫入資料的請求。"""

from datetime import datetime, timedelta

from .conftest import OPERATOR

NEW_CLIENT = {"client_name": "測試客戶", "clinic_visit": 1, "sex": "male", "birth_on": "1990-01-01"}


def _client_body(c: dict, **changes) -> dict:
    body = {k: c[k] for k in ("client_name", "phone", "email", "sex", "birth_on", "first_visit_on")}
    return {**body, **changes}


# ---------- 客戶 ----------


def test_client_has_email_and_no_line_id(client):
    c = client.get("/api/clients/1").json()
    assert "email" in c and "line_id" not in c


def test_client_search_matches_email(client):
    with_email = next((c for c in client.get("/api/clients", params={"limit": 100}).json() if c["email"]), None)
    if with_email is None:
        return  # 本機資料庫是以 migration 加上 email 的，客戶都還沒有 email
    rows = client.get("/api/clients", params={"q": with_email["email"]}).json()
    assert with_email["client_id"] in {r["client_id"] for r in rows}


def test_create_client_requires_operator(client):
    assert client.post("/api/clients", json=NEW_CLIENT).status_code == 401


def test_create_client_rejects_bad_email(client):
    r = client.post("/api/clients", json={**NEW_CLIENT, "email": "abc"}, headers=OPERATOR)
    assert r.status_code == 409
    assert r.json() == {"code": 50509, "message": "email 格式不正確"}


def test_create_client_rejects_too_long_email(client):
    r = client.post("/api/clients", json={**NEW_CLIENT, "email": "a" * 250 + "@x.com"}, headers=OPERATOR)
    assert r.status_code == 422


def test_create_client_rejects_closed_clinic(client):
    closed = next(c for c in client.get("/api/clinics").json() if c["closed_on"])
    r = client.post("/api/clients", json={**NEW_CLIENT, "clinic_visit": closed["clinic_id"]}, headers=OPERATOR)
    assert r.status_code == 409
    assert r.json()["code"] == 50507


def test_update_client_rejects_duplicate_phone_in_same_clinic(client):
    rows = [c for c in client.get("/api/clients", params={"clinic_id": 1, "limit": 100}).json() if c["phone"]]
    me, other = rows[0], rows[1]
    r = client.put(f"/api/clients/{me['client_id']}", json=_client_body(me, phone=other["phone"]), headers=OPERATOR)
    assert r.status_code == 409
    assert r.json()["code"] == 50609


def test_update_missing_client_is_not_found(client):
    me = client.get("/api/clients/1").json()
    r = client.put("/api/clients/999999999", json=_client_body(me), headers=OPERATOR)
    assert r.status_code == 404
    assert r.json()["code"] == 50607


def test_purchase_rejects_retired_therapy(client):
    retired = next(t for t in client.get("/api/therapies").json() if t["retired_on"])
    r = client.post("/api/clients/1/purchases", json={"purchased_list_id": retired["list_id"]}, headers=OPERATOR)
    assert r.status_code == 409
    assert r.json()["code"] == 50704


def test_purchase_for_missing_client_is_not_found(client):
    active = client.get("/api/therapies", params={"active": True}).json()[0]
    r = client.post("/api/clients/999999999/purchases", json={"purchased_list_id": active["list_id"]}, headers=OPERATOR)
    assert r.status_code == 404
    assert r.json()["code"] == 50703


def test_refund_missing_purchase_is_not_found(client):
    r = client.post("/api/purchases/999999999/refund", json={}, headers=OPERATOR)
    assert r.status_code == 404
    assert r.json()["code"] == 50802


def test_refund_blocked_while_booked(client):
    start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    booked = client.get(
        "/api/bookings",
        params={"from": start.isoformat(), "to": (start + timedelta(days=21)).isoformat(), "status": ["booked"]},
    ).json()
    r = client.post(f"/api/purchases/{booked[0]['purchased_id']}/refund", json={}, headers=OPERATOR)
    assert r.status_code == 409
    assert r.json()["code"] == 50804


def test_client_bookings_belong_to_client(client):
    data = client.get("/api/clients/1/bookings").json()
    assert data["bookings"] and all(b["client_id"] == 1 for b in data["bookings"])
    assert data["bookings"] == sorted(data["bookings"], key=lambda b: (b["started_at"], b["booking_id"]), reverse=True)
    assert isinstance(data["client_cancels"], list)


def test_client_bookings_missing_client(client):
    assert client.get("/api/clients/999999999/bookings").status_code == 404


# ---------- 報表 ----------


def _year() -> dict:
    end = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
    return {"from": (end - timedelta(days=365)).isoformat(), "to": end.isoformat()}


def test_performance_totals_match_groups(client):
    totals = None
    for group_by in ("employee", "clinic", "therapy", "day"):
        data = client.get("/api/reports/performance", params={**_year(), "group_by": group_by}).json()
        assert data["rows"]
        assert data["total"]["session_count"] == sum(r["session_count"] for r in data["rows"])
        # 不管怎麼分組，總堂數與總抽成都一樣
        current = (data["total"]["session_count"], round(data["total"]["commission"], 2))
        assert totals in (None, current)
        totals = current


def test_performance_filters_by_clinic(client):
    data = client.get("/api/reports/performance", params={**_year(), "group_by": "clinic", "clinic_id": 1}).json()
    assert [r["group_key"] for r in data["rows"]] == [1]


def test_performance_rejects_unknown_group(client):
    r = client.get("/api/reports/performance", params={**_year(), "group_by": "client_id; DROP TABLE x"})
    assert r.status_code == 422


def test_performance_range_limit(client):
    start = datetime(2026, 1, 1)
    r = client.get("/api/reports/performance", params={"from": start.isoformat(), "to": (start + timedelta(days=400)).isoformat()})
    assert r.status_code == 422


def test_rebuy_rate(client):
    data = client.get("/api/reports/rebuy-rate", params={"before": datetime.now().isoformat()}).json()
    overall = data["overall"]
    assert overall["client_count"] >= overall["client_rebuy_count"] >= 0
    assert overall["rebuy_rate"] is None or 0 <= overall["rebuy_rate"] <= 100
    assert data["by_employee"] and all(e["client_count"] >= e["client_rebuy_count"] for e in data["by_employee"])


def test_rebuy_rate_for_one_employee_has_no_list(client):
    data = client.get("/api/reports/rebuy-rate", params={"before": datetime.now().isoformat(), "employee_id": 2}).json()
    assert "by_employee" not in data
