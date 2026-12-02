USE booking_sys;
GO

-- =====================================================================
-- V008：client.phone 建立 filtered unique index
--   原本只由 usp_add_client / usp_update_client 檢查電話不重複，但 phone 沒有索引，
--   SP 以 UPDLOCK, HOLDLOCK 查電話時只能掃整張 client，等於鎖住每一列：
--     - 建檔、修改客戶時，所有客戶的預約、改期都要等（usp_booking_client 會鎖 client）
--     - 兩個 usp_update_client 同時修改不同客戶會 deadlock（1205）
--   加上索引後，查電話只鎖該號碼的範圍；UNIQUE 讓資料庫本身也擋得住重複。
--   SP 的檢查保留，用來回傳中文錯誤訊息（50508 / 50609）。
--   1. 整理既有資料：去掉前後空白，空字串改為 NULL（與 SP 的規則相同）
--   2. 有重複電話時中止，請先人工處理
--   3. 建立 uq_client_phone（WHERE phone IS NOT NULL，沒留電話的客戶不受限制）
--   filtered index 需要 QUOTED_IDENTIFIER ON，sqlcmd 執行時要加 -I。
--   不需重建 view / SP：沒有改欄位。
-- =====================================================================

SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

-- ---------------------------------------------------------------------
-- 1. 整理既有資料（可重複執行）
-- ---------------------------------------------------------------------
UPDATE dbo.client
SET phone = NULLIF(TRIM(phone), N'')
WHERE phone IS NOT NULL
  AND (phone <> TRIM(phone) OR TRIM(phone) = N'');
GO

-- ---------------------------------------------------------------------
-- 2. 有重複電話就中止（不自動合併或清除，避免改錯客戶資料）
-- ---------------------------------------------------------------------
IF NOT EXISTS (
	SELECT 1 FROM sys.indexes
	WHERE name = N'uq_client_phone' AND object_id = OBJECT_ID(N'dbo.client')
)
AND EXISTS (
	SELECT 1 FROM dbo.client
	WHERE phone IS NOT NULL
	GROUP BY phone
	HAVING COUNT(*) > 1
)
BEGIN
	DECLARE @dup NVARCHAR(2000) = (
		SELECT STRING_AGG(CONCAT(phone, N'（', cnt, N' 位）'), N'、')
		FROM (
			SELECT TOP (20) phone, COUNT(*) AS cnt
			FROM dbo.client
			WHERE phone IS NOT NULL
			GROUP BY phone
			HAVING COUNT(*) > 1
			ORDER BY phone
		) AS d
	);
	DECLARE @msg NVARCHAR(2048) = CONCAT(N'V008：有重複的客戶電話，請先處理後再執行：', @dup);
	THROW 50000, @msg, 1;
END;
GO

-- ---------------------------------------------------------------------
-- 3. filtered unique index
-- ---------------------------------------------------------------------
IF NOT EXISTS (
	SELECT 1 FROM sys.indexes
	WHERE name = N'uq_client_phone' AND object_id = OBJECT_ID(N'dbo.client')
)
BEGIN
	CREATE UNIQUE NONCLUSTERED INDEX uq_client_phone
	ON dbo.client (phone)
	WHERE phone IS NOT NULL;
END;
GO
