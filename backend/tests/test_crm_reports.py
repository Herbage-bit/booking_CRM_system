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


def test_client_list_sorted_by_record_number(client):
    rows = client.get("/api/clients", params={"clinic_id": 1, "limit": 100}).json()
    ids = [c["client_id"] for c in rows]
    assert ids == sorted(ids)


def test_client_search_by_record_number(client):
    """病歷號（client_id）完全相符的排第一；電話、姓名的部分比對照常"""
    target = client.get("/api/clients", params={"limit": 100}).json()[-1]
    rows = client.get("/api/clients", params={"q": str(target["client_id"])}).json()
    assert rows[0]["client_id"] == target["client_id"]


def test_client_search_long_number_is_phone_not_id(client):
    """超出 INT 的數字（完整手機號碼）只比對電話，不能讓 SQL Server 轉型失敗"""
    target = next(c for c in client.get("/api/clients", params={"limit": 100}).json() if c["phone"])
    r = client.get("/api/clients", params={"q": target["phone"]})
    assert r.status_code == 200
    assert target["client_id"] in {c["client_id"] for c in r.json()}


def test_create_client_requires_operator(anon_client):
    assert anon_client.post("/api/clients", json=NEW_CLIENT).status_code == 401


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


def test_refund_blocked_when_any_session_completed(client):
    """退費一律全額退，所以上過一堂（且沒有 booked）的購買就不能退費，不論還有沒有剩餘堂數"""
    for p in client.get("/api/purchases", params={"limit": 500}).json():
        if p["refund_at"] or p["used_count"] == 0:
            continue
        bookings = client.get(f"/api/clients/{p['client_id']}/bookings").json()["bookings"]
        if any(b["purchased_id"] == p["purchased_id"] and b["status"] == "booked" for b in bookings):
            continue  # 有 booked 會先被 50804 擋下
        r = client.post(f"/api/purchases/{p['purchased_id']}/refund", json={}, headers=OPERATOR)
        assert r.status_code == 409
        assert r.json() == {"code": 50805, "message": "已有完課紀錄，無法退費"}
        return
    raise AssertionError("seed 應該有已完課、沒有已預約的購買紀錄")


# ---------- 療程管理 ----------


def test_purchases_filter_by_clinic_and_status(client):
    rows = client.get("/api/purchases", params={"clinic_id": 1, "status": "active"}).json()
    assert rows
    assert all(r["clinic_visit"] == 1 and r["refund_at"] is None and r["remaining_count"] > 0 for r in rows)
    assert all(r["purchased_operator_name"] for r in rows)


def test_purchases_sorted_by_date_field(client):
    rows = client.get("/api/purchases", params={"limit": 500}).json()
    assert [r["purchased_at"] for r in rows] == sorted((r["purchased_at"] for r in rows), reverse=True)
    refunds = client.get("/api/purchases", params={"date_field": "refund_at"}).json()
    assert all(r["refund_at"] and r["refund_operator_name"] for r in refunds)
    assert [r["refund_at"] for r in refunds] == sorted((r["refund_at"] for r in refunds), reverse=True)


def test_purchases_date_range(client):
    start = datetime(2026, 9, 1)
    rows = client.get(
        "/api/purchases", params={"from": start.isoformat(), "to": (start + timedelta(days=30)).isoformat()}
    ).json()
    assert all("2026-09-01" <= r["purchased_at"] < "2026-10-01" for r in rows)


def test_purchases_search_by_phone(client):
    target = next(c for c in client.get("/api/clients", params={"limit": 100}).json() if c["phone"])
    rows = client.get("/api/purchases", params={"q": target["phone"]}).json()
    assert all(r["phone"] == target["phone"] for r in rows)


def test_purchases_search_by_record_number(client):
    some = client.get("/api/purchases", params={"limit": 1}).json()[0]
    rows = client.get("/api/purchases", params={"q": str(some["client_id"]), "limit": 500}).json()
    assert some["purchased_id"] in {r["purchased_id"] for r in rows}


