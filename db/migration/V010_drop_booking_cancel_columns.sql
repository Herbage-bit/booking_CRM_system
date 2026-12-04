USE booking_sys;
GO

-- =====================================================================
-- V010：客戶取消改為「同一列回到 pending」，移除 booking.canceled_at、canceled_by
--   V006 之後每筆 booking_log 都有快照，取消的時間、操作者、被取消的購買紀錄都查得到，
--   所以客戶取消不再「原列改 canceled + 新增一列 pending」，而是把同一列改回 pending
--   （清掉 purchased_id、booked_at），一個時段永遠只有一列。
--   取消時間改查 booking_log.acted_at；誰取消看 log：
--     客戶取消  → action = cancel、booked → pending（時段重新開放）
--     員工取消  → action = cancel、→ canceled（撤掉空時段，或取消已預約的時段，不重新開放）
--   客戶取消那筆 log 的 purchased_id 例外記「被取消的購買紀錄」，不是操作後的 NULL，
--   查某客戶的取消紀錄可以直接走 ix_booking_log_purchased_id。
--
--   1. 移除 booking 上引用 canceled_at / canceled_by 的 constraint
--   2. 移除欄位（連同欄位註解）
--   3. 改寫 ck_booking_log_status_purchased，允許客戶取消的 log 記被取消的購買紀錄
--   4. 更新欄位註解
--
--   V010 之前的客戶取消：原列仍是 canceled（保留 purchased_id），重新開放的時段是另一列；
--   log 的 to_status 是 canceled，要和員工取消區分只能看 note（「客戶取消；…」）。不回填。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 移除 constraint
-- ---------------------------------------------------------------------
DECLARE @ck SYSNAME;
DECLARE ck_cur CURSOR LOCAL FAST_FORWARD FOR
	SELECT name
	FROM sys.check_constraints
	WHERE parent_object_id = OBJECT_ID(N'dbo.booking')
	  AND name IN (
		N'ck_canceled_at_later_than_created_at',  -- V001
		N'ck_booking_status_cancel',              -- V001
		N'ck_booking_canceled_by',                -- V003
		N'ck_booking_status_canceled_by',         -- V003
		N'ck_booking_client_cancel_purchased'     -- V003
	  );
OPEN ck_cur;
FETCH NEXT FROM ck_cur INTO @ck;
WHILE @@FETCH_STATUS = 0
BEGIN
	EXEC (N'ALTER TABLE dbo.booking DROP CONSTRAINT ' + @ck);
	FETCH NEXT FROM ck_cur INTO @ck;
END;
CLOSE ck_cur;
DEALLOCATE ck_cur;
GO

-- ---------------------------------------------------------------------
-- 2. 移除欄位（先刪欄位註解）
-- ---------------------------------------------------------------------
IF COL_LENGTH(N'dbo.booking', N'canceled_at') IS NOT NULL
BEGIN
	IF EXISTS (
		SELECT 1 FROM sys.extended_properties
		WHERE major_id = OBJECT_ID(N'dbo.booking')
		  AND minor_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.booking'), N'canceled_at', 'ColumnId')
		  AND name = N'MS_Description'
	)
		EXEC sys.sp_dropextendedproperty
			@name = N'MS_Description',
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = N'booking',
			@level2type = N'COLUMN', @level2name = N'canceled_at';
	ALTER TABLE dbo.booking DROP COLUMN canceled_at;
END;

IF COL_LENGTH(N'dbo.booking', N'canceled_by') IS NOT NULL
BEGIN
	IF EXISTS (
		SELECT 1 FROM sys.extended_properties
		WHERE major_id = OBJECT_ID(N'dbo.booking')
		  AND minor_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.booking'), N'canceled_by', 'ColumnId')
		  AND name = N'MS_Description'
	)
		EXEC sys.sp_dropextendedproperty
			@name = N'MS_Description',
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = N'booking',
			@level2type = N'COLUMN', @level2name = N'canceled_by';
	ALTER TABLE dbo.booking DROP COLUMN canceled_by;
END;
GO

-- ---------------------------------------------------------------------
-- 3. booking_log 的購買紀錄規則
--    pending  → 沒有購買紀錄；例外：客戶取消（cancel、booked → pending）記被取消的購買紀錄
--    booked / completed / no_show → 一定有
--    canceled → 有沒有都可以（從 pending 或 booked 取消）
--    既有資料都符合（V010 之前沒有 cancel → pending 的 log），直接重建
-- ---------------------------------------------------------------------
IF OBJECT_ID(N'dbo.ck_booking_log_status_purchased', N'C') IS NOT NULL
	ALTER TABLE dbo.booking_log DROP CONSTRAINT ck_booking_log_status_purchased;

ALTER TABLE dbo.booking_log ADD CONSTRAINT ck_booking_log_status_purchased CHECK (
	(to_status = N'pending' AND action <> N'cancel' AND purchased_id IS NULL)
	OR (to_status = N'pending' AND action = N'cancel' AND from_status = N'booked' AND purchased_id IS NOT NULL)
	OR (to_status IN (N'booked', N'completed', N'no_show') AND purchased_id IS NOT NULL)
	OR to_status = N'canceled'
);
GO

-- ---------------------------------------------------------------------
-- 4. 欄位註解：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (tbl SYSNAME NOT NULL, col SYSNAME NOT NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
(N'booking', N'purchased_id', N'FK 從購買紀錄找是誰預約、還有沒有課；pending 時為 NULL，預約後才寫入；客戶取消時清為 NULL（時段重新開放，被取消的購買紀錄記在 booking_log）；員工取消已預約的時段時保留'),
(N'booking', N'booked_at',    N'目前這位客戶的預約時間，有購買紀錄時才有值，不可早於 created_at；客戶取消時清為 NULL'),
(N'booking', N'status',       N'課程狀態：pending 開放預約 / booked 已預約 / completed 已報到完課 / canceled 員工取消（客戶取消會回到 pending）/ no_show 爽約'),
(N'booking_log', N'purchased_id', N'FK 操作完成後這筆預約的購買紀錄（快照），pending 時為 NULL；例外：客戶取消（cancel、booked → pending）記被取消的購買紀錄'),
(N'booking_log', N'note',     N'系統產生的說明，例如客戶取消後時段重新開放');

DECLARE @tbl SYSNAME, @col SYSNAME, @txt NVARCHAR(500);

DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
	SELECT tbl, col, txt FROM @desc;
OPEN cur;
FETCH NEXT FROM cur INTO @tbl, @col, @txt;
WHILE @@FETCH_STATUS = 0
BEGIN
	IF EXISTS (
		SELECT 1
		FROM sys.extended_properties
		WHERE major_id = OBJECT_ID(N'dbo.' + @tbl)
		  AND minor_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.' + @tbl), @col, 'ColumnId')
		  AND name = N'MS_Description'
	)
		EXEC sys.sp_updateextendedproperty
			@name = N'MS_Description', @value = @txt,
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = @tbl,
			@level2type = N'COLUMN', @level2name = @col;
	ELSE
		EXEC sys.sp_addextendedproperty
			@name = N'MS_Description', @value = @txt,
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = @tbl,
			@level2type = N'COLUMN', @level2name = @col;
	FETCH NEXT FROM cur INTO @tbl, @col, @txt;
END;
CLOSE cur;
DEALLOCATE cur;
GO
