USE booking_sys;
GO

-- 員工列表，一位員工一列，含職位與所屬分院名稱，含已離職的員工。
-- 不含 password_hash；登入驗證另以 stored procedure 處理。
-- 後端以 Python 組 WHERE，例如：
--   開時段的治療師下拉選單： WHERE resigned_on IS NULL AND clinic_id = ?
--   日曆篩選、管理員後台：   不篩或依分院篩
CREATE OR ALTER VIEW dbo.vw_employee_details
AS
SELECT
	e.employee_id,
	e.employee_name,
	e.username,
	e.email,
	e.phone,
	e.sex,
	e.birth_on,
	e.on_board_date,
	e.resigned_on,
	e.position_id,
	p.position_name,
	e.clinic_id,
	c.clinic_name
FROM dbo.employee AS e
JOIN dbo.clinic AS c ON c.clinic_id = e.clinic_id
JOIN dbo.position AS p ON p.position_id = e.position_id;
GO
