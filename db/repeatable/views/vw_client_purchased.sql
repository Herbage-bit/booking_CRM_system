USE booking_sys;
GO

-- 客戶購買紀錄與剩餘堂數，一筆購買紀錄一列（還沒約過的療程也會出現）。
-- 依賴 dbo.fn_get_used_session_count，部署時要先建 function 再建這個 view。
-- 後端以 Python 組 WHERE，例如：
--   CRM 頁面：     WHERE client_id = ?
--   預約可選療程： WHERE client_id = ? AND refund_at IS NULL AND remaining_count > 0
--   療程管理：     WHERE clinic_visit = ? AND purchased_at >= ? AND purchased_at < ?
--                  （退費紀錄改用 refund_at 篩選）
-- 分院（clinic_visit）是客戶的所屬分院：客戶依分院隔離，只能在這間分院購課、上課。
CREATE OR ALTER VIEW dbo.vw_client_purchased
AS
SELECT
	cp.purchased_id,
	cp.client_id,
	c.client_name,
	c.phone,
	c.clinic_visit,
	cl.clinic_name,
	cp.purchased_list_id,
	tl.list_name,
	tl.price,
	tl.session_count,
	u.used_count,
	tl.session_count - u.used_count AS remaining_count,
	cp.purchased_at,
	cp.purchased_operator,
	po.employee_name AS purchased_operator_name,
	cp.refund_at,
	cp.refund_reason,
	cp.refund_operator,
	ro.employee_name AS refund_operator_name
FROM dbo.client_purchased AS cp
JOIN dbo.client AS c ON c.client_id = cp.client_id
JOIN dbo.clinic AS cl ON cl.clinic_id = c.clinic_visit
JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id
JOIN dbo.employee AS po ON po.employee_id = cp.purchased_operator          -- 購買操作者必填
LEFT JOIN dbo.employee AS ro ON ro.employee_id = cp.refund_operator        -- 未退費時為 NULL
CROSS APPLY dbo.fn_get_used_session_count(cp.purchased_id) AS u;
GO
