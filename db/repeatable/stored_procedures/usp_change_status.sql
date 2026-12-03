USE booking_sys;
GO

-- 取消、完課、爽約。
--   客戶取消（@canceled_by = client）：同一列改回 pending，清掉 purchased_id、booked_at，時段重新開放；
--     log 記 cancel、booked → pending，purchased_id 例外記「被取消的購買紀錄」（不是操作後的 NULL）。
--   員工取消（@canceled_by = employee）：改為 canceled，不重新開放；已預約的時段保留 purchased_id。
--   取消時間、誰取消一律查 booking_log（booking 不記，V010 移除 canceled_at / canceled_by）。
CREATE OR ALTER PROCEDURE dbo.usp_change_status
	@booking_id BIGINT,
	@operator INT,
	@status NVARCHAR(20),
	@canceled_by NVARCHAR(10) = NULL,  -- 取消時必填：client 客戶取消 / employee 員工取消（誰要取消，不是誰操作）
	@reason NVARCHAR(200) = NULL  -- 選填：取消、爽約等原因，記在 booking_log.reason


AS
	BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
	@employee_id INT,
	@clinic_id INT,
	@origin_status NVARCHAR(20),
	@now DATETIME2(3) = SYSDATETIME(),
	@started_at DATETIME2(0),
	@ended_at DATETIME2(0),
	@purchased_id BIGINT;

	SET @reason = NULLIF(TRIM(@reason), N'');


	--- 操作者檢查（不需鎖，先擋）---
	IF NOT EXISTS(
	SELECT 1 FROM dbo.employee
	WHERE employee_id = @operator AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE)))
	THROW 50401, N'該名員工不存在或是已離職', 1;

	--- 檢查參數預期值 ---
	IF @status IS NULL OR @status NOT IN (N'canceled',N'completed',N'no_show') THROW 50402, N'狀態只能改為取消、完課或爽約', 1;
	--- 檢查canceled_by ---
	ELSE IF @status = N'canceled' AND (@canceled_by NOT IN (N'employee',N'client') OR @canceled_by IS NULL) THROW 50404, N'取消時必須指定取消者（client 或 employee）',1;

	BEGIN TRY
		BEGIN TRAN

	--- 課表檢查 ---
	SELECT @employee_id=employee_id, @clinic_id=clinic_id, @origin_status = status,@started_at=started_at,@ended_at=ended_at,
		@purchased_id = purchased_id
	FROM dbo.booking with(UPDLOCK)
	WHERE booking_id=@booking_id AND status NOT IN (N'completed',N'canceled',N'no_show')

	IF @origin_status IS NULL
        THROW 50403, N'預約不存在或已結束', 1;
    ELSE IF @status IN (N'completed', N'no_show') AND @origin_status <> N'booked'
        THROW 50405, N'只有已預約的時段可以記完課或爽約', 1;
    ELSE IF @canceled_by = N'client' AND @origin_status <> N'booked'
        THROW 50406, N'沒有客戶預約的時段，不能由客戶取消', 1;

	ELSE IF @status = N'canceled' AND @started_at <= @now
		THROW 50407, N'時間已經開始，不能記為取消', 1;
	ELSE IF @status = N'no_show' AND @started_at > @now
		THROW 50408, N'時間還沒到，不能算是爽約', 1;
	

	--- 取消處理(客戶)：同一列改回 pending，時段重新開放 ---
	IF @status = N'canceled' AND @canceled_by = N'client' AND @origin_status = N'booked'
	BEGIN
		UPDATE dbo.booking
		SET status = N'pending',
			purchased_id = NULL,
			booked_at = NULL
		WHERE booking_id = @booking_id;

		--- 快照例外：purchased_id 記被取消的購買紀錄（操作後是 NULL），查客戶的取消紀錄才找得到 ---
		INSERT dbo.booking_log(booking_id,action,from_status,to_status,actor_type,operator,acted_at,note,
			purchased_id,employee_id,clinic_id,started_at,ended_at,reason)
		VALUES (@booking_id,N'cancel',@origin_status,N'pending',N'employee',@operator,@now,
			N'客戶取消，時段重新開放',
			@purchased_id,@employee_id,@clinic_id,@started_at,@ended_at,@reason);
	END;
	--- 取消處理(員工) ---
	ELSE IF @status = N'canceled' AND @canceled_by = N'employee' AND @origin_status IN (N'pending',N'booked')
	BEGIN
		-- 已預約的時段保留 purchased_id、booked_at（看得出取消的是誰的預約）；canceled 不扣堂
		UPDATE dbo.booking
		SET status = @status
		WHERE booking_id = @booking_id;

		INSERT dbo.booking_log(booking_id,action,from_status,to_status,actor_type,operator,acted_at,note,
			purchased_id,employee_id,clinic_id,started_at,ended_at,reason)
		VALUES (@booking_id,N'cancel',@origin_status,@status,N'employee',@operator,@now,
		CASE @origin_status
			WHEN N'pending' THEN N'員工撤掉未被預約的時段'
			ELSE N'員工取消已預約的時段，不重新開放'
		END,
			@purchased_id,@employee_id,@clinic_id,@started_at,@ended_at,@reason)
	END;
	--- 完成、no show ---
	-- action 已說明發生什麼事，note 留空
	ELSE IF @status = N'completed' AND @origin_status = N'booked'
	BEGIN
		UPDATE dbo.booking
		SET status = @status,
			completed_at = @now
		WHERE booking_id = @booking_id;

		INSERT dbo.booking_log(booking_id,action,from_status,to_status,actor_type,operator,acted_at,
			purchased_id,employee_id,clinic_id,started_at,ended_at,reason)
		VALUES (@booking_id,N'complete',@origin_status,@status,N'employee',@operator,@now,
			@purchased_id,@employee_id,@clinic_id,@started_at,@ended_at,@reason)
	END;

	ELSE IF @status = N'no_show' AND @origin_status = N'booked'
	BEGIN
		UPDATE dbo.booking
		SET status = @status
		WHERE booking_id = @booking_id;

		INSERT dbo.booking_log(booking_id,action,from_status,to_status,actor_type,operator,acted_at,
			purchased_id,employee_id,clinic_id,started_at,ended_at,reason)
		VALUES (@booking_id,N'no_show',@origin_status,@status,N'employee',@operator,@now,
			@purchased_id,@employee_id,@clinic_id,@started_at,@ended_at,@reason)
	END;
	ELSE 
		THROW 50499, N'未處理的狀態組合', 1;  -- 保險：理論上不會走到

		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
			THROW;
	END CATCH;

END;
GO
