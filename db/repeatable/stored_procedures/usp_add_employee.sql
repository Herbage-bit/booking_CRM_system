USE booking_sys;
GO

-- 新增員工，只限在職的管理員（position_id = 1）操作。
-- 密碼由後端以 bcrypt 雜湊後傳入 @password_hash，SP 不經手明碼。
CREATE OR ALTER PROCEDURE dbo.usp_add_employee
	@employee_name NVARCHAR(20),
	@position_id INT,				-- 1 管理員、2 員工（3 是客戶，不可）
	@clinic_id INT,
	@username NVARCHAR(50),
	@password_hash NVARCHAR(255),	-- bcrypt 雜湊（$2a$ / $2b$ / $2y$ 開頭、60 字元）
	@sex NVARCHAR(10),
	@email NVARCHAR(254),			-- 必填，全系統不可重複（V012）
	@phone NVARCHAR(20),			-- 選填，不檢查重複（登入用 username）
	@birth_on DATE,
	@on_board_date DATE,
	@operator INT,
	@employee_id INT = NULL OUTPUT
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@today DATE = CAST(SYSDATETIME() AS DATE);

	-- 空白字串一律存成 NULL，再由下面的檢查擋下（phone 選填，存 NULL）
	SET @employee_name = NULLIF(TRIM(@employee_name), N'');
	SET @username = NULLIF(TRIM(@username), N'');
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
		THROW 51001, N'操作者不存在、已離職或不是管理員', 1;

	----檢查參數（不需查表，先擋）---
	IF @employee_name IS NULL
		THROW 51002, N'員工姓名不可空白', 1;

	IF @username IS NULL
		THROW 51003, N'登入帳號不可空白', 1;

	-- 只確認是 bcrypt 的格式，避免後端誤傳明碼；密碼強度由後端檢查
	IF @password_hash IS NULL
		OR LEN(@password_hash) <> 60
		OR @password_hash NOT LIKE N'$2[aby]$[0-9][0-9]$%'
		THROW 51004, N'密碼雜湊格式不正確', 1;

	IF @position_id IS NULL OR @position_id NOT IN (1, 2)
		THROW 51005, N'職位只能是管理員或員工', 1;

	IF @sex IS NULL OR @sex NOT IN (N'male', N'female', N'unknown')
		THROW 51006, N'性別需要是 male、female 或 unknown', 1;

	IF @birth_on IS NULL OR @birth_on > @today
		THROW 51007, N'出生日不可晚於今天', 1;

	IF @email IS NULL
		THROW 51008, N'email 不可空白', 1;

	-- 只擋明顯打錯的格式（要有 @ 與網域的點、不能有空白），與 50509 相同
	IF @email NOT LIKE N'_%@_%._%' OR @email LIKE N'% %'
		THROW 51009, N'email 格式不正確', 1;

	-- 到職日可以是未來（先建檔、之後才到職）
	IF @on_board_date IS NULL
		THROW 51010, N'到職日不可空白', 1;

	IF @on_board_date < @birth_on
		THROW 51011, N'到職日不可早於出生日', 1;

	----檢查分院---
	IF NOT EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_id)
		THROW 51012, N'分院不存在', 1;

	IF EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_id AND closed_on IS NOT NULL)
		THROW 51013, N'分院已停業', 1;

	BEGIN TRY
		BEGIN TRAN;
			-- 兩個唯一欄位各自在自己的唯一索引上加範圍鎖，避免兩個同時建檔的請求都通過檢查。
			-- HOLDLOCK 只鎖查詢到的範圍（這個帳號、這個 email），不是整張表，所以要分開鎖。
			-- 順序固定為 username → email，usp_update_employee 也要照這個順序，避免 deadlock。
			IF EXISTS (
				SELECT 1
				FROM dbo.employee WITH (UPDLOCK, HOLDLOCK)
				WHERE username = @username
			)
				THROW 51014, N'此登入帳號已存在', 1;

			IF EXISTS (
				SELECT 1
				FROM dbo.employee WITH (UPDLOCK, HOLDLOCK)
				WHERE email = @email
			)
				THROW 51015, N'已有其他員工使用這個 email', 1;

			INSERT INTO dbo.employee
				(employee_name, position_id, clinic_id, username, password_hash,
				 email, phone, sex, birth_on, on_board_date)
			VALUES
				(@employee_name, @position_id, @clinic_id, @username, @password_hash,
				 @email, @phone, @sex, @birth_on, @on_board_date);

			SET @employee_id = SCOPE_IDENTITY();
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH;
END;
GO
