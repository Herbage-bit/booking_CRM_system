USE booking_sys;
GO

-- 預約操作歷程，一筆 log 一列。
--   療程、治療師、分院、客戶、時段都從這筆 log 的快照 join（操作完成當下的值），
--   不是 booking 目前的值，所以換過療程或治療師之後，舊的紀錄仍然顯示當時的內容。
--   「這次改了什麼」由前端比較同一預約的前一筆 log。
--   操作人員與客戶用 LEFT JOIN：actor_type 為 client / system 時沒有 operator，
--   pending 時段沒有購買紀錄。
--   canceled_by：誰要取消（cancel 才有值）。客戶取消時段會重新開放（→ pending），員工取消不會（→ canceled）。
--     客戶取消那筆 log 的 purchased_id 是被取消的購買紀錄（快照的例外），client_name 等就是取消的客戶。
--     V010 之前的客戶取消 to_status 也是 canceled，這裡會算成 employee，要看 note（「客戶取消；…」）。
-- 後端查詢：WHERE booking_id = ? ORDER BY acted_at, log_id
--   （篩選在後端做，不要把整張 log 傳到前端；同一個 transaction 內的 log acted_at 可能相同，所以要加 log_id 固定順序）
CREATE OR ALTER VIEW dbo.vw_booking_log_detail
AS
SELECT
	bl.log_id,
	bl.booking_id,
	bl.action,
	bl.from_status,
	bl.to_status,
	CASE WHEN bl.action = N'cancel'
		THEN CASE bl.to_status WHEN N'pending' THEN N'client' ELSE N'employee' END
	END AS canceled_by,
	bl.actor_type,
	bl.operator,
	oe.employee_name AS operator_name,
	bl.acted_at,
	bl.employee_id,
	e.employee_name,
	bl.clinic_id,
	ck.clinic_name,
	bl.started_at,
	bl.ended_at,
	bl.purchased_id,
	cp.client_id,
	c.client_name,
	cp.purchased_list_id,
	tl.list_name,
	bl.reason,
	bl.note
FROM dbo.booking_log AS bl
JOIN dbo.employee AS e ON e.employee_id = bl.employee_id
JOIN dbo.clinic AS ck ON ck.clinic_id = bl.clinic_id
LEFT JOIN dbo.employee AS oe ON oe.employee_id = bl.operator
LEFT JOIN dbo.client_purchased AS cp ON cp.purchased_id = bl.purchased_id
LEFT JOIN dbo.client AS c ON c.client_id = cp.client_id
LEFT JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id;
GO
