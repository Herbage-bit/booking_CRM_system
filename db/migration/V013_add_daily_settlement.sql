USE booking_sys;
GO

-- =====================================================================
-- V013：每日結帳（daily_settlement）
--   櫃台每天核對一次當天的收款：系統金額 = 當天購買 − 當天退費（與 vw_revenue_detail 同一套規則），
--   確認無誤或填入短少的金額。一間分院一天只結帳一次，結過不能改。
--   分院是客戶的所屬分院（購買與退費都歸在這裡，同營收）。
--   1. 建立表格
--   2. 索引
--   3. 註解
--   寫入只透過 usp_settle_daily；讀取透過 vw_daily_settlement_details。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 建立表格
--    結帳通常只有一筆一天一間分院，資料量小，主鍵用 INT。
--    short_amount：0 = 金額無誤；> 0 = 實收比系統金額少了多少。
--    settled_on 不可晚於結帳當天（不能先結未來的帳）。
-- ---------------------------------------------------------------------
IF OBJECT_ID(N'dbo.daily_settlement', N'U') IS NULL
BEGIN
	CREATE TABLE dbo.daily_settlement (
		settlement_id INT IDENTITY(1,1) NOT NULL,
		clinic_id INT NOT NULL,
		settled_on DATE NOT NULL,
		expected_amount DECIMAL(12,2) NOT NULL,
		short_amount DECIMAL(12,2) NOT NULL CONSTRAINT df_daily_settlement_short_amount DEFAULT (0),
		settled_at DATETIME2(3) NOT NULL,
		settled_operator INT NOT NULL,
		CONSTRAINT pk_daily_settlement PRIMARY KEY (settlement_id),
		CONSTRAINT fk_daily_settlement_clinic FOREIGN KEY (clinic_id) REFERENCES dbo.clinic(clinic_id),
		CONSTRAINT fk_daily_settlement_employee FOREIGN KEY (settled_operator) REFERENCES dbo.employee(employee_id),
		CONSTRAINT uq_daily_settlement_clinic_id_settled_on UNIQUE (clinic_id, settled_on),
		CONSTRAINT ck_daily_settlement_short_amount CHECK (short_amount >= 0),
		CONSTRAINT ck_daily_settlement_settled_on CHECK (settled_on <= CAST(settled_at AS DATE))
	);
END;
GO

-- ---------------------------------------------------------------------
-- 2. 索引（FK）
--    clinic_id 已由 uq_daily_settlement_clinic_id_settled_on 的第一欄涵蓋。
-- ---------------------------------------------------------------------
IF NOT EXISTS (
	SELECT 1
	FROM sys.indexes
	WHERE name = N'ix_daily_settlement_settled_operator'
	  AND object_id = OBJECT_ID(N'dbo.daily_settlement')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_daily_settlement_settled_operator
	ON dbo.daily_settlement(settled_operator);
END;
GO

-- ---------------------------------------------------------------------
-- 3. 註解（MS_Description）：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (tbl SYSNAME NOT NULL, col SYSNAME NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
(N'daily_settlement', NULL, N'每日結帳：各分院每天核對一次收款（當天購買 − 當天退費），一間分院一天一筆，結過不能改'),
(N'daily_settlement', N'settlement_id', N'PK 結帳編號'),
(N'daily_settlement', N'clinic_id', N'FK 分院（客戶的所屬分院，同營收的歸屬）'),
(N'daily_settlement', N'settled_on', N'結帳的營業日，不可晚於結帳當天'),
(N'daily_settlement', N'expected_amount', N'結帳當下的系統金額：settled_on 當天的購買售價合計 − 退費合計（vw_revenue_detail），由 SP 計算'),
(N'daily_settlement', N'short_amount', N'短少金額：0 = 金額無誤，> 0 = 實收比系統金額少了多少'),
(N'daily_settlement', N'settled_at', N'結帳時間'),
(N'daily_settlement', N'settled_operator', N'FK 結帳的員工（employee_id）');

DECLARE @tbl SYSNAME, @col SYSNAME, @txt NVARCHAR(500), @l2type VARCHAR(128), @minor INT;

DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
	SELECT tbl, col, txt FROM @desc;
OPEN cur;
FETCH NEXT FROM cur INTO @tbl, @col, @txt;
WHILE @@FETCH_STATUS = 0
BEGIN
	SET @l2type = CASE WHEN @col IS NULL THEN NULL ELSE 'COLUMN' END;
	SET @minor = CASE WHEN @col IS NULL THEN 0 ELSE COLUMNPROPERTY(OBJECT_ID(N'dbo.' + @tbl), @col, 'ColumnId') END;

	IF EXISTS (
		SELECT 1
		FROM sys.extended_properties
		WHERE major_id = OBJECT_ID(N'dbo.' + @tbl)
		  AND minor_id = @minor
		  AND name = N'MS_Description'
	)
	BEGIN
		EXEC sys.sp_updateextendedproperty
			@name = N'MS_Description', @value = @txt,
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = @tbl,
			@level2type = @l2type,   @level2name = @col;
	END
	ELSE
	BEGIN
		EXEC sys.sp_addextendedproperty
			@name = N'MS_Description', @value = @txt,
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = @tbl,
			@level2type = @l2type,   @level2name = @col;
	END;
	FETCH NEXT FROM cur INTO @tbl, @col, @txt;
END;
CLOSE cur;
DEALLOCATE cur;
GO
