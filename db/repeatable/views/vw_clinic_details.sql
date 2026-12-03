USE booking_sys;
GO

-- 分院清單，一家分院一列，含已停業的分院（歷史資料與報表仍要顯示）。
-- 欄位逐一列出、不用 SELECT *：table 新增欄位時，要不要公開由這裡決定。
-- 後端以 Python 組 WHERE，例如：
--   客戶建檔、轉院的下拉選單： WHERE closed_on IS NULL
CREATE OR ALTER VIEW dbo.vw_clinic_details
AS
SELECT
	c.clinic_id,
	c.clinic_name,
	c.closed_on
FROM dbo.clinic AS c;
GO
