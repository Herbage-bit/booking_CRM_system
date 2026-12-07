USE booking_sys;
GO

-- 修改時段：更改起訖時間與上課治療師。
--   pending（空時段）與 booked（已預約）都可以改；已預約的時段客戶與購買紀錄不變。
--   換療程用 usp_change_booking_purchase；換客戶要先取消再重新預約。
--   已預約的時段只能改給客戶所屬分院的治療師（客戶只能在所屬分院上課）；空時段可以改派到任何分院。
CREATE OR ALTER PROCEDURE dbo.usp_reschedule_booking
	@operator INT,
	@booking_id BIGINT,
	@employee_id INT,
	@started_at DATETIME2(0),
	@ended_at DATETIME2(0),
	@reason NVARCHAR(200) = NULL  -- 選填：修改原因，記在 booking_log.reason

AS
	BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@now DATETIME2(3) = SYSDATETIME(),
		@status NVARCHAR(20),
		@old_employee_id INT,
		@old_started_at DATETIME2(0),
		@old_ended_at DATETIME2(0),
		@purchased_id BIGINT,
		@clinic_id INT,
		@new_resigned_on DATE,
		@client_id INT,
		@client_lock INT,
		@client_clinic INT;

	--- 操作者檢查（不需鎖，先擋）---
	IF NOT EXISTS (
		SELECT 1 FROM dbo.employee
		WHERE employee_id = @operator
		  AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE))
	)
	BEGIN
		THROW 50201, N'操作者不存在或已離職', 1;
	END;

	--- 時間參數檢查（不需查表，先擋）---
	IF @ended_at <= @started_at
	BEGIN
		THROW 50202, N'結束時間必須晚於開始時間', 1;
	END;

	IF @started_at <= @now
	BEGIN
		THROW 50203, N'不可改到過去的時段', 1;
	END;

	BEGIN TRY
		BEGIN TRAN;

		--- 治療師檢查（鎖新的治療師；與 usp_create_booking 相同：登記了離職日就不能再排新時段）---
		-- 放在 transaction 內、加 UPDLOCK，而且要在鎖時段之前：
		--   usp_update_employee 登記離職、轉院時也是先 UPDLOCK 鎖員工，這裡會等它 COMMIT 後才讀，
		--   讀到的是新的離職日與分院。在 transaction 前讀（不鎖）的話，會讀到舊值，
		--   把已預約的時段改派給剛登記離職的治療師。
		-- 鎖的順序：employee → booking → client，與 usp_update_employee（employee → booking）相同，不會 deadlock。
		-- 時段的分院跟著新的治療師（治療師不跨分院），與 usp_create_booking 相同取治療師目前所屬的分院
		SELECT
			@clinic_id = clinic_id,
			@new_resigned_on = resigned_on
		FROM dbo.employee WITH (UPDLOCK)
		WHERE employee_id = @employee_id;

		IF @clinic_id IS NULL THROW 50204, N'治療師不存在', 1;
		IF @new_resigned_on IS NOT NULL THROW 50205, N'治療師已離職', 1;

		--- 原時段檢查（鎖時段）---
		SELECT
			@status = status,
			@old_employee_id = employee_id,
			@old_started_at = started_at,
			@old_ended_at = ended_at,
			@purchased_id = purchased_id
		FROM dbo.booking WITH (UPDLOCK)
		WHERE booking_id = @booking_id;

		IF @status IS NULL THROW 50206, N'該時段不存在', 1;
		IF @status NOT IN (N'pending', N'booked') THROW 50207, N'只有開放中或已預約的時段可以修改', 1;
		IF @old_started_at <= @now THROW 50208, N'該時段已開始，不可修改', 1;
		IF @old_employee_id = @employee_id
		   AND @old_started_at = @started_at
		   AND @old_ended_at = @ended_at
			THROW 50209, N'時間與治療師都沒有變動', 1;

		--- 治療師時段重疊檢查 ---
		-- 排除這筆時段本身，否則時間只挪一點（新舊時段重疊）就會撞到自己。
		-- HOLDLOCK 鎖住查詢範圍，與 usp_create_booking 相同，避免同時寫入重疊的時段。
		IF EXISTS (
			SELECT 1
			FROM dbo.booking WITH (UPDLOCK, HOLDLOCK)
			WHERE employee_id = @employee_id
			  AND booking_id <> @booking_id
			  AND status <> N'canceled'
			  AND started_at < @ended_at
			  AND ended_at   > @started_at
		)
		THROW 50210, N'該治療師在新時段已有其他時段', 1;

		--- 已預約：客戶時段重疊檢查 ---
		IF @status = N'booked'
		BEGIN
			-- 客戶從原本的購買紀錄取得，不由外部傳入（購買紀錄的 client_id 不會變動，不需鎖）
			SELECT @client_id = client_id
			FROM dbo.client_purchased
			WHERE purchased_id = @purchased_id;

			-- 鎖客戶這一列，與 usp_booking_client 一樣讓同一位客戶的操作依序執行
			SELECT @client_lock = client_id, @client_clinic = clinic_visit
			FROM dbo.client WITH (UPDLOCK)
			WHERE client_id = @client_id;

			-- 改派到其他分院的治療師時，時段的分院會跟著換；已預約的客戶不能跟著跨分院
			IF @client_clinic <> @clinic_id
				THROW 50212, N'已預約的時段只能改給客戶所屬分院的治療師', 1;

			IF EXISTS (
				SELECT 1
				FROM dbo.booking AS b
				JOIN dbo.client_purchased AS cp ON cp.purchased_id = b.purchased_id
				WHERE cp.client_id = @client_id
				  AND b.booking_id <> @booking_id
				  AND b.status <> N'canceled'
				  AND b.started_at < @ended_at
				  AND b.ended_at   > @started_at
			)
			THROW 50211, N'該客戶在新時段已有其他預約', 1;
		END;

		UPDATE dbo.booking
			SET employee_id = @employee_id,
				clinic_id = @clinic_id,
				started_at = @started_at,
				ended_at = @ended_at
			WHERE booking_id = @booking_id;

		--- 操作紀錄（快照記新的治療師、分院與時段；舊值就是同一預約前一筆 log 的快照）---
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
