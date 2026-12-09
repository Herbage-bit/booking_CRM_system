USE booking_sys;
GO

-- 客戶在 LINE LIFF 綁定自己的 LINE 帳號：輸入電話 + 姓名，雙重比對找出本人在各分院的客戶資料，全部綁上同一個 line_id。
--   @line_id 由後端驗證 LINE ID token 後取得（userId），不是使用者輸入的值；這裡只檢查格式，擋掉明顯錯誤的值。
--   沒有 @operator：由客戶本人操作，不經員工，也不寫 booking，所以不寫 booking_log。
--   只綁營業中分院的資料（已停業的分院不能再預約）。
--   電話為 NULL 的客戶不會被比對到：同名同姓時只靠姓名分不出是誰。
--   全有或全無：任何一筆已綁其他 LINE、或這個 LINE 已綁給別人，就整筆擋下。
--   已經綁的是同一個 LINE 時不算錯誤；@bound_count 回傳綁定後屬於這個 LINE 的客戶資料筆數。
--   WITH EXECUTE AS OWNER：由 client_api 呼叫，dbo.client 有 RLS（db/repeatable/rls/rls_client.sql），
--   以 client_api 執行時只看得到已綁定自己 LINE 的列，綁定前一筆都查不到、51406 也檢查不到別人。
--   以擁有者（dbo）執行才看得到整張表。SP 內只有參數化的查詢，不會因此多開放其他權限。
CREATE OR ALTER PROCEDURE dbo.usp_bind_client_line
	@line_id NVARCHAR(50),
	@phone NVARCHAR(20),
	@client_name NVARCHAR(20),
	@bound_count INT = NULL OUTPUT
WITH EXECUTE AS OWNER
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	-- 與 usp_add_client 相同：去掉前後空白，空字串視為沒填
	SET @line_id = NULLIF(TRIM(@line_id), N'');
	SET @phone = NULLIF(TRIM(@phone), N'');
	SET @client_name = NULLIF(TRIM(@client_name), N'');

	-- LINE userId 固定是 U + 32 個十六進位字元
	IF @line_id IS NULL
	   OR LEN(@line_id) <> 33
	   OR @line_id NOT LIKE N'U' + REPLICATE(N'[0-9a-f]', 32)
		THROW 51401, N'LINE 帳號格式不正確', 1;

	IF @phone IS NULL
		THROW 51402, N'電話不可空白', 1;

	IF @client_name IS NULL
		THROW 51403, N'姓名不可空白', 1;

	-- 電話 + 姓名都相符、在營業中分院的客戶（本人在各分院的資料）
	DECLARE @tbl TABLE (client_id INT PRIMARY KEY, line_id NVARCHAR(50) NULL);

	BEGIN TRY
		BEGIN TRAN;
			-- 用電話找（經 uq_client_phone_clinic_visit 只鎖這支電話），再比對姓名
			INSERT @tbl (client_id, line_id)
			SELECT c.client_id, c.line_id
			FROM dbo.client AS c WITH (UPDLOCK, HOLDLOCK)
			JOIN dbo.clinic AS cc ON cc.clinic_id = c.clinic_visit
			WHERE c.phone = @phone
			  AND c.client_name = @client_name
			  AND cc.closed_on IS NULL;

			-- 電話不存在、姓名不符都回同一個訊息，避免試出哪些電話或姓名是客戶
			IF NOT EXISTS (SELECT 1 FROM @tbl)
				THROW 51404, N'查無符合的客戶資料，請確認電話與姓名，或洽櫃台', 1;

			-- 本人已綁其他 LINE：不覆蓋，請櫃台解除
			IF EXISTS (SELECT 1 FROM @tbl WHERE line_id <> @line_id AND line_id IS NOT NULL)
				THROW 51405, N'您已綁定過其他 LINE 帳號，請洽櫃台', 1;

			-- 這個 LINE 已綁在別人身上：電話是空的、電話不同或姓名不同，都不能證明是同一個人
			IF EXISTS (
				SELECT 1
				FROM dbo.client WITH (UPDLOCK, HOLDLOCK)
				WHERE line_id = @line_id
				  AND (client_name <> @client_name OR phone IS NULL OR phone <> @phone)
			)
				THROW 51406, N'此 LINE 帳號已被其他使用者綁定，請洽櫃台', 1;

			UPDATE c
			SET line_id = @line_id
			FROM dbo.client AS c
			JOIN @tbl AS t ON t.client_id = c.client_id
			WHERE c.line_id IS NULL;

			SET @bound_count = (SELECT COUNT(*) FROM @tbl);
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH;
END;
GO
