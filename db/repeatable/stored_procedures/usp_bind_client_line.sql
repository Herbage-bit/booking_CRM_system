USE booking_sys;
GO

-- 客戶在 LINE LIFF 綁定自己的 LINE 帳號：輸入電話 + 姓名，雙重比對找出本人在各分院的客戶資料，全部綁上同一個 line_id。
--   @line_id 由後端驗證 LINE ID token 後取得（userId），不是使用者輸入的值；這裡只檢查格式，擋掉明顯錯誤的值。
--   沒有 @operator：由客戶本人操作，不經員工，也不寫 booking，所以不寫 booking_log。
--   只綁營業中分院的資料（已停業的分院不能再預約，綁了也用不到）。
--   電話為 NULL 的客戶不會被比對到：同名同姓時只靠姓名分不出是誰，這類客戶要先請櫃台補上電話。
--   電話不存在與姓名不符回同一個錯誤，避免被用來試出哪些電話是客戶。
--   全有或全無：任何一筆已綁其他 LINE、或這個 LINE 已綁給別人，就整筆擋下，不會只綁一部分。
--   已經綁的是同一個 LINE 時不算錯誤（重複送出、或之後多了新分院的資料再綁一次）。
--   @bound_count 回傳綁定後屬於這個 LINE 的客戶資料筆數（包含原本就綁好的）。
CREATE OR ALTER PROCEDURE dbo.usp_bind_client_line
	@line_id NVARCHAR(50),
	@phone NVARCHAR(20),
	@client_name NVARCHAR(20),
	@bound_count INT = NULL OUTPUT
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

	DECLARE @matched TABLE (client_id INT PRIMARY KEY, line_id NVARCHAR(50) NULL);

	BEGIN TRY
		BEGIN TRAN;
			-- 經 uq_client_phone_clinic_visit 鎖住這支電話的範圍，避免同時有人改這些客戶的綁定
			INSERT @matched (client_id, line_id)
			SELECT cl.client_id, cl.line_id
			FROM dbo.client AS cl WITH (UPDLOCK, HOLDLOCK)
			JOIN dbo.clinic AS cn
			  ON cn.clinic_id = cl.clinic_visit
			WHERE cl.phone = @phone
			  AND cl.client_name = @client_name
			  AND cn.closed_on IS NULL;

			IF NOT EXISTS (SELECT 1 FROM @matched)
				THROW 51404, N'查無符合的客戶資料，請確認電話與姓名，或洽櫃台', 1;

			-- 本人已綁其他 LINE：不覆蓋，避免知道電話與姓名的人搶走綁定；換 LINE 帳號要請櫃台解除
			IF EXISTS (SELECT 1 FROM @matched WHERE line_id IS NOT NULL AND line_id <> @line_id)
				THROW 51405, N'這位客戶已綁定其他 LINE 帳號，請洽櫃台', 1;

			-- 這個 LINE 已綁給其他人（電話或姓名不同）：一個 LINE 帳號只屬於一個人。
			-- phone 為 NULL 時 phone = @phone 是 UNKNOWN，NOT 之後仍是 UNKNOWN 會漏掉，所以先轉成空字串
			-- 經 uq_client_line_id_clinic_visit 鎖住這個 line_id 的範圍，避免兩人同時綁同一個 LINE
			IF EXISTS (
				SELECT 1
				FROM dbo.client WITH (UPDLOCK, HOLDLOCK)
				WHERE line_id = @line_id
				  AND NOT (ISNULL(phone, N'') = @phone AND client_name = @client_name)
			)
				THROW 51406, N'這個 LINE 帳號已綁定其他客戶，請洽櫃台', 1;

			UPDATE cl
			SET line_id = @line_id
			FROM dbo.client AS cl
			JOIN @matched AS m
			  ON m.client_id = cl.client_id
			WHERE cl.line_id IS NULL;

			SET @bound_count = (SELECT COUNT(*) FROM @matched);
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH
END;
GO
