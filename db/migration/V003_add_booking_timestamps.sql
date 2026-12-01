USE booking_sys;
GO

-- =====================================================================
-- V003：booking 新增預約時間、完課時間、取消者
--   1. 新增欄位 booked_at / completed_at / canceled_by
--   2. 放寬 ck_booking_status_purchased：canceled 時 purchased_id 可為 NULL
--      （治療師可取消尚未被預約的 pending 時段）
--   3. 新增對應的 CHECK constraint
--   4. 補上 MS_Description
-- 欄位與 constraint 分在不同批次（GO），因為同一批次內無法引用剛新增的欄位
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 新增欄位
-- ---------------------------------------------------------------------
IF COL_LENGTH(N'dbo.booking', N'booked_at') IS NULL
BEGIN
	ALTER TABLE dbo.booking ADD booked_at DATETIME2(3) NULL;
END;

IF COL_LENGTH(N'dbo.booking', N'completed_at') IS NULL
BEGIN
	ALTER TABLE dbo.booking ADD completed_at DATETIME2(3) NULL;
END;

IF COL_LENGTH(N'dbo.booking', N'canceled_by') IS NULL
BEGIN
	ALTER TABLE dbo.booking ADD canceled_by NVARCHAR(10) NULL;
END;
GO

-- ---------------------------------------------------------------------
-- 2. 既有資料回填（新 constraint 上線前必須先讓舊資料符合規則）
--    舊資料沒有真實時間，以下為近似值：
--    booked_at    ← created_at（時段建立時間）
--    completed_at ← ended_at（課程結束時間）
--    canceled_by  ← 有購買紀錄視為客戶取消，沒有則視為治療師取消
-- ---------------------------------------------------------------------
UPDATE dbo.booking
SET booked_at = created_at
WHERE purchased_id IS NOT NULL
  AND booked_at IS NULL;

UPDATE dbo.booking
SET completed_at = CASE WHEN ended_at > booked_at THEN ended_at ELSE booked_at END
WHERE status = N'completed'
  AND completed_at IS NULL;

UPDATE dbo.booking
SET canceled_by = CASE WHEN purchased_id IS NOT NULL THEN N'client' ELSE N'employee' END
WHERE status = N'canceled'
  AND canceled_by IS NULL;
GO

-- ---------------------------------------------------------------------
-- 3. 改寫 ck_booking_status_purchased
--    pending  → 一定沒有購買紀錄
--    canceled → 有沒有都可以（治療師可取消沒人預約的時段）
--    其他狀態 → 一定有購買紀錄
-- ---------------------------------------------------------------------
IF EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_status_purchased'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking DROP CONSTRAINT ck_booking_status_purchased;
END;

ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_status_purchased CHECK (
	(status = N'pending' AND purchased_id IS NULL)
	OR (status = N'canceled')
	OR (status NOT IN (N'pending', N'canceled') AND purchased_id IS NOT NULL)
);
GO

-- ---------------------------------------------------------------------
-- 4. 新增 constraint
-- ---------------------------------------------------------------------

-- 有綁購買紀錄 ⇔ 有預約時間（booked 之後變成 completed / canceled / no_show 仍保留）
IF NOT EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_purchased_booked_at'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_purchased_booked_at CHECK (
		(purchased_id IS NULL AND booked_at IS NULL)
		OR (purchased_id IS NOT NULL AND booked_at IS NOT NULL)
	);
END;

-- completed ⇔ 有完課時間
IF NOT EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_status_completed'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_status_completed CHECK (
		(status = N'completed' AND completed_at IS NOT NULL)
		OR (status <> N'completed' AND completed_at IS NULL)
	);
END;

-- 取消者只能是客戶或治療師
IF NOT EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_canceled_by'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_canceled_by CHECK (
		canceled_by IN (N'client', N'employee')
	);
END;

-- canceled ⇔ 有取消者
IF NOT EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_status_canceled_by'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_status_canceled_by CHECK (
		(status = N'canceled' AND canceled_by IS NOT NULL)
		OR (status <> N'canceled' AND canceled_by IS NULL)
	);
END;

-- 客戶取消的一定是已被預約的時段（沒人預約的時段只會是治療師取消）
IF NOT EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_client_cancel_purchased'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_client_cancel_purchased CHECK (
		canceled_by <> N'client' OR purchased_id IS NOT NULL
	);
END;

IF NOT EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_booked_at_later_than_created_at'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_booked_at_later_than_created_at CHECK (
		booked_at >= created_at
	);
END;

IF NOT EXISTS (
SELECT 1
FROM sys.check_constraints
WHERE name = N'ck_booking_completed_at_later_than_booked_at'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking ADD CONSTRAINT ck_booking_completed_at_later_than_booked_at CHECK (
		completed_at >= booked_at
	);
END;
GO

-- ---------------------------------------------------------------------
-- 5. 欄位註解（MS_Description）：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (col SYSNAME NOT NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (col, txt) VALUES
(N'purchased_id', N'FK 從購買紀錄找是誰預約、還有沒有課；pending 時為 NULL，預約後才寫入；治療師取消沒人預約的時段時也為 NULL'),
(N'booked_at',    N'客戶預約時間，有購買紀錄時才有值，不可早於 created_at'),
(N'completed_at', N'完課時間，僅 completed 狀態才有值，不可早於 booked_at'),
(N'canceled_by',  N'取消者：client 客戶取消 / employee 治療師取消，僅 canceled 狀態才有值');

DECLARE @col SYSNAME, @txt NVARCHAR(500);

DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
    SELECT col, txt FROM @desc;
OPEN cur;
FETCH NEXT FROM cur INTO @col, @txt;
WHILE @@FETCH_STATUS = 0
BEGIN
    IF EXISTS (
        SELECT 1
        FROM sys.extended_properties
        WHERE major_id = OBJECT_ID(N'dbo.booking')
          AND minor_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.booking'), @col, 'ColumnId')
          AND name = N'MS_Description'
    )
    BEGIN
        EXEC sys.sp_updateextendedproperty
            @name = N'MS_Description', @value = @txt,
            @level0type = N'SCHEMA', @level0name = N'dbo',
            @level1type = N'TABLE',  @level1name = N'booking',
            @level2type = N'COLUMN', @level2name = @col;
    END
    ELSE
    BEGIN
        EXEC sys.sp_addextendedproperty
            @name = N'MS_Description', @value = @txt,
            @level0type = N'SCHEMA', @level0name = N'dbo',
            @level1type = N'TABLE',  @level1name = N'booking',
            @level2type = N'COLUMN', @level2name = @col;
    END;
    FETCH NEXT FROM cur INTO @col, @txt;
END;
CLOSE cur;
DEALLOCATE cur;
GO
