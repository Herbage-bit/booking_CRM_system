USE booking_sys;
GO

/*	refund時要先檢查
	1. 是否真有這筆訂單
	2. 現在的booking裡面是否有用這筆資料booked中的預約(要先取消才能退費)
	3. 操作者檢查
	4. 是否退費過
	5. 是否已全數完課（全部上完就沒有可退的堂數）
*/
CREATE OR ALTER PROCEDURE dbo.usp_refund
	@purchased_id BIGINT,
	@operator INT, -- 退費操作人員 --
	@refund_reason NVARCHAR(100)
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE 
		@client_id INT,
		@now DATETIME2(3) = SYSDATETIME(),
		@refund_at DATETIME2(3),
		@session_count INT,
		@session_used INT;
		
	SET @refund_reason = NULLIF(TRIM(@refund_reason),N'');

	--- 操作者檢查 ---
	IF NOT EXISTS (SELECT 1 FROM dbo.employee WHERE employee_id = @operator AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE))) 
					THROW 50801, N'操作者不存在或是已離職',1;
	
		BEGIN TRY
			BEGIN TRAN
				SELECT 
					@client_id = cp.client_id,
					@refund_at = cp.refund_at,
					@session_count = tl.session_count
				FROM dbo.client_purchased AS cp WITH(UPDLOCK) 
				JOIN dbo.therapy_list AS tl ON cp.purchased_list_id = tl.list_id
				WHERE cp.purchased_id = @purchased_id;

				IF @client_id IS NULL
					THROW 50802,N'該筆訂單不存在，無法退費',1;
				
				IF @refund_at IS NOT NULL
					THROW 50803,N'此筆訂單已經退費了',1;

				--- 檢查是否還有未取消的預約 ---
				IF EXISTS 
				(	SELECT 1 
					FROM dbo.booking
					WHERE purchased_id = @purchased_id AND status=N'booked'
							)
				THROW 50804,N'請先取消還存在的預約，再退費',1;

				--- 檢查該筆訂單是否已經完成 ---
				-- 扣堂規則（booked、completed）只在 fn_get_used_session_count 定義；
				-- 上面已擋掉 booked，所以這裡的 used_count 就是完課堂數（no_show 不扣堂）
				SELECT @session_used = f.used_count
				FROM dbo.fn_get_used_session_count(@purchased_id) AS f;

				IF @session_used >= @session_count
					THROW 50805, N'該筆訂單已全數完成，無法退費',1;

				UPDATE dbo.client_purchased 
				SET refund_at = @now,
					refund_reason = @refund_reason,
					refund_operator = @operator
				WHERE purchased_id = @purchased_id;
			
			COMMIT;
		END TRY
		BEGIN CATCH
			IF @@TRANCOUNT > 0 ROLLBACK;
			THROW;
		END CATCH

END;
GO