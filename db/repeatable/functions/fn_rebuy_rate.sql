USE booking_sys;
GO

/* 續課率：截止時間前，有 2 筆以上有效購買的客戶 ÷ 有 1 筆以上的客戶
   有效購買 = 未退費，且截止前至少完成一堂課
	   1. 整體：            fn_rebuy_rate(@before, NULL, NULL, NULL)
	   2. 依員工：          fn_rebuy_rate(@before, @employee_id, NULL, NULL)
	   3. 依療程（同一療程買 2 次以上才算）：fn_rebuy_rate(@before, NULL, @therapy_list_id, NULL)
	   4. 依員工 + 療程：   fn_rebuy_rate(@before, @employee_id, @therapy_list_id, NULL)
	   5. 依分院（客戶的所屬分院 client.clinic_visit）：最後一個參數 @clinic_id，可與上面任一種組合
	   注意：參數的預設值只是提醒，呼叫時還是要傳 NULL 或 DEFAULT，不能省略。
*/

CREATE OR ALTER FUNCTION dbo.fn_rebuy_rate
(
	@before DATETIME2(0),
	@employee_id INT = NULL,
	@therapy_list_id INT = NULL,
	@clinic_id INT = NULL
)
RETURNS TABLE
AS
RETURN
(	SELECT 
	COUNT(*) AS client_count,
	COUNT(CASE WHEN ccp.course_purchased > 1 THEN 1 END) AS client_rebuy_count,
	CAST(100.0*COUNT(CASE WHEN ccp.course_purchased > 1 THEN 1 END) 
	/ NULLIF(COUNT(*),0) AS DECIMAL(5,2)) AS rebuy_rate
	FROM 
	(
	SELECT 
	cp.client_id,
	COUNT(*) AS course_purchased
	FROM dbo.client_purchased AS cp
	WHERE cp.refund_at IS NULL AND cp.purchased_at < @before 
			AND 
			(@therapy_list_id IS NULL OR cp.purchased_list_id = @therapy_list_id)
			AND
			(@clinic_id IS NULL OR EXISTS
				(SELECT 1 FROM dbo.client AS c WHERE c.client_id = cp.client_id AND c.clinic_visit = @clinic_id))
			AND
			EXISTS
				( SELECT 1 FROM dbo.booking AS b 
					WHERE 
					b.status = N'completed'
					AND
					cp.purchased_id = b.purchased_id
					AND 
					b.completed_at < @before
					AND
					(@employee_id IS NULL OR b.employee_id = @employee_id)
					)
	GROUP BY client_id
	) AS ccp
);
GO