USE booking_sys;
GO

CREATE OR ALTER PROCEDURE dbo.usp_update_client
	@client_id INT,
	@client_name NVARCHAR(20),
	@phone NVARCHAR(20),
	@sex NVARCHAR(10),
	@birth_on DATE,
	@first_visit_on DATE,
	@clinic_visit INT

AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@today DATE = CAST(SYSDATETIME() AS DATE),
		@old_clinic_visit INT;

	-- 整筆覆蓋：每個欄位都要傳目前的值，NULL 不代表「不改」
	-- 空白字串一律存成 NULL，避免空字串被當成一支電話而擋到其他沒留電話的客戶
	SET @client_name = NULLIF(TRIM(@client_name), N'');
	SET @phone = NULLIF(TRIM(@phone), N'');

	----檢查參數（不需查表，先擋）---
	IF @client_name IS NULL
		THROW 50601, N'客戶姓名不可空白', 1;

	IF @sex IS NULL OR @sex NOT IN (N'male', N'female', N'unknown')
		THROW 50602, N'性別需要是 male、female 或 unknown', 1;

	IF @birth_on IS NULL OR @birth_on > @today
		THROW 50603, N'出生日不可晚於今天', 1;

	IF @first_visit_on IS NULL OR @first_visit_on > @today
		THROW 50604, N'初診日不可晚於今天', 1;

	IF @first_visit_on < @birth_on
		THROW 50605, N'初診日不可早於出生日', 1;

	----檢查分院---
	IF NOT EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_visit)
		THROW 50606, N'分院不存在', 1;

	BEGIN TRY
		BEGIN TRAN;
			--- 鎖住這位客戶，同時取得原本的分院 ---
			SELECT @old_clinic_visit = clinic_visit
			FROM dbo.client WITH (UPDLOCK)
			WHERE client_id = @client_id;

			IF @old_clinic_visit IS NULL
				THROW 50607, N'客戶不存在', 1;

			--- 只擋「換到」停業的分院；原分院停業後，仍可修改這位客戶的其他資料 ---
			IF @clinic_visit <> @old_clinic_visit
				AND EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_visit AND closed_on IS NOT NULL)
				THROW 50608, N'分院已停業', 1;

			--- 電話不可與其他客戶重複（排除自己）---
			IF @phone IS NOT NULL AND EXISTS (
				SELECT 1
				FROM dbo.client WITH (UPDLOCK, HOLDLOCK)
				WHERE phone = @phone
				  AND client_id <> @client_id
			)
				THROW 50609, N'電話號碼已有其他客戶使用', 1;

			UPDATE dbo.client
			SET client_name = @client_name,
				phone = @phone,
				sex = @sex,
				birth_on = @birth_on,
				first_visit_on = @first_visit_on,
				clinic_visit = @clinic_visit
			WHERE client_id = @client_id;
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH
END;
GO