def test_purchases_reject_unknown_filters(client):
    assert client.get("/api/purchases", params={"status": "all; DROP TABLE x"}).status_code == 422
    assert client.get("/api/purchases", params={"date_field": "client_id"}).status_code == 422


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


def test_revenue_totals_match_groups(client):
    totals = None
    for group_by in ("clinic", "therapy", "month"):
        data = client.get("/api/reports/revenue", params={**_year(), "group_by": group_by}).json()
        assert data["rows"]
        for r in data["rows"]:
            assert r["net"] == r["sales"] + r["refunds"]
            assert r["sales"] >= 0 >= r["refunds"]
        # 不管怎麼分組，總額都一樣
        current = (data["total"]["net"], data["total"]["purchase_count"], data["total"]["refund_count"])
        assert totals in (None, current)
        totals = current


def test_revenue_month_sorted_and_clinic_filter(client):
    months = [r["group_key"] for r in client.get("/api/reports/revenue", params={**_year(), "group_by": "month"}).json()["rows"]]
    assert months == sorted(months)
    data = client.get("/api/reports/revenue", params={**_year(), "group_by": "clinic", "clinic_id": 1}).json()
    assert [r["group_key"] for r in data["rows"]] == [1]


def test_revenue_rejects_unknown_group_and_long_range(client):
    assert client.get("/api/reports/revenue", params={**_year(), "group_by": "employee"}).status_code == 422
    start = datetime(2026, 1, 1)
    r = client.get("/api/reports/revenue", params={"from": start.isoformat(), "to": (start + timedelta(days=400)).isoformat()})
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


# ---------- 治療紀錄 ----------


def test_client_therapy_records_are_completed_newest_first(client):
    for c in client.get("/api/clients", params={"limit": 100}).json():
        rows = client.get(f"/api/clients/{c['client_id']}/therapy-records").json()
        if rows:
            break
    else:
        raise AssertionError("沒有任何客戶有完課的預約")
    assert all(r["status"] == "completed" and r["client_id"] == c["client_id"] for r in rows)
    assert all("therapy_record" in r for r in rows)
    starts = [r["started_at"] for r in rows]
    assert starts == sorted(starts, reverse=True)


def test_client_therapy_records_missing_client(client):
    assert client.get("/api/clients/999999999/therapy-records").status_code == 404


def test_therapy_record_overview_matches_client_records(client):
    """總覽的堂數與最新紀錄，要和單一客戶的治療紀錄一致"""
    rows = client.get("/api/clients/therapy-records", params={"clinic_id": 1}).json()
    assert rows and all(r["clinic_visit"] == 1 for r in rows)
    # 乾淨的 seed（CI）沒有任何治療紀錄：優先挑有紀錄的客戶，沒有就挑有完課的，兩種情況都要對得上
    row = next((r for r in rows if r["latest_booking_id"] is not None), None) or next(
        r for r in rows if r["completed_count"]
    )
    records = client.get(f"/api/clients/{row['client_id']}/therapy-records").json()
    assert row["completed_count"] == len(records)
    assert row["missing_count"] == sum(1 for b in records if not b["therapy_record"])
    latest = next((b for b in records if b["therapy_record"]), None)
    assert row["latest_booking_id"] == (latest["booking_id"] if latest else None)
    assert row["latest_therapy_record"] == (latest["therapy_record"] if latest else None)


def test_therapy_record_overview_order(client):
    """最近完課的排前面，沒有完課的排在最後"""
    rows = client.get("/api/clients/therapy-records", params={"clinic_id": 1}).json()
    done = [r["last_completed_at"] for r in rows if r["completed_count"]]
    assert done == sorted(done, reverse=True)
    counts = [r["completed_count"] for r in rows]
    assert counts == [c for c in counts if c] + [c for c in counts if not c]


def test_therapy_record_overview_search_by_record_number(client):
    some = client.get("/api/clients", params={"clinic_id": 1, "limit": 1}).json()[0]
    rows = client.get(
        "/api/clients/therapy-records", params={"clinic_id": 1, "q": str(some["client_id"])}
    ).json()
    assert rows[0]["client_id"] == some["client_id"]
