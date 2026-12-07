"""API 測試：只做讀取，以及會被 SP 或驗證擋下、不會寫入資料的請求。"""

from datetime import datetime, timedelta

from .conftest import OPERATOR

PAST = {"employee_id": 2, "started_at": "2020-01-06T09:00:00", "ended_at": "2020-01-06T10:00:00"}


def _range(days: int = 7) -> dict:
    start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    return {"from": start.isoformat(), "to": (start + timedelta(days=days)).isoformat()}


def test_health(client):
    assert client.get("/api/health").json()["status"] == "ok"


def test_masters(client):
    clinics = client.get("/api/clinics", params={"active": True}).json()
    assert clinics and all(c["closed_on"] is None for c in clinics)

    employees = client.get("/api/employees").json()
    assert employees and all("password_hash" not in e for e in employees)

    therapies = client.get("/api/therapies", params={"active": True}).json()
    assert therapies and all(t["retired_on"] is None for t in therapies)


def test_list_bookings_filters(client):
    rows = client.get("/api/bookings", params={**_range(), "clinic_id": 1, "status": ["pending", "booked"]}).json()
    assert all(r["clinic_id"] == 1 and r["status"] in ("pending", "booked") for r in rows)
    assert rows == sorted(rows, key=lambda r: (r["started_at"], r["booking_id"]))


def test_list_bookings_range_limits(client):
    r = client.get("/api/bookings", params=_range(days=90))
    assert r.status_code == 422
    assert r.json()["message"] == "查詢區間最多 62 天"


def test_booking_logs_in_order(client):
    booking = client.get("/api/bookings", params=_range(days=14)).json()[0]
    logs = client.get(f"/api/bookings/{booking['booking_id']}/logs").json()
    assert logs[0]["action"] == "create"
    assert logs[-1]["to_status"] == booking["status"]


def test_client_search_escapes_wildcards(client):
    assert client.get("/api/clients", params={"q": "%"}).json() == []


def test_usable_purchases(client):
    for c in client.get("/api/clients", params={"limit": 100}).json():
        for p in client.get(f"/api/clients/{c['client_id']}/purchases", params={"usable": True}).json():
            assert p["refund_at"] is None and p["remaining_count"] > 0


def test_write_requires_operator(anon_client):
    r = anon_client.post("/api/bookings", json=PAST)
    assert r.status_code == 401


def test_read_requires_login(anon_client):
    for path in ("/api/clinics", "/api/employees", "/api/bookings", "/api/clients", "/api/purchases", "/api/reports/revenue"):
        assert anon_client.get(path).status_code == 401, path
    assert anon_client.get("/api/health").status_code == 200


def test_sp_error_is_returned_as_business_error(client):
    r = client.post("/api/bookings", json=PAST, headers=OPERATOR)
    assert r.status_code == 409
    assert r.json() == {"code": 50007, "message": "不可開設過去的時段"}


def test_rejects_timezone_aware_time(client):
    body = {**PAST, "started_at": "2030-01-07T09:00:00+08:00"}
    r = client.post("/api/bookings", json=body, headers=OPERATOR)
    assert r.status_code == 422
    assert "請傳本地時間" in r.json()["message"]


def test_rejects_end_before_start(client):
    body = {**PAST, "ended_at": "2020-01-06T08:00:00"}
    r = client.post("/api/bookings", json=body, headers=OPERATOR)
    assert r.status_code == 422
    assert r.json()["message"] == "結束時間必須晚於開始時間"


def test_missing_booking_is_not_found(client):
    r = client.post("/api/bookings/999999999/book", json={"client_id": 1, "purchased_id": 1}, headers=OPERATOR)
    assert r.status_code == 404
    assert r.json()["code"] == 50101


# ---------- 客戶依分院隔離（V011）----------


def _future_pending(client, clinic_id: int) -> dict:
    rows = client.get("/api/bookings", params={**_range(days=14), "clinic_id": clinic_id, "status": ["pending"]}).json()
    return next(b for b in rows if b["started_at"] > (datetime.now() + timedelta(hours=1)).isoformat())


