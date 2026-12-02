USE booking_sys;
GO

CREATE OR ALTER PROCEDURE dbo.usp_create_booking
	@operator INT,
	@employee_id INT,
	@started_at DATETIME2(0),
	@ended_at DATETIME2(0),
	@booking_id BIGINT = NULL OUTPUT

AS
	BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;
	
	DECLARE
		@now DATETIME2(3)=SYSDATETIME(),
		@clinic_id INT;

	--- 操作者檢查（不需鎖，先擋）---
	IF NOT EXISTS (
		SELECT 1 FROM dbo.employee
		WHERE employee_id = @operator
		  AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE))
	)
	BEGIN
		THROW 50001, N'操作者不存在或已離職', 1;
	END;

	----檢查時間參數（不需查表，先擋）---
	IF @ended_at <= @started_at
	BEGIN
		THROW 50006, N'結束時間必須晚於開始時間', 1;
	END;

	IF @started_at <= @now
	BEGIN
		THROW 50007, N'不可開設過去的時段', 1;
	END;

	----檢查傳進參數---

	IF NOT EXISTS(
		SELECT 1 FROM dbo.employee
		WHERE employee.employee_id = @employee_id
	)
	BEGIN
		THROW 50002, N'員工不存在',1;
	END;

	IF EXISTS (
		SELECT 1 FROM dbo.employee WHERE employee_id = @employee_id AND resigned_on IS NOT NULL
	)
	BEGIN
		THROW 50003, N'員工已離職',1;
	END;

	-- 時段所在的分院 = 治療師目前所屬的分院（治療師不跨分院）；之後治療師轉調，這個時段的分院不變
	SELECT @clinic_id = clinic_id FROM dbo.employee WHERE employee_id = @employee_id;

	BEGIN TRY
		BEGIN TRAN;
		
		---寫入booking---
		IF EXISTS (
			SELECT 1 FROM dbo.booking WITH (UPDLOCK, HOLDLOCK)
			WHERE employee_id = @employee_id
			  AND status <> N'canceled'
			  AND started_at < @ended_at
			  AND ended_at   > @started_at
		)
		THROW 50005, N'該時段與既有預約重疊', 1;

		BEGIN
			INSERT INTO dbo.booking
					(employee_id,clinic_id,started_at,ended_at,status,created_at)
			VALUES
				(@employee_id,@clinic_id,@started_at,@ended_at,N'pending',@now);

				SET @booking_id = SCOPE_IDENTITY();
		END;

		---操作紀錄（快照：操作完成後的購買紀錄、治療師、分院、時段）---
		INSERT INTO dbo.booking_log
			(booking_id, action, from_status, to_status, actor_type, operator, acted_at,
			 purchased_id, employee_id, clinic_id, started_at, ended_at)
		VALUES
			(@booking_id, N'create', NULL, N'pending', N'employee', @operator, @now,
			 NULL, @employee_id, @clinic_id, @started_at, @ended_at);

		COMMIT;
	END TRY
	BEGIN CATCH
	IF @@TRANCOUNT > 0 ROLLBACK;
			THROW;
	END CATCH;

	END;
GO