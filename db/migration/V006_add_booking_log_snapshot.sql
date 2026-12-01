USE booking_sys;
GO

-- =====================================================================
-- V006：booking_log 加上預約快照與原因
--   原本 update 的舊值只以文字記在 note（例如「購買紀錄 12 → 14」、「治療師 3 → 5」），
--   只有編號、不能查詢，view 也只能 join 到預約「目前」的值，歷程會顯示錯的療程與治療師。
--   改成每筆 log 記下「操作完成後」這筆預約的狀態：
--     purchased_id / employee_id / started_at / ended_at
--   某次操作改了什麼 = 這一筆與同一預約的前一筆 log 比較（見 vw_booking_log_detail 的 prev_* 欄位）。
--   另加 reason：使用者輸入的原因（例如取消原因）；note 保留給系統產生的說明。
--   1. 新增欄位（先允許 NULL）
--   2. 回填既有紀錄
--   3. employee_id / started_at / ended_at 改為 NOT NULL
--   4. FK 與 CHECK constraint
--   5. 索引
--   6. 欄位註解
--   注意：套用後須重建 usp_create_booking、usp_booking_client、usp_reschedule_booking、
--         usp_change_booking_purchase、usp_change_status（寫入新欄位），以及 vw_booking_log_detail。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 新增欄位
-- ---------------------------------------------------------------------
IF COL_LENGTH(N'dbo.booking_log', N'purchased_id') IS NULL
	ALTER TABLE dbo.booking_log ADD purchased_id BIGINT NULL;
IF COL_LENGTH(N'dbo.booking_log', N'employee_id') IS NULL
	ALTER TABLE dbo.booking_log ADD employee_id INT NULL;
IF COL_LENGTH(N'dbo.booking_log', N'started_at') IS NULL
	ALTER TABLE dbo.booking_log ADD started_at DATETIME2(0) NULL;
IF COL_LENGTH(N'dbo.booking_log', N'ended_at') IS NULL
	ALTER TABLE dbo.booking_log ADD ended_at DATETIME2(0) NULL;
IF COL_LENGTH(N'dbo.booking_log', N'reason') IS NULL
	ALTER TABLE dbo.booking_log ADD reason NVARCHAR(200) NULL;
GO

-- ---------------------------------------------------------------------
-- 2. 回填既有紀錄（只處理還沒有快照的列，可重複執行）
--    過去的真實快照已無從得知，以套用當下 booking 的值近似；
--    唯一能確定的是 to_status = pending 時還沒有購買紀錄。
-- ---------------------------------------------------------------------
UPDATE bl
SET bl.purchased_id = CASE WHEN bl.to_status = N'pending' THEN NULL ELSE b.purchased_id END,
	bl.employee_id  = b.employee_id,
	bl.started_at   = b.started_at,
	bl.ended_at     = b.ended_at
FROM dbo.booking_log AS bl
JOIN dbo.booking AS b ON b.booking_id = bl.booking_id
WHERE bl.employee_id IS NULL;
GO

-- ---------------------------------------------------------------------
-- 3. 一定有值的欄位改為 NOT NULL（要在建立 FK、索引之前）
-- ---------------------------------------------------------------------
IF COLUMNPROPERTY(OBJECT_ID(N'dbo.booking_log'), N'employee_id', 'AllowsNull') = 1
	ALTER TABLE dbo.booking_log ALTER COLUMN employee_id INT NOT NULL;
IF COLUMNPROPERTY(OBJECT_ID(N'dbo.booking_log'), N'started_at', 'AllowsNull') = 1
	ALTER TABLE dbo.booking_log ALTER COLUMN started_at DATETIME2(0) NOT NULL;
IF COLUMNPROPERTY(OBJECT_ID(N'dbo.booking_log'), N'ended_at', 'AllowsNull') = 1
	ALTER TABLE dbo.booking_log ALTER COLUMN ended_at DATETIME2(0) NOT NULL;
GO

-- ---------------------------------------------------------------------
-- 4. FK 與 CHECK
--    購買紀錄與狀態的規則和 booking 相同：pending 沒有購買紀錄，
--    booked / completed / no_show 一定有；canceled 兩種都可能（從 pending 或 booked 取消）。
-- ---------------------------------------------------------------------
IF OBJECT_ID(N'dbo.fk_booking_log_client_purchased', N'F') IS NULL
	ALTER TABLE dbo.booking_log ADD CONSTRAINT fk_booking_log_client_purchased
		FOREIGN KEY (purchased_id) REFERENCES dbo.client_purchased(purchased_id);

IF OBJECT_ID(N'dbo.fk_booking_log_employee_coach', N'F') IS NULL
	ALTER TABLE dbo.booking_log ADD CONSTRAINT fk_booking_log_employee_coach
		FOREIGN KEY (employee_id) REFERENCES dbo.employee(employee_id);

IF OBJECT_ID(N'dbo.ck_booking_log_end_later_than_start', N'C') IS NULL
	ALTER TABLE dbo.booking_log ADD CONSTRAINT ck_booking_log_end_later_than_start
		CHECK (ended_at > started_at);

IF OBJECT_ID(N'dbo.ck_booking_log_status_purchased', N'C') IS NULL
	ALTER TABLE dbo.booking_log ADD CONSTRAINT ck_booking_log_status_purchased CHECK (
		(to_status = N'pending' AND purchased_id IS NULL)
		OR (to_status IN (N'booked', N'completed', N'no_show') AND purchased_id IS NOT NULL)
		OR to_status = N'canceled'
	);
GO

-- ---------------------------------------------------------------------
-- 5. 索引（FK；同時服務「某筆購買紀錄 / 某位治療師的異動歷程」）
-- ---------------------------------------------------------------------
IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_log_purchased_id'
AND object_id = OBJECT_ID(N'dbo.booking_log')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_log_purchased_id
	ON dbo.booking_log(purchased_id);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_log_employee_id'
AND object_id = OBJECT_ID(N'dbo.booking_log')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_log_employee_id
	ON dbo.booking_log(employee_id);
END;
GO

-- ---------------------------------------------------------------------
-- 6. 註解（MS_Description）：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (tbl SYSNAME NOT NULL, col SYSNAME NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
(N'booking_log', N'purchased_id', N'FK 操作完成後這筆預約的購買紀錄（快照），pending 時為 NULL'),
(N'booking_log', N'employee_id', N'FK 操作完成後這筆預約的上課治療師（快照）'),
(N'booking_log', N'started_at', N'操作完成後這筆預約的開始時間（快照）'),
(N'booking_log', N'ended_at', N'操作完成後這筆預約的結束時間（快照）'),
(N'booking_log', N'reason', N'使用者輸入的原因，例如取消原因、改時間原因'),
(N'booking_log', N'note', N'系統產生的說明，例如客戶取消後重新開放的時段編號');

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
