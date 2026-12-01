USE booking_sys;
GO

-- filtered index 建立與之後寫入都需要這兩個設定為 ON
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'uq_client_line_id'
AND object_id = OBJECT_ID(N'dbo.client')
)
BEGIN
	CREATE UNIQUE INDEX uq_client_line_id
	ON dbo.client (line_id)
	WHERE line_id IS NOT NULL;
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_employee_position_id'
AND object_id = OBJECT_ID(N'dbo.employee')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_employee_position_id
	ON dbo.employee(position_id);
end
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_employee_clinic_id'
AND object_id = OBJECT_ID(N'dbo.employee')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_employee_clinic_id
	ON dbo.employee(clinic_id);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_client_position_id'
AND object_id = OBJECT_ID(N'dbo.client')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_client_position_id
	ON dbo.client(position_id);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_client_clinic_visit'
AND object_id = OBJECT_ID(N'dbo.client')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_client_clinic_visit
	ON dbo.client(clinic_visit);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_client_purchased_client_id'
AND object_id = OBJECT_ID(N'dbo.client_purchased')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_client_purchased_client_id
	ON dbo.client_purchased(client_id);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_client_purchased_purchased_list_id'
AND object_id = OBJECT_ID(N'dbo.client_purchased')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_client_purchased_purchased_list_id
	ON dbo.client_purchased(purchased_list_id);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_purchased_id'
AND object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_purchased_id
	ON dbo.booking(purchased_id);
END;
GO

-- employee_id 為 FK，同時服務「某治療師在某時段的預約」查詢，所以多帶 started_at
IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_employee_id_started_at'
AND object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_employee_id_started_at
	ON dbo.booking(employee_id, started_at);
END;
GO

IF NOT EXISTS (
SELECT 1
FROM sys.indexes
WHERE name = N'ix_booking_operator'
AND object_id = OBJECT_ID(N'dbo.booking')
)
BEGIN
	CREATE NONCLUSTERED INDEX ix_booking_operator
	ON dbo.booking(operator);
END;
GO
