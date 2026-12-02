USE booking_sys;
GO

-- =====================================================================
-- V007：client_purchased 記錄購買與退費的操作者
--   購買紀錄只有兩個事件（購買、退費），各發生一次，且退費後不能恢復，
--   所以不另開 log 表，直接和事件時間放在同一列：
--     購買：purchased_at + purchased_operator
--     退費：refund_at    + refund_operator（+ 既有的 refund_reason）
--   操作者是「在系統上建立 / 退費的員工」（通常是櫃台），不是銷售人員，不用來算業績。
--   1. 新增欄位（先允許 NULL）
--   2. 回填既有紀錄
--   3. purchased_operator 改為 NOT NULL
--   4. FK 與 CHECK constraint
--   5. 索引
--   6. 欄位註解
--   不需重建 view / SP：目前沒有物件以 SELECT * 讀 client_purchased。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 新增欄位
-- ---------------------------------------------------------------------
IF COL_LENGTH(N'dbo.client_purchased', N'purchased_operator') IS NULL
	ALTER TABLE dbo.client_purchased ADD purchased_operator INT NULL;
IF COL_LENGTH(N'dbo.client_purchased', N'refund_operator') IS NULL
	ALTER TABLE dbo.client_purchased ADD refund_operator INT NULL;
GO

-- ---------------------------------------------------------------------
-- 2. 回填既有紀錄（只處理還沒有值的列，可重複執行）
--    過去的實際操作者已無從得知，一律以編號最小的管理員（position_id = 1）回填。
--    有資料要回填卻沒有管理員時直接中止，不要隨便指定一位員工。
-- ---------------------------------------------------------------------
DECLARE @admin INT = (
	SELECT MIN(employee_id) FROM dbo.employee WHERE position_id = 1
);

IF @admin IS NULL AND EXISTS (
	SELECT 1 FROM dbo.client_purchased
	WHERE purchased_operator IS NULL
	   OR (refund_at IS NOT NULL AND refund_operator IS NULL)
)
	THROW 50000, N'V007：有購買紀錄需要回填操作者，但找不到管理員（position_id = 1），請先建立管理員再執行', 1;

UPDATE dbo.client_purchased
SET purchased_operator = @admin
WHERE purchased_operator IS NULL;

UPDATE dbo.client_purchased
SET refund_operator = @admin
WHERE refund_at IS NOT NULL
  AND refund_operator IS NULL;
GO

-- ---------------------------------------------------------------------
-- 3. purchased_operator 一定有值，改為 NOT NULL（要在建立 FK、索引之前）
--    購買只能由員工建立（客戶角色只能讀資料）。
-- ---------------------------------------------------------------------
IF COLUMNPROPERTY(OBJECT_ID(N'dbo.client_purchased'), N'purchased_operator', 'AllowsNull') = 1
	ALTER TABLE dbo.client_purchased ALTER COLUMN purchased_operator INT NOT NULL;
GO

-- ---------------------------------------------------------------------
-- 4. FK 與 CHECK
--    退費時間與退費操作者同時有值或同時為 NULL。
-- ---------------------------------------------------------------------
IF OBJECT_ID(N'dbo.fk_client_purchased_employee_purchased_operator', N'F') IS NULL
	ALTER TABLE dbo.client_purchased ADD CONSTRAINT fk_client_purchased_employee_purchased_operator
		FOREIGN KEY (purchased_operator) REFERENCES dbo.employee(employee_id);

IF OBJECT_ID(N'dbo.fk_client_purchased_employee_refund_operator', N'F') IS NULL
	ALTER TABLE dbo.client_purchased ADD CONSTRAINT fk_client_purchased_employee_refund_operator
		FOREIGN KEY (refund_operator) REFERENCES dbo.employee(employee_id);

IF OBJECT_ID(N'dbo.ck_client_purchased_refund_operator', N'C') IS NULL
	ALTER TABLE dbo.client_purchased ADD CONSTRAINT ck_client_purchased_refund_operator CHECK (
		(refund_at IS NULL AND refund_operator IS NULL)
		OR (refund_at IS NOT NULL AND refund_operator IS NOT NULL)
	);
GO

-- ---------------------------------------------------------------------
-- 5. 索引（FK；同時服務「某員工建立 / 退費了哪些購買」）
-- ---------------------------------------------------------------------
IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_client_purchased_purchased_operator'
AND object_id = OBJECT_ID(N'dbo.client_purchased')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_client_purchased_purchased_operator
	ON dbo.client_purchased(purchased_operator);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_client_purchased_refund_operator'
AND object_id = OBJECT_ID(N'dbo.client_purchased')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_client_purchased_refund_operator
	ON dbo.client_purchased(refund_operator);
END;
GO

-- ---------------------------------------------------------------------
-- 6. 註解（MS_Description）：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (tbl SYSNAME NOT NULL, col SYSNAME NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
(N'client_purchased', N'purchased_operator', N'FK 在系統上建立這筆購買的員工（employee_id），不是銷售人員；V007 之前的紀錄以管理員回填'),
(N'client_purchased', N'refund_operator', N'FK 辦理退費的員工（employee_id），未退費為 NULL，與 refund_at 同時有值；V007 之前的紀錄以管理員回填');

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
