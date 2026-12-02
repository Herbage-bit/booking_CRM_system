USE booking_sys;
GO

-- =====================================================================
-- V009：booking 記錄時段所在的分院
--   原本分院業績用治療師「目前」所屬的分院（employee.clinic_id）計算，
--   治療師轉調後，過去的業績會整批算到新分院。
--   改成在時段上記 clinic_id：開設或改派治療師時，以治療師當下所屬的分院寫入，之後轉調不影響。
--   治療師不會跨分院看診，所以 clinic_id 一律由 SP 從治療師帶入，不由外部傳入。
--   booking_log 也加 clinic_id 快照，與 V006 的 employee_id 等快照一致，歷程顯示當時的分院。
--   1. 新增欄位（先允許 NULL）
--   2. 回填既有紀錄
--   3. 改為 NOT NULL
--   4. FK
--   5. 索引
--   6. 欄位註解
--   注意：套用後須重建 usp_create_booking、usp_booking_client、usp_reschedule_booking、
--         usp_change_booking_purchase、usp_change_status（寫入新欄位），
--         以及 vw_booking_detail、vw_employee_performance_detail、vw_booking_log_detail。
--         重建前，舊版 SP 寫入 booking 會因 clinic_id NOT NULL 而失敗（515）。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 新增欄位
-- ---------------------------------------------------------------------
IF COL_LENGTH(N'dbo.booking', N'clinic_id') IS NULL
	ALTER TABLE dbo.booking ADD clinic_id INT NULL;
IF COL_LENGTH(N'dbo.booking_log', N'clinic_id') IS NULL
	ALTER TABLE dbo.booking_log ADD clinic_id INT NULL;
GO

-- ---------------------------------------------------------------------
-- 2. 回填既有紀錄（只處理還沒有值的列，可重複執行）
--    過去開設時段當下的分院已無從得知，以套用當下治療師所屬的分院近似。
--    booking_log 以這筆 log 快照的治療師（employee_id）回填。
-- ---------------------------------------------------------------------
UPDATE b
SET b.clinic_id = e.clinic_id
FROM dbo.booking AS b
JOIN dbo.employee AS e ON e.employee_id = b.employee_id
WHERE b.clinic_id IS NULL;

UPDATE bl
SET bl.clinic_id = e.clinic_id
FROM dbo.booking_log AS bl
JOIN dbo.employee AS e ON e.employee_id = bl.employee_id
WHERE bl.clinic_id IS NULL;
GO

-- ---------------------------------------------------------------------
-- 3. 一定有值，改為 NOT NULL（要在建立 FK、索引之前）
-- ---------------------------------------------------------------------
IF COLUMNPROPERTY(OBJECT_ID(N'dbo.booking'), N'clinic_id', 'AllowsNull') = 1
	ALTER TABLE dbo.booking ALTER COLUMN clinic_id INT NOT NULL;
IF COLUMNPROPERTY(OBJECT_ID(N'dbo.booking_log'), N'clinic_id', 'AllowsNull') = 1
	ALTER TABLE dbo.booking_log ALTER COLUMN clinic_id INT NOT NULL;
GO

-- ---------------------------------------------------------------------
-- 4. FK
-- ---------------------------------------------------------------------
IF OBJECT_ID(N'dbo.fk_booking_clinic', N'F') IS NULL
	ALTER TABLE dbo.booking ADD CONSTRAINT fk_booking_clinic
		FOREIGN KEY (clinic_id) REFERENCES dbo.clinic(clinic_id);

IF OBJECT_ID(N'dbo.fk_booking_log_clinic', N'F') IS NULL
	ALTER TABLE dbo.booking_log ADD CONSTRAINT fk_booking_log_clinic
		FOREIGN KEY (clinic_id) REFERENCES dbo.clinic(clinic_id);
GO

-- ---------------------------------------------------------------------
-- 5. 索引
--    booking：FK；同時服務「某分院某段期間的時段 / 業績」（WHERE clinic_id = ? AND started_at 區間）
--    booking_log：FK
-- ---------------------------------------------------------------------
IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_clinic_id_started_at'
AND object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_clinic_id_started_at
	ON dbo.booking(clinic_id, started_at);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_log_clinic_id'
AND object_id = OBJECT_ID(N'dbo.booking_log')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_log_clinic_id
	ON dbo.booking_log(clinic_id);
END;
GO

-- ---------------------------------------------------------------------
-- 6. 註解（MS_Description）：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (tbl SYSNAME NOT NULL, col SYSNAME NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
(N'booking', N'clinic_id', N'FK 時段所在的分院；開設或改派治療師時以治療師當下所屬的分院寫入，之後轉調不影響。業績依此歸屬分院。V009 之前的紀錄以套用當下治療師的分院回填'),
(N'booking_log', N'clinic_id', N'FK 操作完成後這筆預約所在的分院（快照）');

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
