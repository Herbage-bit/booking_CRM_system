USE booking_sys;
GO

/*	寫治療紀錄（booking.therapy_record）：一堂課一份紀錄，用附加的方式寫，
	之後補寫或增減內容都接在原本的後面，每一段開頭標上時間與操作者，例如：
		[2026-12-07 10:30 Mia]
		主訴右肩疼痛，徒手治療 40 分鐘

		[2026-12-07 15:02 Mia]
		補充：建議回家做毛巾操
	檢查：
	1. 操作者在職
	2. 內容不可空白
	3. 預約存在
	4. 預約已完課（完課後仍可補寫）
	5. 附加後不超過欄位長度 2000 字
	寫入 booking 依規定要在同一個 transaction 寫一筆 booking_log（action = update，reason 註明是治療紀錄），
	操作歷程就看得到誰、何時寫的；紀錄內容本身只在 booking.therapy_record。
*/
CREATE OR ALTER PROCEDURE dbo.usp_save_therapy_record
	@booking_id BIGINT,
	@therapy_record NVARCHAR(2000),
	@operator INT
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@now DATETIME2(3) = SYSDATETIME(),
		@operator_name NVARCHAR(50),
		@status NVARCHAR(20),
		@origin_therapy_record NVARCHAR(2000),
		@purchased_id BIGINT,
		@employee_id INT,
		@clinic_id INT,
		@started_at DATETIME2(0),
		@ended_at DATETIME2(0),
		@entry NVARCHAR(MAX),
		@new_therapy_record NVARCHAR(MAX),
		@message NVARCHAR(200);

	SET @therapy_record = NULLIF(TRIM(@therapy_record), N'');

	--- 操作者檢查（順便取姓名，標在紀錄開頭）---
	SELECT @operator_name = employee_name
	FROM dbo.employee
	WHERE employee_id = @operator AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE));

	IF @operator_name IS NULL
		THROW 50901, N'操作者不存在或是已離職', 1;

	IF @therapy_record IS NULL
		THROW 50902, N'治療紀錄不可空白', 1;

	-- 這一段的開頭：[yyyy-mm-dd hh:mi 操作者]
	SET @entry = CONCAT(N'[', CONVERT(NVARCHAR(16), @now, 120), N' ', @operator_name, N']', NCHAR(10), @therapy_record);

	BEGIN TRY
		BEGIN TRAN;
			--- 預約記錄檢查：UPDLOCK 讓同時兩個人補寫時排隊，後寫的會接在先寫的後面，不會互相蓋掉 ---
			SELECT
				@status = status,
				@origin_therapy_record = therapy_record,
				@purchased_id = purchased_id,
				@employee_id = employee_id,
				@clinic_id = clinic_id,
				@started_at = started_at,
				@ended_at = ended_at
			FROM dbo.booking WITH (UPDLOCK)
			WHERE booking_id = @booking_id;

			-- status 是 NOT NULL，查不到這筆預約時變數才會是 NULL
			IF @status IS NULL
				THROW 50903, N'該筆預約不存在', 1;

			IF @status <> N'completed'
				THROW 50904, N'需先完成課程才能寫治療紀錄', 1;

			--- 附加在原本的紀錄後面（空一行）；第一次寫就是這一段 ---
			-- 字串 + NULL 會變成 NULL，所以第一次寫要分開處理；用 NVARCHAR(MAX) 計算，超過 2000 字才擋得到、不會被截斷
			SET @new_therapy_record = CASE
				WHEN @origin_therapy_record IS NULL THEN @entry
				ELSE CONCAT(CAST(@origin_therapy_record AS NVARCHAR(MAX)), NCHAR(10), NCHAR(10), @entry)
			END;

			IF LEN(@new_therapy_record) > 2000
			BEGIN
				-- 這次能寫的字數 = 2000 −（原本的紀錄 + 分隔與開頭標記）；原本的已經快滿時可能是 0
				SET @message = CONCAT(N'治療紀錄最多 2000 字，這次最多還能寫 ',
					CASE WHEN 2000 - LEN(@new_therapy_record) + LEN(@therapy_record) > 0
					     THEN 2000 - LEN(@new_therapy_record) + LEN(@therapy_record) ELSE 0 END, N' 字');
				THROW 50905, @message, 1;
			END;

			UPDATE dbo.booking
			SET therapy_record = @new_therapy_record
			WHERE booking_id = @booking_id;

			--- 操作紀錄：狀態不變（completed → completed），快照照抄這筆預約目前的值 ---
			INSERT INTO dbo.booking_log
				(booking_id, action, from_status, to_status, actor_type, operator, acted_at,
				 purchased_id, employee_id, clinic_id, started_at, ended_at, reason)
			VALUES
				(@booking_id, N'update', @status, @status, N'employee', @operator, @now,
				 @purchased_id, @employee_id, @clinic_id, @started_at, @ended_at, N'寫治療紀錄');

		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH;
END;
GO
