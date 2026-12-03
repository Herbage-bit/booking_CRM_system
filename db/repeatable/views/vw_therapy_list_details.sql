USE booking_sys;
GO

-- 療程清單，一個品項一列，含已停售的品項（舊的購買紀錄仍指向它們）。
-- 單堂價不在這裡算，定義在 vw_booking_detail.single_session_price。
-- 欄位逐一列出、不用 SELECT *：table 新增欄位時，要不要公開由這裡決定。
-- 後端以 Python 組 WHERE，例如：
--   買課的下拉選單： WHERE retired_on IS NULL
CREATE OR ALTER VIEW dbo.vw_therapy_list_details
AS
SELECT
	tl.list_id,
	tl.list_name,
	tl.price,
	tl.commission_rate,
	tl.session_count,
	tl.retired_on
FROM dbo.therapy_list AS tl;
GO
