USE booking_sys;
GO

/*	每日結帳：核對某間分院某一天的收款，一間分院一天只能結一次，結過不能改。
	系統金額 = 當天購買售價合計 − 當天退費合計，由這支 SP 從 vw_revenue_detail 計算（不由外部傳入），
	規則與分院營收相同：分院是客戶的所屬分院，以發生時間 occurred_at 歸日。
	@short_amount：0 = 金額無誤；> 0 = 實收比系統金額少了多少。
	檢查：
	1. 操作者在職
	2. 分院存在（已停業的分院也可以補結停業前的帳）
	3. 結帳日不可晚於今天
	4. 短少金額不可為 NULL 或負數
	5. 這間分院這一天還沒結帳過
	結帳後當天如果又有購買或退費，不會改動這筆結帳；系統金額記的是結帳當下的金額。
*/
CREATE OR ALTER PROCEDURE dbo.usp_settle_daily
	@clinic_id INT,
	@settled_on DATE,
	@short_amount DECIMAL(12,2),
	@operator INT,
	@settlement_id INT = NULL OUTPUT
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@now DATETIME2(3) = SYSDATETIME(),
		@expected_amount DECIMAL(12,2);

	--- 操作者檢查 ---
	IF NOT EXISTS (SELECT 1 FROM dbo.employee WHERE employee_id = @operator AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE)))
		THROW 51301, N'操作者不存在或是已離職', 1;

	IF NOT EXISTS (SELECT 1 FROM dbo.clinic WHERE clinic_id = @clinic_id)
		THROW 51302, N'分院不存在', 1;

	IF @settled_on IS NULL OR @settled_on > CAST(@now AS DATE)
		THROW 51303, N'不能結算今天以後的帳', 1;

	IF @short_amount IS NULL OR @short_amount < 0
		THROW 51304, N'短少金額不可小於 0', 1;

	BEGIN TRY
		BEGIN TRAN;
			--- 同一分院同一天只結一次：UPDLOCK + HOLDLOCK 鎖住這個 (clinic_id, settled_on) 範圍，
			--- 兩個人同時按下時，後到的會等前一筆寫完、再被擋下（不會撞到 unique constraint 的英文錯誤）
			IF EXISTS (
				SELECT 1
				FROM dbo.daily_settlement WITH (UPDLOCK, HOLDLOCK)
				WHERE clinic_id = @clinic_id AND settled_on = @settled_on
			)
				THROW 51305, N'這一天已經結過帳了', 1;

			--- 系統金額：購買（正數）＋退費（負數），規則唯一定義在 vw_revenue_detail ---
			SELECT @expected_amount = COALESCE(SUM(amount), 0)
			FROM dbo.vw_revenue_detail
			WHERE clinic_id = @clinic_id
			  AND occurred_at >= @settled_on
			  AND occurred_at < DATEADD(DAY, 1, CAST(@settled_on AS DATETIME2(3)));

			INSERT INTO dbo.daily_settlement
				(clinic_id, settled_on, expected_amount, short_amount, settled_at, settled_operator)
			VALUES
				(@clinic_id, @settled_on, @expected_amount, @short_amount, @now, @operator);

			SET @settlement_id = SCOPE_IDENTITY();
		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH;
END;
GO
