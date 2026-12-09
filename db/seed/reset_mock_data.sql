USE booking_sys;
-- client 有 filtered index（uq_client_phone），刪除時 QUOTED_IDENTIFIER 也必須是 ON
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*
	清空所有資料，讓 seed_mock_data.sql 可以重新執行。只用於本機開發環境，絕對不要對正式資料庫執行。
	不動 schema、view、SP、function；identity 會重設，下一筆從 1 開始。
	執行：sqlcmd -S localhost -E -C -b -I -f 65001 -i db/seed/reset_mock_data.sql
*/

SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRAN;

-- 依 FK 由子到父刪除
DELETE dbo.daily_settlement;
DELETE dbo.booking_log;
DELETE dbo.booking;
DELETE dbo.client_purchased;
DELETE dbo.client;
DELETE dbo.employee;
DELETE dbo.therapy_list;
DELETE dbo.position;
DELETE dbo.clinic;

COMMIT;

-- 重設 identity。只處理曾經有過資料的表格：從沒寫入過的表格 RESEED 0 之後，下一筆會是 0 而不是 1
DECLARE @tables TABLE (name SYSNAME NOT NULL);
INSERT @tables (name) VALUES
	(N'daily_settlement'), (N'booking_log'), (N'booking'), (N'client_purchased'), (N'client'),
	(N'employee'), (N'therapy_list'), (N'position'), (N'clinic');

DECLARE @name SYSNAME, @sql NVARCHAR(400);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
	SELECT t.name
	FROM @tables AS t
	JOIN sys.identity_columns AS ic ON ic.object_id = OBJECT_ID(N'dbo.' + t.name)
	WHERE ic.last_value IS NOT NULL;

OPEN cur;
FETCH NEXT FROM cur INTO @name;
WHILE @@FETCH_STATUS = 0
BEGIN
	SET @sql = N'DBCC CHECKIDENT (''dbo.' + @name + N''', RESEED, 0) WITH NO_INFOMSGS;';
	EXEC sys.sp_executesql @sql;
	FETCH NEXT FROM cur INTO @name;
END;
CLOSE cur;
DEALLOCATE cur;
GO
