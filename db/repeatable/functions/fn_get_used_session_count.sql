USE booking_sys;
GO

/*
  fn_get_used_session_count
  用途：某筆購買紀錄已使用的堂數。扣堂規則只在這裡定義，SP 與 view 共用。
  參數：@purchased_id  購買紀錄編號
  規則：booked、completed 扣堂；no_show、canceled 不扣堂。
  回傳：一列，欄位 used_count（沒有任何預約時為 0）。
  注意：直接查 dbo.booking，不要改查 view（view 的列數或 join 一變，堂數就會跟著錯）。
        需要鎖的 SP 要在呼叫前自己先鎖 client_purchased。
  使用：SELECT used_count FROM dbo.fn_get_used_session_count(@purchased_id);
        ... CROSS APPLY dbo.fn_get_used_session_count(cp.purchased_id) AS u
*/
CREATE OR ALTER FUNCTION dbo.fn_get_used_session_count
(
	@purchased_id BIGINT
)
RETURNS TABLE
AS
RETURN
(
	SELECT
		COUNT(*) AS used_count  -- 沒有 GROUP BY，沒資料時也會回一列 0
	FROM dbo.booking
	WHERE purchased_id = @purchased_id
	  AND status IN (N'booked', N'completed')  -- no_show、canceled 不扣堂
);
GO
