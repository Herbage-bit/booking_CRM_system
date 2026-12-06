USE booking_sys;
GO

-- =====================================================================
-- V012: 新增客戶、員工email
-- 員工email全院不可重複，未來可能拿來當作google login，所以也要限制NOT NULL
-- 客戶email要求不大，目前沒有要讓客戶有帳號登入，所以允許是NULL
-- =====================================================================

-- 1. 新增欄位：員工先允許 NULL，舊資料才加得進去
IF COL_LENGTH(N'dbo.employee', N'email') IS NULL
    ALTER TABLE dbo.employee ADD email NVARCHAR(254) NULL;
IF COL_LENGTH(N'dbo.client', N'email') IS NULL
    ALTER TABLE dbo.client ADD email NVARCHAR(254) NULL;
GO

-- 2. 回填既有員工，再改成 NOT NULL（.invalid 是保留網域，保證寄不出去）
UPDATE dbo.employee
SET email = CONCAT(N'employee', employee_id, N'@placeholder.invalid')
WHERE email IS NULL;

IF COLUMNPROPERTY(OBJECT_ID(N'dbo.employee'), N'email', 'AllowsNull') = 1
    ALTER TABLE dbo.employee ALTER COLUMN email NVARCHAR(254) NOT NULL;
GO
-- 3. 唯一：員工全系統唯一；客戶同分院內唯一（filtered unique index，NULL 不受限）
IF OBJECT_ID(N'dbo.uq_employee_email', N'UQ') IS NULL
    ALTER TABLE dbo.employee ADD CONSTRAINT uq_employee_email UNIQUE (email);
-- 客戶email可填可不填，但填了相同分院不能重複
IF NOT EXISTS (SELECT 1 FROM sys.indexes
               WHERE name = N'uq_client_email_clinic_visit' AND object_id = OBJECT_ID(N'dbo.client'))
    CREATE UNIQUE NONCLUSTERED INDEX uq_client_email_clinic_visit
    ON dbo.client (email, clinic_visit)
    WHERE email IS NOT NULL;
GO


-- ---------------------------------------------------------------------
-- 4. 註解（MS_Description）：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (tbl SYSNAME NOT NULL, col SYSNAME NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
(N'employee', N'email', N'員工 email，不可為 NULL；全系統不可重複'),
(N'client',   N'email', N'客戶 email，可為 NULL；同分院內不可重複');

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