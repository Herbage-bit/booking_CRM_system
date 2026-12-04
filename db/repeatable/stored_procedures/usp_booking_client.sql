USE booking_sys;
GO

CREATE OR ALTER PROCEDURE dbo.usp_booking_client
@operator INT,
@booking_id BIGINT,
@client_id INT,
@purchased_id BIGINT


AS
	BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
	@now DATETIME2(3) = SYSDATETIME(),
	@status NVARCHAR(20),
	@started_at DATETIME2(0),
	@ended_at DATETIME2(0),
	@employee_id INT,
	@clinic_id INT,
	@owner_id INT,
	@client_lock INT,
	@client_clinic INT,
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
		THROW 50108, N'操作者不存在或已離職', 1;
	END;

	BEGIN TRY
		BEGIN TRAN;
		--- 時段檢查 ---
		SELECT @status=status,@started_at=started_at,@ended_at=ended_at,@employee_id=employee_id,@clinic_id=clinic_id
		FROM dbo.booking WITH(UPDLOCK)
		WHERE booking_id = @booking_id;

		IF @status IS NULL THROW 50101, N'該時段不存在', 1;
		IF @status <> N'pending' THROW 50102, N'該時段已被預約或不開放', 1;
		IF @started_at <= @now THROW 50103, N'該時段已過', 1;

		--- 治療師離職檢查 ---
		-- 治療師登記離職後，離職日（含）之後的空時段不能再被預約；離職日之前的時段照常可約。
		-- 時段在 transaction 開始前可能被改派治療師，所以用鎖住時段後讀到的 @employee_id 檢查。
		IF EXISTS (
			SELECT 1 FROM dbo.employee
			WHERE employee_id = @employee_id
			  AND resigned_on <= CAST(@started_at AS DATE)
		)
			THROW 50110, N'治療師在此時段已離職，不能預約', 1;

		--- 購買紀錄檢查 ---
		SELECT @owner_id = cp.client_id ,@refund_at = cp.refund_at,@session_count = tl.session_count
		FROM dbo.client_purchased AS cp WITH (UPDLOCK)
		JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id
		WHERE cp.purchased_id=@purchased_id;

		IF @owner_id IS NULL THROW 50104, N'購買紀錄不存在', 1;
		IF @client_id IS NULL OR @client_id <> @owner_id THROW 50105, N'此購買紀錄不屬於該客戶', 1;
		IF @refund_at IS NOT NULL THROW 50106, N'此購買紀錄已退費', 1;
		

		--- 課堂剩餘檢查（扣堂規則見 fn_get_used_session_count）---
		SELECT @used_count = u.used_count FROM dbo.fn_get_used_session_count(@purchased_id) AS u;

		IF @used_count >= @session_count THROW 50107, N'堂數已用完', 1;

		--- 客戶時段重疊檢查 ---
		-- 鎖客戶這一列，讓同一位客戶的預約依序執行。
		-- 只鎖購買紀錄不夠：客戶有多筆購買紀錄時，兩個同時進來的預約會鎖到不同列而互不阻擋。
		SELECT @client_lock = client_id, @client_clinic = clinic_visit
		FROM dbo.client WITH (UPDLOCK)
		WHERE client_id = @client_id;

		--- 分院檢查：客戶只能在所屬分院上課（V011；要去別的分院，在那間分院另建 client）---
		IF @client_clinic <> @clinic_id
			THROW 50111, N'客戶不屬於這個時段的分院，不能預約', 1;

		IF EXISTS (
			SELECT 1
			FROM dbo.booking AS b
			JOIN dbo.client_purchased AS cp ON cp.purchased_id = b.purchased_id
			WHERE cp.client_id = @client_id
			  AND b.status <> N'canceled'
			  AND b.started_at < @ended_at
			  AND b.ended_at   > @started_at
		)
		THROW 50109, N'該客戶在此時段已有其他預約', 1;

		UPDATE dbo.booking 
			SET purchased_id=@purchased_id,
				status=N'booked',
				booked_at=@now
			WHERE booking_id = @booking_id;

		--- 操作紀錄（快照：操作完成後的購買紀錄、治療師、分院、時段）---
		INSERT INTO dbo.booking_log
			(booking_id, action, from_status, to_status, actor_type, operator, acted_at,
			 purchased_id, employee_id, clinic_id, started_at, ended_at)
		VALUES
			(@booking_id, N'book', @status, N'booked', N'employee', @operator, @now,
			 @purchased_id, @employee_id, @clinic_id, @started_at, @ended_at);

		COMMIT;
	END TRY
	BEGIN CATCH
	IF @@TRANCOUNT > 0 ROLLBACK;
			THROW;
	END CATCH;

	END;
GO