def _client_with_usable_purchase(client, clinic_id: int) -> tuple[int, int]:
    for c in client.get("/api/clients", params={"clinic_id": clinic_id, "limit": 100}).json():
        usable = client.get(f"/api/clients/{c['client_id']}/purchases", params={"usable": True}).json()
        if usable:
            return c["client_id"], usable[0]["purchased_id"]
    raise AssertionError(f"分院 {clinic_id} 沒有可用購買紀錄的客戶")


def test_client_search_scoped_to_clinic(client):
    rows = client.get("/api/clients", params={"clinic_id": 2, "limit": 100}).json()
    assert rows and all(r["clinic_visit"] == 2 for r in rows)


def test_same_phone_allowed_in_different_clinics(client):
    # seed 的客戶 31 是客戶 1 到另一間分院重新建檔，電話相同
    first = client.get("/api/clients/1").json()
    same = client.get("/api/clients", params={"q": first["phone"]}).json()
    assert len({r["clinic_visit"] for r in same}) == len(same) >= 2


def test_cannot_book_client_of_other_clinic(client):
    slot = _future_pending(client, clinic_id=1)
    client_id, purchased_id = _client_with_usable_purchase(client, clinic_id=2)
    r = client.post(
        f"/api/bookings/{slot['booking_id']}/book",
        json={"client_id": client_id, "purchased_id": purchased_id},
        headers=OPERATOR,
    )
    assert r.status_code == 409
    assert r.json()["code"] == 50111


def test_cannot_move_booked_slot_to_other_clinic(client):
    booked = client.get("/api/bookings", params={**_range(days=14), "clinic_id": 1, "status": ["booked"]}).json()
    slot = next(b for b in booked if b["started_at"] > (datetime.now() + timedelta(hours=1)).isoformat())
    other = next(
        e for e in client.get("/api/employees").json()
        if e["position_id"] == 2 and e["clinic_id"] != 1 and e["resigned_on"] is None
    )
    # 改到很久以後的深夜，避開新治療師的既有時段（50210 會比 50212 先檢查）
    start = (datetime.now() + timedelta(days=60)).replace(hour=23, minute=0, second=0, microsecond=0)
    r = client.post(
        f"/api/bookings/{slot['booking_id']}/reschedule",
        json={"employee_id": other["employee_id"], "started_at": start.isoformat(),
              "ended_at": (start + timedelta(hours=1)).isoformat()},
        headers=OPERATOR,
    )
    assert r.status_code == 409
    assert r.json()["code"] == 50212


# ---------- 治療紀錄 ----------


def _booking_with_status(client, status: str) -> dict:
    start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    params = {"from": (start - timedelta(days=30)).isoformat(), "to": (start + timedelta(days=30)).isoformat()}
    return client.get("/api/bookings", params={**params, "status": [status]}).json()[0]


def test_therapy_record_only_in_detail(client):
    done = _booking_with_status(client, "completed")
    assert "therapy_record" not in done  # 日曆列表不帶
    assert "therapy_record" in client.get(f"/api/bookings/{done['booking_id']}").json()


def test_therapy_record_requires_operator(client, anon_client):
    done = _booking_with_status(client, "completed")
    r = anon_client.post(f"/api/bookings/{done['booking_id']}/therapy-record", json={"therapy_record": "x"})
    assert r.status_code == 401


def test_therapy_record_rejects_blank(client):
    done = _booking_with_status(client, "completed")
    r = client.post(f"/api/bookings/{done['booking_id']}/therapy-record", json={"therapy_record": "   "}, headers=OPERATOR)
    assert r.status_code == 409
    assert r.json()["code"] == 50902


def test_therapy_record_requires_completed(client):
    booked = _booking_with_status(client, "booked")
    r = client.post(f"/api/bookings/{booked['booking_id']}/therapy-record", json={"therapy_record": "x"}, headers=OPERATOR)
    assert r.status_code == 409
    assert r.json()["code"] == 50904


def test_therapy_record_missing_booking(client):
    r = client.post("/api/bookings/999999999/therapy-record", json={"therapy_record": "x"}, headers=OPERATOR)
    assert r.status_code == 404
    assert r.json()["code"] == 50903


def test_therapy_record_too_long(client):
    done = _booking_with_status(client, "completed")
    r = client.post(f"/api/bookings/{done['booking_id']}/therapy-record", json={"therapy_record": "字" * 2001}, headers=OPERATOR)
    assert r.status_code == 422
