USE booking_sys;
GO

-- 一筆預約一列。不要 join booking_log（一筆預約有多筆 log，會讓列數倍增，堂數、業績都會算錯）；
-- 操作歷程另外查 booking_log。
-- 單堂價等計算欄位只在這裡定義；vw_employee_performance_detail 建在這支 view 上，
-- 所以部署時這支要先建（views 資料夾依檔名順序執行即可）。
CREATE OR ALTER VIEW dbo.vw_booking_detail
AS
SELECT 
b.booking_id,
b.status,
b.employee_id,
e.employee_name,
e.clinic_id AS employee_clinic_id,
ce.clinic_name AS employee_clinic_name,
cp.client_id,
c.client_name,
c.clinic_visit   AS client_clinic_id,
cc.clinic_name AS client_clinic_name,
cp.purchased_list_id,
tl.list_name,
tl.price AS total_session_price,
CAST(tl.price/tl.session_count AS DECIMAL(10,2)) AS single_session_price,
tl.session_count,
b.started_at,
b.ended_at,
b.created_at,
b.purchased_id,
b.booked_at,
b.completed_at,
b.canceled_at,
b.canceled_by,
b.therapy_record,
tl.commission_rate
FROM dbo.booking AS b
LEFT JOIN dbo.client_purchased AS cp ON b.purchased_id = cp.purchased_id
LEFT JOIN dbo.client AS c ON cp.client_id = c.client_id
LEFT JOIN dbo.therapy_list AS tl ON cp.purchased_list_id = tl.list_id
LEFT JOIN dbo.clinic AS cc ON c.clinic_visit = cc.clinic_id
JOIN dbo.employee AS e ON b.employee_id = e.employee_id
JOIN dbo.clinic AS ce ON e.clinic_id = ce.clinic_id;

GO

