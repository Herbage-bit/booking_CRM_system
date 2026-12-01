USE booking_sys;
GO

-- 預約操作歷程，一筆 log 一列。
--   療程、治療師、客戶、時段都取自這筆 log 的快照（操作完成當下的值），
--   不是 booking 目前的值，所以換過療程或治療師之後，舊的紀錄仍然顯示當時的內容。
--   prev_*：同一預約前一筆 log 的快照，也就是這次操作之前的值。
--     前端比較 list_name 與 prev_list_name 等欄位，就能顯示「療程 A → 療程 B」。
--     每筆預約的第一筆（create）prev_* 為 NULL。
--   操作人員與客戶用 LEFT JOIN：actor_type 為 client / system 時沒有 operator，
--   pending 時段沒有購買紀錄。
-- 後端查詢：WHERE booking_id = ? ORDER BY acted_at, log_id
--   （同一個 transaction 內的 log acted_at 可能相同，所以要加 log_id 固定順序）
CREATE OR ALTER VIEW dbo.vw_booking_log_detail
AS
WITH snap AS (
	SELECT
		bl.log_id,
		bl.booking_id,
		bl.action,
		bl.from_status,
		bl.to_status,
		bl.actor_type,
		bl.operator,
		oe.employee_name AS operator_name,
		bl.acted_at,
		bl.employee_id,
		e.employee_name,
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
	LEFT JOIN dbo.employee AS oe ON oe.employee_id = bl.operator
	LEFT JOIN dbo.client_purchased AS cp ON cp.purchased_id = bl.purchased_id
	LEFT JOIN dbo.client AS c ON c.client_id = cp.client_id
	LEFT JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id
)
SELECT
	log_id,
	booking_id,
	action,
	from_status,
	to_status,
	actor_type,
	operator,
	operator_name,
	acted_at,
	-- 這次操作完成後的值
	employee_id,
	employee_name,
	started_at,
	ended_at,
	purchased_id,
	client_id,
	client_name,
	purchased_list_id,
	list_name,
	-- 這次操作之前的值（同一預約的前一筆 log）
	LAG(employee_id)   OVER (PARTITION BY booking_id ORDER BY acted_at, log_id) AS prev_employee_id,
	LAG(employee_name) OVER (PARTITION BY booking_id ORDER BY acted_at, log_id) AS prev_employee_name,
	LAG(started_at)    OVER (PARTITION BY booking_id ORDER BY acted_at, log_id) AS prev_started_at,
	LAG(ended_at)      OVER (PARTITION BY booking_id ORDER BY acted_at, log_id) AS prev_ended_at,
	LAG(purchased_id)  OVER (PARTITION BY booking_id ORDER BY acted_at, log_id) AS prev_purchased_id,
	LAG(list_name)     OVER (PARTITION BY booking_id ORDER BY acted_at, log_id) AS prev_list_name,
	reason,
	note
FROM snap;
GO
