USE booking_sys;
GO

CREATE OR ALTER PROCEDURE dbo.usp_add_client
	@client_name NVARCHAR(20),
	@clinic_visit INT,
	@phone NVARCHAR(20),
	@sex NVARCHAR(10),
	@birth_on DATE,
	@first_visit_on DATE = NULL,	-- NULL = 今天
	@client_id INT = NULL OUTPUT

AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@today DATE = CAST(SYSDATETIME() AS DATE);

	-- 空白字串一律存成 NULL，避免空字串被當成一支電話而擋到下一位沒留電話的客戶
	SET @client_name = NULLIF(TRIM(@client_name), N'');
	SET @phone = NULLIF(TRIM(@phone), N'');
	SET @first_visit_on = ISNULL(@first_visit_on, @today);

	----檢查參數（不需查表，先擋）---
	IF @client_name IS NULL
		THROW 50501, N'客戶姓名不可空白', 1;

	IF @sex IS NULL OR @sex NOT IN (N'male', N'female', N'unknown')
		THROW 50502, N'性別需要是 male、female 或 unknown', 1;

	IF @birth_on IS NULL OR @birth_on > @today
		THROW 50503, N'出生日不可晚於今天', 1;

	IF @first_visit_on > @today
		THROW 50504, N'初診日不可晚於今天', 1;

	IF @first_visit_on < @birth_on
		THROW 50505, N'初診日不可早於出生日', 1;

	----檢查分院---
	IF NOT EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_visit)
		THROW 50506, N'分院不存在', 1;

	IF EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_visit AND closed_on IS NOT NULL)
		THROW 50507, N'分院已停業', 1;

	BEGIN TRY
		BEGIN TRAN;
			-- 電話只在同一分院內不可重複：同一個人到別的分院會另建一筆 client（V011）。
			-- HOLDLOCK 鎖住查詢範圍（經 uq_client_phone_clinic_visit 只鎖這個號碼 + 分院），避免兩個同時建檔的請求都通過檢查
			IF @phone IS NOT NULL AND EXISTS (
				SELECT 1
				FROM dbo.client WITH (UPDLOCK, HOLDLOCK)
				WHERE phone = @phone
				  AND clinic_visit = @clinic_visit
			)
				THROW 50508, N'同分院已有其他客戶使用這個電話號碼', 1;

			INSERT dbo.client (client_name, clinic_visit, position_id, phone, sex, birth_on, first_visit_on)
			VALUES (@client_name, @clinic_visit, 3, @phone, @sex, @birth_on, @first_visit_on);	-- position_id 3 = 客戶

			SET @client_id = SCOPE_IDENTITY();
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH
END;
GO
