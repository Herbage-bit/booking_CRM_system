USE booking_sys;
GO

-- 設定員工密碼：管理員重設任何員工的密碼，或員工修改自己的密碼。
-- 密碼由後端以 bcrypt 雜湊後傳入 @password_hash，SP 不經手明碼。
-- 員工修改自己的密碼時，「舊密碼是否正確」由後端以 bcrypt 比對（SQL Server 沒有 bcrypt），
-- 比對通過才呼叫這支 SP；管理員重設時不需要舊密碼。
CREATE OR ALTER PROCEDURE dbo.usp_set_employee_password
	@employee_id INT,
	@password_hash NVARCHAR(255),	-- bcrypt 雜湊（$2a$ / $2b$ / $2y$ 開頭、60 字元）
	@operator INT
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@today DATE = CAST(SYSDATETIME() AS DATE);

	----檢查操作者：在職，且是管理員或本人---
	-- 與其他 SP 相同，到離職日當天才失去操作權限
	IF NOT EXISTS (
		SELECT 1
		FROM dbo.employee
		WHERE employee_id = @operator
		  AND (resigned_on IS NULL OR resigned_on > @today)
		  AND (position_id = 1 OR employee_id = @employee_id)
	)
		THROW 51201, N'操作者不存在、已離職，或不是管理員也不是本人', 1;

	----檢查參數（不需查表，先擋）---
	-- 只確認是 bcrypt 的格式，避免後端誤傳明碼；密碼強度由後端檢查（與 51004 相同）
	IF @password_hash IS NULL
		OR LEN(@password_hash) <> 60
		OR @password_hash NOT LIKE N'$2[aby]$[0-9][0-9]$%'
		THROW 51202, N'密碼雜湊格式不正確', 1;

	BEGIN TRY
		BEGIN TRAN;
			-- 已離職的員工也可以重設（登入時另外擋離職，見 usp_get_employee_login）
			UPDATE dbo.employee
			SET password_hash = @password_hash
			WHERE employee_id = @employee_id;

			IF @@ROWCOUNT = 0
				THROW 51203, N'員工不存在', 1;
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH
END;
GO
