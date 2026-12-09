USE booking_sys;
GO

-- 客戶（LINE LIFF）查自己已預約（booked）的課：日期、時間、分院、療程、治療師。
--   只授權給 role_client；不含 therapy_record、commission_rate、價格等客戶不該看到的欄位。
--   client_api 經 RLS（rls_client.sql）只看得到自己的 client 列，這裡 INNER JOIN client，別人的預約就對不上而消失；
--   不可改成 LEFT JOIN。後端仍一律以 WHERE line_id = ? 篩選；綁定時本人各分院的資料都綁同一個 LINE，所以會查到各分院的預約。
--   只想顯示即將到來的課時，由後端加 started_at >= 現在（已過時間但還沒標完課的仍是 booked）。
--   建在 vw_booking_detail 上：deploy.ps1 依檔名排序，vw_booking_detail 會先建。
CREATE OR ALTER VIEW dbo.vw_client_booking_check
AS
SELECT 
	bd.booking_id,
	c.line_id,		-- 後端一律以 WHERE line_id = ? 篩選（LIFF 只知道 line_id）
	bd.client_id,
	bd.client_name,
	bd.clinic_id,	-- 時段所在的分院（要去哪裡上課）
	bd.clinic_name,
	bd.list_name,
	bd.employee_name,
	bd.started_at,
	bd.ended_at,
	bd.booked_at
FROM dbo.vw_booking_detail AS bd
JOIN dbo.client AS c ON c.client_id = bd.client_id
WHERE bd.status = N'booked';
GO
