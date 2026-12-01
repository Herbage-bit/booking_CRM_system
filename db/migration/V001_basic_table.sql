USE booking_sys;
GO

-- booking_log 由 V004 建立，有 FK 指向 booking 與 employee，必須最先刪除
DROP TABLE IF EXISTS dbo.booking_log;
DROP TABLE IF EXISTS dbo.booking;
DROP TABLE IF EXISTS dbo.client_purchased;
DROP TABLE IF EXISTS dbo.client;
DROP TABLE IF EXISTS dbo.employee;
DROP TABLE IF EXISTS dbo.position;
DROP TABLE IF EXISTS dbo.clinic;
DROP TABLE IF EXISTS dbo.therapy_list;

CREATE TABLE dbo.clinic(
clinic_id INT IDENTITY(1,1) NOT NULL,
clinic_name NVARCHAR(20) NOT NULL,
closed_on DATE NULL,
CONSTRAINT pk_clinic PRIMARY KEY CLUSTERED (clinic_id),
CONSTRAINT uq_clinic_clinic_name UNIQUE (clinic_name)
);
GO

CREATE TABLE dbo.position(
position_id INT IDENTITY(1,1) NOT NULL,
position_name NVARCHAR(20) NOT NULL,
CONSTRAINT pk_position PRIMARY KEY CLUSTERED (position_id),
CONSTRAINT uq_position_position_name UNIQUE (position_name)
);
GO

CREATE TABLE dbo.employee(
employee_id INT IDENTITY(1,1) NOT NULL,
employee_name NVARCHAR(20) NOT NULL,
position_id INT NOT NULL,
clinic_id INT NOT NULL,
username NVARCHAR(50) NOT NULL,
password_hash NVARCHAR(255) NOT NULL,
phone NVARCHAR(20) NULL,
sex NVARCHAR(10) NOT NULL,
birth_on DATE NOT NULL,
on_board_date DATE NOT NULL,
resigned_on DATE NULL,
CONSTRAINT pk_employee PRIMARY KEY CLUSTERED (employee_id),
CONSTRAINT fk_employee_position FOREIGN KEY (position_id) REFERENCES dbo.position(position_id),
CONSTRAINT uq_employee_username UNIQUE (username),
CONSTRAINT fk_employee_clinic FOREIGN KEY (clinic_id) REFERENCES dbo.clinic(clinic_id),
CONSTRAINT ck_employee_sex CHECK (sex IN ('male','female','unknown')),
CONSTRAINT ck_employee_birth_on_earlier_than_now CHECK (birth_on <= CAST(SYSDATETIME() AS DATE)),
CONSTRAINT ck_employee_resign_on_later_than_onboard CHECK (resigned_on >= on_board_date)
);
GO

CREATE TABLE dbo.client(
client_id INT IDENTITY(1,1) NOT NULL,
client_name NVARCHAR(20) NOT NULL,
position_id INT NOT NULL,
phone NVARCHAR(20) NULL,
sex NVARCHAR(10) NOT NULL,
birth_on DATE NOT NULL,
clinic_visit INT NOT NULL,
first_visit_on DATE NOT NULL CONSTRAINT df_client_client_first_visit_on DEFAULT CAST(SYSDATETIME() AS DATE),
line_id NVARCHAR(50) NULL,
CONSTRAINT pk_client PRIMARY KEY (client_id),
CONSTRAINT fk_client_position FOREIGN KEY (position_id) REFERENCES dbo.position(position_id),
CONSTRAINT fk_client_clinic FOREIGN KEY (clinic_visit) REFERENCES dbo.clinic(clinic_id),
CONSTRAINT ck_client_sex CHECK (sex IN ('male','female','unknown')),
CONSTRAINT ck_client_birth_on_earlier_than_now CHECK (birth_on <= CAST(SYSDATETIME() AS DATE))
);
GO

CREATE TABLE dbo.therapy_list(
list_id INT IDENTITY(1,1) NOT NULL,
list_name NVARCHAR(20) NOT NULL,
price DECIMAL(10,2) NOT NULL,
commission_rate DECIMAL(10,2) NOT NULL,
session_count INT NOT NULL,
retired_on DATE NULL,
CONSTRAINT pk_therapy_list PRIMARY KEY CLUSTERED (list_id),
CONSTRAINT ck_therapy_list_price_greater_than_zero CHECK (price > 0),
CONSTRAINT ck_therapy_list_commission_rate_greater_than_zero CHECK (commission_rate > 0 AND commission_rate <= 1),
CONSTRAINT ck_therapy_list_session_count_greater_than_zero CHECK (session_count > 0)
);
GO

