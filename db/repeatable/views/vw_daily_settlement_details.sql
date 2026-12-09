USE booking_sys;
GO

-- 每日結帳紀錄，一間分院一天一列，含分院名稱與結帳員工姓名。
-- actual_amount（實收）= 系統金額 − 短少金額。
-- 欄位逐一列出、不用 SELECT *。後端以 Python 組 WHERE，例如：
--   WHERE clinic_id = ? AND settled_on >= ? AND settled_on < ? ORDER BY settled_on DESC
CREATE OR ALTER VIEW dbo.vw_daily_settlement_details
AS
SELECT
	ds.settlement_id,
	ds.clinic_id,
	cl.clinic_name,
	ds.settled_on,
	ds.expected_amount,
	ds.short_amount,
	ds.expected_amount - ds.short_amount AS actual_amount,
	ds.settled_at,
	ds.settled_operator,
	e.employee_name AS settled_operator_name
FROM dbo.daily_settlement AS ds
JOIN dbo.clinic AS cl ON cl.clinic_id = ds.clinic_id
JOIN dbo.employee AS e ON e.employee_id = ds.settled_operator;
GO
