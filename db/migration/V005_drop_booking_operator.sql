USE booking_sys;
GO

-- =====================================================================
-- V005：移除 booking.operator
--   V004 之後，建立者已記錄在 booking_log（action = 'create'），
--   booking.operator 與其重複，且名稱容易被誤解為「最後操作者」，因此移除。
--   誰在什麼時候做了什麼，一律查 booking_log。
--   順序：索引 → FK → 欄位（欄位的 MS_Description 會隨欄位一起刪除）
--   注意：vw_booking_detail 引用了此欄位，套用本檔後須重建該 view（repeatable）。
-- =====================================================================

IF EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_operator'
AND object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	DROP INDEX ix_booking_operator ON dbo.booking;
END;
GO

IF EXISTS (
SELECT 1
FROM sys.foreign_keys
WHERE name = N'fk_booking_employee_operater'
AND parent_object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	ALTER TABLE dbo.booking DROP CONSTRAINT fk_booking_employee_operater;
END;
GO

IF COL_LENGTH(N'dbo.booking', N'operator') IS NOT NULL
BEGIN
	ALTER TABLE dbo.booking DROP COLUMN operator;
END;
GO
