USE booking_sys;
GO

-- =====================================================================
-- V004：新增 booking_log（預約操作紀錄）
--   員工可互相代約後，booking.operator 只記得「開時段的人」，
--   之後誰約課、取消、報到都追不到，因此每次寫入 booking 時
--   由 SP 在同一個 transaction 內寫一筆 booking_log。
--   1. 建立 booking_log
--   2. 建立索引
--   3. 回填既有 booking 的操作紀錄
--   4. 表格與欄位註解；booking.operator 註解改為「建立者」
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 建立 booking_log
--    actor_type：
--      employee → 員工操作，operator 必填
--      client   → 客戶自行操作（未來 LINE 約課），operator 為 NULL
--      system   → 系統排程或 migration 回填，operator 為 NULL
-- ---------------------------------------------------------------------
IF OBJECT_ID(N'dbo.booking_log', N'U') IS NULL
BEGIN
	CREATE TABLE dbo.booking_log(
	log_id BIGINT IDENTITY(1,1) NOT NULL,
	booking_id BIGINT NOT NULL,
	action NVARCHAR(20) NOT NULL,
	from_status NVARCHAR(20) NULL,
	to_status NVARCHAR(20) NOT NULL,
	actor_type NVARCHAR(10) NOT NULL,
	operator INT NULL,
	acted_at DATETIME2(3) NOT NULL CONSTRAINT df_booking_log_acted_at DEFAULT CAST(SYSDATETIME() AS DATETIME2(3)),
	note NVARCHAR(200) NULL,
	CONSTRAINT pk_booking_log PRIMARY KEY CLUSTERED (log_id),
	CONSTRAINT fk_booking_log_booking FOREIGN KEY (booking_id) REFERENCES dbo.booking(booking_id),
	CONSTRAINT fk_booking_log_employee_operator FOREIGN KEY (operator) REFERENCES dbo.employee(employee_id),
	CONSTRAINT ck_booking_log_action CHECK (action IN (N'create', N'book', N'update', N'cancel', N'complete', N'no_show')),
	CONSTRAINT ck_booking_log_from_status CHECK (from_status IN (N'pending', N'booked', N'completed', N'canceled', N'no_show')),
	CONSTRAINT ck_booking_log_to_status CHECK (to_status IN (N'pending', N'booked', N'completed', N'canceled', N'no_show')),
	CONSTRAINT ck_booking_log_actor_type CHECK (actor_type IN (N'employee', N'client', N'system')),
	CONSTRAINT ck_booking_log_actor_operator CHECK (
		(actor_type = N'employee' AND operator IS NOT NULL)
		OR (actor_type <> N'employee' AND operator IS NULL)
	),
	-- 只有 create 沒有前一個狀態
	CONSTRAINT ck_booking_log_create_from_status CHECK (
		(action = N'create' AND from_status IS NULL)
		OR (action <> N'create' AND from_status IS NOT NULL)
	)
	);
END;
GO

-- ---------------------------------------------------------------------
-- 2. 索引
--    booking_id + acted_at：查單一預約的操作歷程（依時間排序）
--    operator：FK，同時服務「某員工做過哪些操作」
-- ---------------------------------------------------------------------
IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_log_booking_id_acted_at'
AND object_id = OBJECT_ID(N'dbo.booking_log')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_log_booking_id_acted_at
	ON dbo.booking_log(booking_id, acted_at);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_log_operator'
AND object_id = OBJECT_ID(N'dbo.booking_log')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_log_operator
	ON dbo.booking_log(operator);
END;
GO

-- ---------------------------------------------------------------------
-- 3. 回填既有 booking（只處理還沒有任何紀錄的 booking，可重複執行）
--    create：建立者就是 booking.operator，時間為 created_at
--    之後的動作不知道實際操作者，以 system 回填並在 note 註明
-- ---------------------------------------------------------------------
DECLARE @backfill TABLE (booking_id BIGINT PRIMARY KEY);

INSERT INTO @backfill (booking_id)
SELECT b.booking_id
FROM dbo.booking AS b
WHERE NOT EXISTS (SELECT 1 FROM dbo.booking_log AS l WHERE l.booking_id = b.booking_id);

-- 開設時段
INSERT INTO dbo.booking_log (booking_id, action, from_status, to_status, actor_type, operator, acted_at, note)
SELECT b.booking_id, N'create', NULL, N'pending', N'employee', b.operator, b.created_at, N'V004 回填'
FROM dbo.booking AS b
JOIN @backfill AS f ON f.booking_id = b.booking_id;

-- 客戶預約
INSERT INTO dbo.booking_log (booking_id, action, from_status, to_status, actor_type, operator, acted_at, note)
SELECT b.booking_id, N'book', N'pending', N'booked', N'system', NULL, b.booked_at, N'V004 回填，實際操作者不明'
FROM dbo.booking AS b
JOIN @backfill AS f ON f.booking_id = b.booking_id
WHERE b.booked_at IS NOT NULL;

-- 最終狀態（完課 / 取消 / 爽約）
INSERT INTO dbo.booking_log (booking_id, action, from_status, to_status, actor_type, operator, acted_at, note)
SELECT
	b.booking_id,
	CASE b.status WHEN N'completed' THEN N'complete' WHEN N'canceled' THEN N'cancel' ELSE N'no_show' END,
	CASE WHEN b.purchased_id IS NOT NULL THEN N'booked' ELSE N'pending' END,
	b.status,
	N'system',
	NULL,
	CASE b.status
		WHEN N'completed' THEN b.completed_at
		WHEN N'canceled'  THEN b.canceled_at
		ELSE b.ended_at -- no_show 沒有記錄時間，以課程結束時間近似
	END,
	N'V004 回填，實際操作者不明'
FROM dbo.booking AS b
JOIN @backfill AS f ON f.booking_id = b.booking_id
WHERE b.status IN (N'completed', N'canceled', N'no_show');
GO

-- ---------------------------------------------------------------------
-- 4. 註解（MS_Description）：已存在就更新，不存在就新增
--    col 為 NULL 代表表格本身的註解
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (tbl SYSNAME NOT NULL, col SYSNAME NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
(N'booking_log', NULL, N'預約操作紀錄。每支寫入 booking 的 SP 在同一個 transaction 內寫一筆，用來追蹤誰在什麼時候做了什麼'),
(N'booking_log', N'log_id', N'PK 紀錄編號'),
(N'booking_log', N'booking_id', N'FK 哪一筆預約'),
(N'booking_log', N'action', N'動作：create 開設時段 / book 客戶預約 / update 修改時段 / cancel 取消 / complete 報到完課 / no_show 爽約'),
(N'booking_log', N'from_status', N'操作前狀態，create 時為 NULL'),
(N'booking_log', N'to_status', N'操作後狀態'),
(N'booking_log', N'actor_type', N'操作者類型：employee 員工 / client 客戶自行操作 / system 系統排程或回填'),
(N'booking_log', N'operator', N'FK 操作的員工（employee_id），僅 actor_type = employee 時有值'),
(N'booking_log', N'acted_at', N'操作時間，預設為當下'),
(N'booking_log', N'note', N'備註，例如取消原因'),
(N'booking', N'operator', N'FK 開設此時段的員工（建立者）；之後每次操作者記錄在 booking_log');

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
