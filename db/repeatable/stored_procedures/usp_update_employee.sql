USE booking_sys;
GO

-- 修改員工資料、轉調分院、登記離職日，只限在職的管理員（position_id = 1）操作。
-- 整筆覆蓋：每個欄位都要傳目前的值，NULL 不代表「不改」：
--   @resigned_on 傳 NULL = 撤銷離職；@phone 傳 NULL 或空白 = 清掉電話。
-- 不改 username（登入帳號）與密碼（另由 usp_set_employee_password 處理）。
-- 轉調分院只影響之後新開的時段，已開的時段分院不變（booking.clinic_id）。
CREATE OR ALTER PROCEDURE dbo.usp_update_employee
	@employee_id INT,
	@employee_name NVARCHAR(20),
	@clinic_id INT,
	@position_id INT,			-- 1 管理員、2 員工
	@email NVARCHAR(254),		-- 必填，全系統不可重複
	@sex NVARCHAR(10),
	@phone NVARCHAR(20),		-- 選填
	@birth_on DATE,
	@on_board_date DATE,
	@operator INT,
	@resigned_on DATE			-- NULL = 在職；可以是未來（預先登記）
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@today DATE = CAST(SYSDATETIME() AS DATE),
		@current_clinic_id INT;

	-- 空白字串一律存成 NULL，再由下面的檢查擋下（phone 選填，存 NULL）
	SET @employee_name = NULLIF(TRIM(@employee_name), N'');
	SET @email = NULLIF(TRIM(@email), N'');
	SET @phone = NULLIF(TRIM(@phone), N'');

	----檢查操作者：在職的管理員---
	-- 與其他 SP 相同，到離職日當天才失去操作權限
	IF NOT EXISTS (
		SELECT 1
		FROM dbo.employee
		WHERE employee_id = @operator
		  AND position_id = 1
		  AND (resigned_on IS NULL OR resigned_on > @today)
	)
		THROW 51101, N'操作者不存在、已離職或不是管理員', 1;

	----檢查參數（不需查表，先擋）---
	IF @employee_name IS NULL
		THROW 51102, N'員工姓名不可空白', 1;

	IF @position_id IS NULL OR @position_id NOT IN (1, 2)
		THROW 51103, N'職位只能是管理員或員工', 1;

	IF @sex IS NULL OR @sex NOT IN (N'male', N'female', N'unknown')
		THROW 51104, N'性別需要是 male、female 或 unknown', 1;

	IF @birth_on IS NULL OR @birth_on > @today
		THROW 51105, N'出生日不可晚於今天', 1;

	IF @email IS NULL
		THROW 51106, N'email 不可空白', 1;

	-- 只擋明顯打錯的格式（要有 @ 與網域的點、不能有空白），與 50509 相同
	IF @email NOT LIKE N'_%@_%._%' OR @email LIKE N'% %'
		THROW 51107, N'email 格式不正確', 1;

	-- 到職日可以是未來（先建檔、之後才到職）
	IF @on_board_date IS NULL
		THROW 51108, N'到職日不可空白', 1;

	IF @on_board_date < @birth_on
		THROW 51109, N'到職日不可早於出生日', 1;

	-- 與 ck_employee_resign_on_later_than_onboard 相同，先擋以回傳中文訊息
	IF @resigned_on < @on_board_date
		THROW 51110, N'離職日不可早於到職日', 1;

	----檢查分院存在（停業只在轉院時檢查，見 transaction 內）---
	IF NOT EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_id)
		THROW 51111, N'分院不存在', 1;

	BEGIN TRY
		BEGIN TRAN;
			--- 鎖住這位員工，同時讀出目前的分院 ---
			-- 已登記離職的員工也可以改（修正或撤銷離職日）
			SELECT @current_clinic_id = clinic_id
			FROM dbo.employee WITH (UPDLOCK)
			WHERE employee_id = @employee_id;

			IF @current_clinic_id IS NULL
				THROW 51112, N'員工不存在', 1;

			--- 只有轉到別的分院才檢查停業 ---
			-- 整筆覆蓋時 @clinic_id 一定會傳；留在原分院（即使已停業）仍可修改其他資料、登記離職
			IF @clinic_id <> @current_clinic_id
			   AND EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_id AND closed_on IS NOT NULL)
				THROW 51113, N'不可轉到已停業的分院', 1;

			--- email 全系統不可重複（排除自己）---
			-- 經 uq_employee_email 只鎖這個 email 的範圍；不改 username，所以不需要鎖 username
			IF EXISTS (
				SELECT 1
				FROM dbo.employee WITH (UPDLOCK, HOLDLOCK)
				WHERE email = @email
				  AND employee_id <> @employee_id
			)
				THROW 51114, N'已有其他員工使用這個 email', 1;

			--- 離職日（含）之後不可以還有已預約的時段 ---
			-- 與 50110 相同以 started_at 判斷；DATE 與 DATETIME2 比較時視為當天 00:00，所以包含離職日當天。
			-- UPDLOCK, HOLDLOCK 經 ix_booking_employee_id_started_at 鎖住「這位治療師、離職日之後」的範圍，
			-- 擋住同時進來的 usp_booking_client：它讀員工只拿 S 鎖，跟這裡員工那一列的 U 鎖相容，
			-- 不加這個鎖的話，它會讀到舊的離職日而預約成功。
			-- 鎖的順序：employee → booking；usp_booking_client 是 booking → employee（只讀），不會互相等待。
			-- 空的 pending 時段不擋：離職日之後的時段已經不能預約（50110）。
			IF @resigned_on IS NOT NULL AND EXISTS (
				SELECT 1
				FROM dbo.booking WITH (UPDLOCK, HOLDLOCK)
				WHERE employee_id = @employee_id
				  AND started_at >= @resigned_on
				  AND status = N'booked'
			)
				THROW 51115, N'離職日（含）之後還有已預約的時段，請先改派或取消', 1;

			UPDATE dbo.employee
			SET employee_name = @employee_name,
				position_id = @position_id,
				clinic_id = @clinic_id,
				email = @email,
				phone = @phone,
				sex = @sex,
				birth_on = @birth_on,
				on_board_date = @on_board_date,
				resigned_on = @resigned_on
			WHERE employee_id = @employee_id;
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH
END;
GO
