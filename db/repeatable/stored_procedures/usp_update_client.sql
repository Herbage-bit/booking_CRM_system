USE booking_sys;
GO

-- 修改客戶資料（整筆覆蓋）。
--   不能改所屬分院（V011）：客戶資料依分院隔離，購買與預約都屬於這間分院；
--   要去別的分院上課，就在那間分院另建一筆 client。
CREATE OR ALTER PROCEDURE dbo.usp_update_client
	@client_id INT,
	@client_name NVARCHAR(20),
	@phone NVARCHAR(20),
	@sex NVARCHAR(10),
	@birth_on DATE,
	@first_visit_on DATE,
	@email NVARCHAR(254)	-- 傳 NULL 或空白 = 清掉 email（整筆覆蓋，見下方）

AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@today DATE = CAST(SYSDATETIME() AS DATE),
		@clinic_visit INT;

	-- 整筆覆蓋：每個欄位都要傳目前的值，NULL 不代表「不改」
	-- 空白字串一律存成 NULL，避免空字串被當成一支電話（或 email）而擋到其他沒留的客戶
	SET @client_name = NULLIF(TRIM(@client_name), N'');
	SET @phone = NULLIF(TRIM(@phone), N'');
	SET @email = NULLIF(TRIM(@email), N'');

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

	-- 只擋明顯打錯的格式（要有 @ 與網域的點、不能有空白），完整驗證在前端與 API
	IF @email IS NOT NULL AND (@email NOT LIKE N'_%@_%._%' OR @email LIKE N'% %')
		THROW 50610, N'email 格式不正確', 1;

	BEGIN TRY
		BEGIN TRAN;
			--- 鎖住這位客戶，同時取得所屬分院（不能改，電話重複檢查用）---
			SELECT @clinic_visit = clinic_visit
			FROM dbo.client WITH (UPDLOCK)
			WHERE client_id = @client_id;

			IF @clinic_visit IS NULL
				THROW 50607, N'客戶不存在', 1;

			--- 電話不可與同分院的其他客戶重複（排除自己；不同分院可以相同）---
			IF @phone IS NOT NULL AND EXISTS (
				SELECT 1
				FROM dbo.client WITH (UPDLOCK, HOLDLOCK)
				WHERE phone = @phone
				  AND clinic_visit = @clinic_visit
				  AND client_id <> @client_id
			)
				THROW 50609, N'同分院已有其他客戶使用這個電話號碼', 1;

			--- email 同理（排除自己；不同分院可以相同）---
			IF @email IS NOT NULL AND EXISTS (
				SELECT 1
				FROM dbo.client WITH (UPDLOCK, HOLDLOCK)
				WHERE email = @email
				  AND clinic_visit = @clinic_visit
				  AND client_id <> @client_id
			)
				THROW 50611, N'同分院已有其他客戶使用這個 email', 1;

			UPDATE dbo.client
			SET client_name = @client_name,
				phone = @phone,
				email = @email,
				sex = @sex,
				birth_on = @birth_on,
				first_visit_on = @first_visit_on
			WHERE client_id = @client_id;
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH
END;
GO
