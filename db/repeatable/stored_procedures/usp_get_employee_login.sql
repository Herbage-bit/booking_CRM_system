USE booking_sys;
GO

-- 登入用：依帳號回傳在職員工的登入資料（含 password_hash），找到回 1 列、找不到回 0 列。
--   密碼比對由後端以 bcrypt 進行（SQL Server 沒有 bcrypt），明碼不進資料庫。
--   帳號不存在、已離職都回 0 列，不丟錯誤：對外一律是「帳號或密碼錯誤」，避免試出哪些帳號存在。
--   password_hash 不能放進任何 view（後端對 view 有 SELECT 權限，會一次撈出所有人的 hash）；
--   這支 SP 只開放 EXECUTE，一次只能查一個帳號。
--   只讀一列，不開 transaction、不加鎖。
CREATE OR ALTER PROCEDURE dbo.usp_get_employee_login
	@username NVARCHAR(50)
AS
BEGIN
	SET NOCOUNT ON;

	DECLARE
		@today DATE = CAST(SYSDATETIME() AS DATE);

	-- 空白帳號變成 NULL，WHERE username = NULL 不成立，回 0 列
	-- 定序不分大小寫（_CI_），Admin 與 admin 視為同一個帳號（uq_employee_username 也是）
	SET @username = NULLIF(TRIM(@username), N'');

	-- 在職的定義與其他 SP 的操作者檢查相同：到離職日當天才不能登入
	SELECT
		e.employee_id,
		e.employee_name,
		e.username,
		e.password_hash,
		e.position_id,
		e.clinic_id
	FROM dbo.employee AS e
	WHERE e.username = @username
	  AND (e.resigned_on IS NULL OR e.resigned_on > @today);
END;
GO
