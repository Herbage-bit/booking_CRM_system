USE booking_sys;
GO

-- =====================================================================
-- V011：客戶資料依分院隔離，電話與 LINE 改為「同一分院內不重複」
--   客戶只能在所屬分院上課；要去別的分院，就在那間分院重新建一筆 client。
--   所以同一個人在不同分院會有多筆 client（client_id、clinic_visit 不同），
--   電話、LINE 帳號只在同一分院內不可重複。
--   1. uq_client_phone   (phone)   → uq_client_phone_clinic_visit   (phone, clinic_visit)
--   2. uq_client_line_id (line_id) → uq_client_line_id_clinic_visit (line_id, clinic_visit)
--      phone / line_id 放在第一欄：SP 檢查重複時以 phone + clinic_visit 找，
--      LINE 綁定與收訊息時以 phone 或 line_id 找出這個人在各分院的資料，都用得到索引。
--      依然是 filtered index（NULL 不受限制），需要 QUOTED_IDENTIFIER ON，sqlcmd 執行時要加 -I。
--   3. 更新欄位註解
--   規則放寬，既有資料一定符合，不需回填。
--   之後須重建 usp_add_client、usp_update_client（重複檢查改為同分院；usp_update_client 不再能改分院）、
--   usp_booking_client、usp_reschedule_booking（預約、改派都要符合客戶所屬分院）。
-- =====================================================================

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- ---------------------------------------------------------------------
-- 1. 電話：同分院內不重複（先建新的再刪舊的，中間不會有沒保護的空窗）
-- ---------------------------------------------------------------------
IF NOT EXISTS (
	SELECT 1 FROM sys.indexes
	WHERE name = N'uq_client_phone_clinic_visit' AND object_id = OBJECT_ID(N'dbo.client')
)
	CREATE UNIQUE NONCLUSTERED INDEX uq_client_phone_clinic_visit
	ON dbo.client (phone, clinic_visit)
	WHERE phone IS NOT NULL;

IF EXISTS (
	SELECT 1 FROM sys.indexes
	WHERE name = N'uq_client_phone' AND object_id = OBJECT_ID(N'dbo.client')
)
	DROP INDEX uq_client_phone ON dbo.client;
GO

-- ---------------------------------------------------------------------
-- 2. LINE 帳號：同分院內不重複
-- ---------------------------------------------------------------------
IF NOT EXISTS (
	SELECT 1 FROM sys.indexes
	WHERE name = N'uq_client_line_id_clinic_visit' AND object_id = OBJECT_ID(N'dbo.client')
)
	CREATE UNIQUE NONCLUSTERED INDEX uq_client_line_id_clinic_visit
	ON dbo.client (line_id, clinic_visit)
	WHERE line_id IS NOT NULL;

IF EXISTS (
	SELECT 1 FROM sys.indexes
	WHERE name = N'uq_client_line_id' AND object_id = OBJECT_ID(N'dbo.client')
)
	DROP INDEX uq_client_line_id ON dbo.client;
GO

-- ---------------------------------------------------------------------
-- 3. 欄位註解：已存在就更新，不存在就新增
-- ---------------------------------------------------------------------
DECLARE @desc TABLE (col SYSNAME NOT NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (col, txt) VALUES
(N'clinic_visit', N'FK 客戶所屬分院，建檔後不可修改；客戶只能在這間分院上課，要去別的分院就在那裡另建一筆 client'),
(N'phone',        N'電話，同一分院內不可重複（同一個人在不同分院各有一筆 client 時電話相同）；沒留電話存 NULL'),
(N'line_id',      N'Line 帳號，未來綁定用，NULL 表示尚未綁定；同一分院內不可重複，同一個人在各分院的 client 可以綁同一個帳號');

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
		WHERE major_id = OBJECT_ID(N'dbo.client')
		  AND minor_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.client'), @col, 'ColumnId')
		  AND name = N'MS_Description'
	)
		EXEC sys.sp_updateextendedproperty
			@name = N'MS_Description', @value = @txt,
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = N'client',
			@level2type = N'COLUMN', @level2name = @col;
	ELSE
		EXEC sys.sp_addextendedproperty
			@name = N'MS_Description', @value = @txt,
			@level0type = N'SCHEMA', @level0name = N'dbo',
			@level1type = N'TABLE',  @level1name = N'client',
			@level2type = N'COLUMN', @level2name = @col;
	FETCH NEXT FROM cur INTO @col, @txt;
END;
CLOSE cur;
DEALLOCATE cur;
GO
