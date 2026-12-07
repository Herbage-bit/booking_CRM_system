USE booking_sys;
GO

-- 職位清單，一個職位一列（1 管理員、2 員工、3 客戶）。
-- base table 不開放讀取，下拉選單一律讀 view。
-- 後端以 Python 組 WHERE，例如：
--   新增、修改員工的職位下拉選單： WHERE position_id IN (1, 2)
CREATE OR ALTER VIEW dbo.vw_position_details
AS
SELECT
	p.position_id,
	p.position_name
FROM dbo.position AS p;
GO