CREATE TABLE dbo.client_purchased(
purchased_id BIGINT IDENTITY(1,1) NOT NULL,
client_id INT NOT NULL,
purchased_list_id INT NOT NULL,
purchased_at DATETIME2(3) NOT NULL CONSTRAINT df_client_purchased_purchased_at DEFAULT CAST(SYSDATETIME() AS DATETIME2(3)),
refund_at DATETIME2(3) NULL,
refund_reason NVARCHAR(100) NULL,
CONSTRAINT pk_client_purchased PRIMARY KEY CLUSTERED (purchased_id),
CONSTRAINT fk_client_purchased_client FOREIGN KEY (client_id) REFERENCES dbo.client(client_id),
CONSTRAINT fk_client_purchased_purchased_list FOREIGN KEY (purchased_list_id) REFERENCES dbo.therapy_list(list_id),
CONSTRAINT ck_refund_at_later_than_purchased_at CHECK (refund_at >= purchased_at)
);
GO

CREATE TABLE dbo.booking(
booking_id BIGINT IDENTITY(1,1) NOT NULL,
purchased_id BIGINT NULL,
employee_id INT NOT NULL,
started_at DATETIME2(0) NOT NULL,
ended_at DATETIME2(0) NOT NULL,
status NVARCHAR(20) NOT NULL,
created_at DATETIME2(3) NOT NULL CONSTRAINT df_booking_created_at DEFAULT CAST(SYSDATETIME() AS DATETIME2(3)),
canceled_at DATETIME2(3) NULL,
operator INT NOT NULL,
therapy_record NVARCHAR(2000) NULL,
CONSTRAINT pk_booking PRIMARY KEY CLUSTERED (booking_id),
CONSTRAINT fk_booking_client_purchased FOREIGN KEY (purchased_id) REFERENCES dbo.client_purchased(purchased_id),
CONSTRAINT fk_booking_employee_coach FOREIGN KEY (employee_id) REFERENCES dbo.employee(employee_id),
CONSTRAINT ck_end_later_than_start CHECK (ended_at > started_at),
CONSTRAINT ck_status CHECK (status IN ('pending','booked','completed','canceled','no_show')),
CONSTRAINT ck_canceled_at_later_than_created_at CHECK (canceled_at >= created_at),
CONSTRAINT fk_booking_employee_operater FOREIGN KEY (operator) REFERENCES dbo.employee(employee_id),
CONSTRAINT ck_booking_status_purchased CHECK ((status='pending' AND purchased_id IS NULL) OR (status<>'pending' AND purchased_id IS NOT NULL)),
CONSTRAINT ck_booking_status_cancel CHECK ((status='canceled' AND canceled_at IS NOT NULL) OR (status<>'canceled' AND canceled_at IS NULL))
);
GO

-- =====================================================================
-- 表格與欄位註解（MS_Description 擴充屬性）
-- col 為 NULL 代表表格本身的註解
-- =====================================================================
DECLARE @desc TABLE (tbl SYSNAME, col SYSNAME NULL, txt NVARCHAR(500) NOT NULL);

