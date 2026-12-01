USE booking_sys;
GO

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
CAST(tl.price/tl.session_count AS DECIMAL(10,2)) AS single_session_price,
b.started_at,
b.ended_at,
b.created_at,
b.purchased_id,
b.booked_at,
b.completed_at,
b.canceled_at,
b.canceled_by,
tl.commission_rate
FROM dbo.booking AS b
LEFT JOIN dbo.client_purchased AS cp ON b.purchased_id = cp.purchased_id
LEFT JOIN dbo.client AS c ON cp.client_id = c.client_id
LEFT JOIN dbo.therapy_list AS tl ON cp.purchased_list_id = tl.list_id
LEFT JOIN dbo.clinic AS cc ON c.clinic_visit = cc.clinic_id
JOIN dbo.employee AS e ON b.employee_id = e.employee_id
JOIN dbo.clinic AS ce ON e.clinic_id = ce.clinic_id;

GO

