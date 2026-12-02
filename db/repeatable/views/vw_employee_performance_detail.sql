USE booking_sys;
GO

-- 業績明細：一堂已完成的課一列。只有 completed 認列業績（no_show、canceled 不算）。
-- 後端以 WHERE（治療師、分院、started_at 區間）篩選後自行 GROUP BY；不要在這裡彙總。
-- 建在 vw_booking_detail 上：單堂價只在那裡定義，這裡只多算抽成金額。
-- 部署時 vw_booking_detail 要先建。
CREATE OR ALTER VIEW dbo.vw_employee_performance_detail
AS
SELECT
	bd.booking_id,
	bd.employee_id,
	bd.employee_name,
	bd.employee_clinic_id   AS clinic_id,
	bd.employee_clinic_name AS clinic_name,
	bd.purchased_list_id    AS list_id,
	bd.list_name,
	bd.started_at,
	bd.ended_at,
	bd.total_session_price,
	bd.session_count,
	bd.single_session_price,
	bd.commission_rate,
	CAST(bd.single_session_price * bd.commission_rate AS DECIMAL(10,2)) AS employee_commission
FROM dbo.vw_booking_detail AS bd
WHERE bd.status = N'completed';
GO