INSERT INTO @desc (tbl, col, txt) VALUES
-- clinic
(N'clinic', NULL, N'分院'),
(N'clinic', N'clinic_id', N'PK 分院編號'),
(N'clinic', N'clinic_name', N'分院名稱'),
(N'clinic', N'closed_on', N'結束營業日，NULL 表示營業中'),
-- position
(N'position', NULL, N'身份（職位）'),
(N'position', N'position_id', N'PK 身份編號'),
(N'position', N'position_name', N'身份名稱，例如治療師、客戶'),
-- employee
(N'employee', NULL, N'員工（治療師）'),
(N'employee', N'employee_id', N'PK 員工編號'),
(N'employee', N'employee_name', N'員工姓名'),
(N'employee', N'position_id', N'FK 職位'),
(N'employee', N'clinic_id', N'FK 待的分院'),
(N'employee', N'username', N'登入帳號，不可重複'),
(N'employee', N'password_hash', N'bcrypt 雜湊後的密碼，不儲存明碼'),
(N'employee', N'phone', N'電話'),
(N'employee', N'sex', N'性別：male / female / unknown'),
(N'employee', N'birth_on', N'出生日，不可晚於今天'),
(N'employee', N'on_board_date', N'到職日'),
(N'employee', N'resigned_on', N'離職日，NULL 表示在職，不可早於到職日'),
-- client
(N'client', NULL, N'客戶（個案）'),
(N'client', N'client_id', N'PK 客戶編號'),
(N'client', N'client_name', N'客戶姓名'),
(N'client', N'position_id', N'FK 身份是客戶'),
(N'client', N'phone', N'電話'),
(N'client', N'sex', N'性別：male / female / unknown'),
(N'client', N'birth_on', N'出生日，不可晚於今天'),
(N'client', N'clinic_visit', N'FK 去哪家分院'),
(N'client', N'first_visit_on', N'第一次治療日，預設為建檔當天'),
(N'client', N'line_id', N'Line 帳號，未來綁定用，NULL 表示尚未綁定'),
-- therapy_list
(N'therapy_list', NULL, N'治療項目（產品）。已上架品項不直接改價，需調整時停售舊品項並新增一筆'),
(N'therapy_list', N'list_id', N'PK 治療項目編號'),
(N'therapy_list', N'list_name', N'產品名稱'),
(N'therapy_list', N'price', N'售價（整個療程的總價，單堂價 = price / session_count）'),
(N'therapy_list', N'commission_rate', N'抽成比例，範圍 0 ~ 1'),
(N'therapy_list', N'session_count', N'此療程有幾堂課'),
(N'therapy_list', N'retired_on', N'停售日，NULL 表示販售中'),
-- client_purchased
(N'client_purchased', NULL, N'客戶購買紀錄'),
(N'client_purchased', N'purchased_id', N'PK 購買紀錄編號'),
(N'client_purchased', N'client_id', N'FK 誰買的'),
(N'client_purchased', N'purchased_list_id', N'FK 買哪一種課（therapy_list.list_id）'),
(N'client_purchased', N'purchased_at', N'購買時間，預設為當下'),
(N'client_purchased', N'refund_at', N'退費時間，NULL 表示未退費，不可早於購買時間'),
(N'client_purchased', N'refund_reason', N'退費原因'),
-- booking
(N'booking', NULL, N'預約時段。員工先開設時段（pending），客戶預約後才綁定購買紀錄'),
(N'booking', N'booking_id', N'PK 預約編號'),
(N'booking', N'purchased_id', N'FK 從購買紀錄找是誰預約、還有沒有課；pending 時為 NULL，預約後才寫入'),
(N'booking', N'employee_id', N'FK 上課治療師'),
(N'booking', N'started_at', N'課程開始時間'),
(N'booking', N'ended_at', N'課程結束時間，必須晚於開始時間'),
(N'booking', N'status', N'課程狀態：pending 開放預約 / booked 已預約 / completed 已報到完課 / canceled 已取消 / no_show 爽約'),
(N'booking', N'created_at', N'此時段建立時間，預設為當下'),
(N'booking', N'canceled_at', N'取消時間，僅 canceled 狀態才有值'),
(N'booking', N'operator', N'FK 操作者是誰（employee_id）'),
(N'booking', N'therapy_record', N'治療紀錄');

DECLARE @tbl SYSNAME, @col SYSNAME, @txt NVARCHAR(500), @l2type VARCHAR(128);

DECLARE cur CURSOR LOCAL FAST_FORWARD FOR
    SELECT tbl, col, txt FROM @desc;
OPEN cur;
FETCH NEXT FROM cur INTO @tbl, @col, @txt;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @l2type = CASE WHEN @col IS NULL THEN NULL ELSE 'COLUMN' END;

    EXEC sys.sp_addextendedproperty
        @name = N'MS_Description',
        @value = @txt,
        @level0type = N'SCHEMA', @level0name = N'dbo',
        @level1type = N'TABLE',  @level1name = @tbl,
        @level2type = @l2type,
        @level2name = @col;
    FETCH NEXT FROM cur INTO @tbl, @col, @txt;
END;
CLOSE cur;
DEALLOCATE cur;
GO