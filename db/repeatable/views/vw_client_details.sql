USE booking_sys;
GO

-- 客戶列表與搜尋，一位客戶一列，含所屬分院名稱。
-- 不輸出 line_id 原始值（個資，CRM 畫面用不到），只輸出是否已綁定 LINE；
-- 推播與 LIFF 綁定需要 line_id 時，另外寫 SP 或 view 給後端使用。
-- 後端以 Python 組 WHERE，例如：
--   搜尋：     WHERE client_name LIKE ? OR phone LIKE ?
--   分院客戶： WHERE clinic_visit = ?
CREATE OR ALTER VIEW dbo.vw_client_details
AS
SELECT
	c.client_id,
	c.client_name,
	c.phone,
	c.email,
	c.sex,
	c.birth_on,
	c.first_visit_on,
	c.clinic_visit,
	cc.clinic_name,
	c.position_id,
	p.position_name,
	CAST(CASE WHEN c.line_id IS NULL THEN 0 ELSE 1 END AS BIT) AS is_line_bound
FROM dbo.client AS c
JOIN dbo.position AS p ON p.position_id = c.position_id
JOIN dbo.clinic AS cc ON cc.clinic_id = c.clinic_visit;
GO
