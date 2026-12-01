USE booking_sys;
GO

-- 客戶購買紀錄與剩餘堂數，一筆購買紀錄一列（還沒約過的療程也會出現）。
-- 依賴 dbo.fn_get_used_session_count，部署時要先建 function 再建這個 view。
-- 後端以 Python 組 WHERE，例如：
--   CRM 頁面：     WHERE client_id = ?
--   預約可選療程： WHERE client_id = ? AND refund_at IS NULL AND remaining_count > 0
CREATE OR ALTER VIEW dbo.vw_client_purchased
AS
SELECT
	cp.purchased_id,
	cp.client_id,
	c.client_name,
	cp.purchased_list_id,
	tl.list_name,
	tl.session_count,
	u.used_count,
	tl.session_count - u.used_count AS remaining_count,
	cp.purchased_at,
	cp.refund_at,
	cp.refund_reason
FROM dbo.client_purchased AS cp
JOIN dbo.client AS c ON c.client_id = cp.client_id
JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id
CROSS APPLY dbo.fn_get_used_session_count(cp.purchased_id) AS u;
GO
