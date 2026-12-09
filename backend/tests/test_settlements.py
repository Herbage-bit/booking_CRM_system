"""每日結帳 API。和其他測試一樣只做讀取，以及會被驗證、分院檢查或 SP 擋下、不會寫入資料的請求
（結帳一天只能一次，真的寫入會讓下次執行結果不同；重複結帳由 SP 的 51305 擋，在資料庫手動驗證過）。"""

from datetime import date, timedelta

from .test_clinic_isolation import OTHER, OWN, amy  # noqa: F401（fixture）


def test_day_totals_match_items(client):
    """明細的加總要等於 vw_revenue_detail 算出的合計（購買正數、退費負數）。"""
    # seed 的購買集中在最近，往回找一天有資料的
    for days in range(0, 120):
        on = date.today() - timedelta(days=days)
        data = client.get("/api/settlements/day", params={"on": on.isoformat(), "clinic_id": 1}).json()
        if data["items"]:
            break
    else:
        raise AssertionError("最近 120 天找不到任何購買或退費")

    total = data["total"]
    assert total["net"] == total["sales"] + total["refunds"]
    assert sum(i["amount"] for i in data["items"]) == total["net"]
    assert sum(i["amount"] for i in data["items"] if i["revenue_type"] == "purchase") == total["sales"]
    assert all(i["amount"] < 0 for i in data["items"] if i["revenue_type"] == "refund")
    assert data["settlement"] is None or data["settlement"]["clinic_id"] == 1


def test_day_empty(client):
    data = client.get("/api/settlements/day", params={"on": "2000-01-01", "clinic_id": 1}).json()
    assert data["items"] == []
    assert data["total"] == {"sales": 0, "refunds": 0, "net": 0}
    assert data["settlement"] is None


def test_admin_must_pick_clinic_for_day(client):
    assert client.get("/api/settlements/day", params={"on": date.today().isoformat()}).status_code == 422


def test_list_settlements(client):
    r = client.get("/api/settlements", params={"clinic_id": 1})
    assert r.status_code == 200
    days = [s["settled_on"] for s in r.json()]
    assert days == sorted(days, reverse=True)


def test_settle_rejects_future_date(client):
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    r = client.post("/api/settlements", json={"clinic_id": 1, "settled_on": tomorrow, "short_amount": 0})
    assert r.status_code == 409
    assert r.json()["code"] == 51303


def test_settle_rejects_negative_short(client):
    body = {"clinic_id": 1, "settled_on": date.today().isoformat(), "short_amount": -100}
    assert client.post("/api/settlements", json=body).status_code == 422


def test_other_clinic_is_forbidden(amy):  # noqa: F811
    today = date.today().isoformat()
    assert amy.get("/api/settlements/day", params={"on": today, "clinic_id": OTHER}).status_code == 403
    assert amy.get("/api/settlements", params={"clinic_id": OTHER}).status_code == 403
    r = amy.post("/api/settlements", json={"clinic_id": OTHER, "settled_on": today, "short_amount": 0})
    assert r.status_code == 403
    # 沒傳分院 = 自己的分院
    assert amy.get("/api/settlements/day", params={"on": today}).json()["clinic_id"] == OWN
