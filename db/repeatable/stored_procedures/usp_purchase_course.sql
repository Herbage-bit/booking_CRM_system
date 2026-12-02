USE booking_sys;
GO

CREATE OR ALTER PROCEDURE dbo.usp_purchase_course
	@client_id INT,
	@purchased_list_id INT,
	@operator INT,
	@purchased_id BIGINT = NULL OUTPUT
AS
BEGIN
	SET NOCOUNT ON;
	SET XACT_ABORT ON;

	DECLARE
		@now DATETIME2(3) = SYSDATETIME();

	IF NOT EXISTS (SELECT 1 FROM dbo.employee WHERE employee_id = @operator AND (resigned_on IS NULL OR resigned_on > CAST(@now AS DATE))) 
		THROW 50701, N'操作者不存在或是已離職',1;
	IF NOT EXISTS (SELECT 1 FROM dbo.therapy_list WHERE list_id = @purchased_list_id)
		THROW 50702, N'無此療程',1;
	IF EXISTS (SELECT 1 FROM dbo.therapy_list WHERE list_id =@purchased_list_id AND retired_on IS NOT NULL)
		THROW 50704, N'此療程已停售',1;

	---檢查客戶存不存在---
	IF NOT EXISTS (SELECT 1 FROM dbo.client  WHERE client_id = @client_id)
		THROW 50703, N'客戶不存在',1;
	
	BEGIN TRY
		BEGIN TRAN
			

			INSERT dbo.client_purchased (client_id,purchased_list_id,purchased_operator,purchased_at)
			VALUES (@client_id,@purchased_list_id,@operator,@now)
			SET @purchased_id = SCOPE_IDENTITY();

		COMMIT;
	END TRY
	BEGIN CATCH
		IF @@TRANCOUNT > 0 ROLLBACK;
		THROW;
	END CATCH

END;
GO