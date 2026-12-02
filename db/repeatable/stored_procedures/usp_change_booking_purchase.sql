USE booking_sys;
GO

-- 更換已預約時段的療程（購買紀錄）。
--   只限 booked；時間、治療師不變（改時間用 usp_reschedule_booking）。
--   新購買紀錄必須屬於同一位客戶；要換客戶要先取消再重新預約。
--   原購買紀錄因這筆預約改掉而少扣一堂，新購買紀錄多扣一堂，所以要檢查新購買紀錄的剩餘堂數。
--   不限制時間：上課後、報到完課前發現約錯療程，也可以更正。
CREATE OR ALTER PROCEDURE dbo.usp_change_booking_purchase
	@operator INT,
	@booking_id BIGINT,
	@purchased_id BIGINT,
	@reason NVARCHAR(200) = NULL  -- 選填：更換原因，記在 booking_log.reason

AS
	BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@now DATETIME2(3) = SYSDATETIME(),
		@status NVARCHAR(20),
		@old_purchased_id BIGINT,
		@employee_id INT,
		@clinic_id INT,
		@started_at DATETIME2(0),
		@ended_at DATETIME2(0),
		@client_id INT,
		@owner_id INT,
		@refund_at DATETIME2(3),
		@session_count INT,
		@used_count INT;

	--- 操作者檢查（不需鎖，先擋）---
	IF NOT EXISTS (
		SELECT 1 FROM dbo.employee
		WHERE employee_id = @operator
		  AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE))
	)
	BEGIN
		THROW 50301, N'操作者不存在或已離職', 1;
	END;

	BEGIN TRY
		BEGIN TRAN;

		--- 預約檢查（鎖時段）---
		SELECT @status = status, @old_purchased_id = purchased_id,
			@employee_id = employee_id, @clinic_id = clinic_id, @started_at = started_at, @ended_at = ended_at
		FROM dbo.booking WITH (UPDLOCK)
		WHERE booking_id = @booking_id;

		IF @status IS NULL THROW 50302, N'該預約不存在', 1;
		IF @status <> N'booked' THROW 50303, N'只有已預約的時段可以更換療程', 1;
		IF @old_purchased_id = @purchased_id THROW 50304, N'新的購買紀錄與原本相同', 1;

		-- 這筆預約的客戶，從原本的購買紀錄取得（購買紀錄的 client_id 不會變動，不需鎖）
		SELECT @client_id = client_id
		FROM dbo.client_purchased
		WHERE purchased_id = @old_purchased_id;

		--- 新購買紀錄檢查（鎖購買紀錄，與 usp_booking_client 一樣讓同一筆購買紀錄的扣堂依序執行）---
		SELECT @owner_id = cp.client_id, @refund_at = cp.refund_at, @session_count = tl.session_count
		FROM dbo.client_purchased AS cp WITH (UPDLOCK)
		JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id
		WHERE cp.purchased_id = @purchased_id;

		IF @owner_id IS NULL THROW 50305, N'購買紀錄不存在', 1;
		IF @owner_id <> @client_id THROW 50306, N'此購買紀錄不屬於這筆預約的客戶', 1;
		IF @refund_at IS NOT NULL THROW 50307, N'此購買紀錄已退費', 1;

		--- 新購買紀錄剩餘堂數檢查（扣堂規則見 fn_get_used_session_count）---
		-- 這筆預約目前還掛在原購買紀錄，不會被算進來
		SELECT @used_count = u.used_count FROM dbo.fn_get_used_session_count(@purchased_id) AS u;

		IF @used_count >= @session_count THROW 50308, N'堂數已用完', 1;

		UPDATE dbo.booking
			SET purchased_id = @purchased_id
			WHERE booking_id = @booking_id;

		--- 操作紀錄（快照記新的購買紀錄；舊值就是同一預約前一筆 log 的快照）---
		INSERT INTO dbo.booking_log
			(booking_id, action, from_status, to_status, actor_type, operator, acted_at,
			 purchased_id, employee_id, clinic_id, started_at, ended_at, reason)
		VALUES
			(@booking_id, N'update', @status, @status, N'employee', @operator, @now,
			 @purchased_id, @employee_id, @clinic_id, @started_at, @ended_at, NULLIF(TRIM(@reason), N''));

		COMMIT;
	END TRY
	BEGIN CATCH
	IF @@TRANCOUNT > 0 ROLLBACK;
			THROW;
	END CATCH;

	END;
GO
