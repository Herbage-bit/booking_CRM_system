USE booking_sys;
-- sqlcmd 預設 QUOTED_IDENTIFIER OFF；client 有 filtered index（uq_client_phone），寫入時必須是 ON
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
GO

/*
	開發用 mock data。只能在「所有表格都是空的」時執行，否則中止；要重灌先跑 reset_mock_data.sql。
	執行：sqlcmd -S localhost -E -C -b -I -f 65001 -i db/seed/seed_mock_data.sql
	（-I：QUOTED_IDENTIFIER ON；-f 65001：檔案是 UTF-8，不加的話中文會被當成 cp950 讀錯）

	日期都相對於執行當天，任何時候重灌，畫面上都是「過去約 5 個月的歷史 + 未來 3 週的預約」。

	寫入方式：
	- 基本資料（分院、身份、員工、療程、客戶）直接 INSERT，並指定編號，方便開發時引用：
	    position 1 管理員 / 2 員工 / 3 客戶；employee_id 1 = 管理員 Admin，2–11 = 治療師
	- 過去的購買與預約直接 INSERT：SP 一律用 SYSDATETIME()，無法寫入過去的時段。
	  booking_log 比照各 SP 的寫法（create → book → complete / no_show / cancel；客戶取消時同一列回到 pending）。
	  這是 seed 專用的例外，應用程式寫入 booking 仍然只能透過 SP。
	- 今天之後的預約、新客戶購課、取消、改期一律呼叫 SP。
	- 全部包在一個 transaction 裡，任何一步失敗就全部 rollback。

	員工密碼（開發用）：所有 seed 員工的密碼都是 crm-dev-pass，帳號見下方第 1 節（例如 admin、sam）。
	資料庫只存它的 bcrypt hash（@dev_password_hash）；backend/tests/conftest.py 的 DEV_PASSWORD 要與這裡一致。
	已離職的 Leo（leo）登不進去。正式環境不可使用 seed。

	資料內容（測試情境）：
	- 分院：台北、台中、台南，以及已停業的高雄（測試 closed_on 篩選）
	- 治療師：blueprint 的 9 位，加上已離職的 Leo（台中，20 天前離職，只有離職前的歷史）
	- 療程：徒手治療、高階儀器、徒手治療五堂，以及已停售的「徒手治療五堂（舊價）」（停售前有人買過）
	- 客戶 49 位：1–27 有歷史紀錄，其中約 2/3 今天回購（SP）並約好未來的課；28–30 是今天才建檔、今天購課的新客戶；
	  31 是客戶 1 到另一間分院重新建檔（同姓名、同電話，不同 client_id 與分院；客戶資料依分院隔離，見 V011）；
	  32–49 只有過去的紀錄（每間營業中分院 6 位，各買 3–4 次），讓每間分院今天之前的時段多 60 筆以上
	  每 3 位有 1 位綁定 LINE；每 7 位有 1 位沒留電話；每 4 位有 1 位沒留 email（客戶 31 與客戶 1 同 email，不同分院可以重複）
	- 員工 email：<帳號>@example.com（example.com 是保留網域，不會寄到真的信箱）
	- 預約狀態：大多完課，約 6% 爽約、6% 客戶取消（時段回到 pending，沒人再約）、3% 治療師取消
	- 退費 8 筆，每間分院至少 2 筆（客戶 13、22 退費後不再來；32–49 中 6 位第 2 筆購買退費後照常回購）：
	  退費一律全額退，只有一堂都還沒上過的購買能退（usp_refund 50805），所以都是第一堂客戶取消、隔天退費
	- 未來 2 週每位在職治療師約 1/3 的時段開放預約；另有客戶取消、治療師撤時段、改期各幾筆（走 SP）
*/

SET NOCOUNT ON;
SET XACT_ABORT ON;

IF EXISTS (SELECT 1 FROM dbo.booking_log) OR EXISTS (SELECT 1 FROM dbo.booking)
	OR EXISTS (SELECT 1 FROM dbo.client_purchased) OR EXISTS (SELECT 1 FROM dbo.client)
	OR EXISTS (SELECT 1 FROM dbo.employee) OR EXISTS (SELECT 1 FROM dbo.therapy_list)
	OR EXISTS (SELECT 1 FROM dbo.position) OR EXISTS (SELECT 1 FROM dbo.clinic)
BEGIN
	RAISERROR(N'資料庫已經有資料，seed 中止。要重灌請先執行 db/seed/reset_mock_data.sql。', 16, 1);
	RETURN;
END;

DECLARE
	@now DATETIME2(3) = SYSDATETIME(),
	@today DATE = CAST(SYSDATETIME() AS DATE);

DECLARE
	@hist_start DATE = DATEADD(DAY, -120, @today),           -- 歷史資料從這天開始
	@future_end DATE = DATEADD(DAY, 21, @today),             -- 預約最遠排到這天
	@sp_after DATETIME2(3) = DATEADD(MINUTE, 10, @now),      -- 晚於這個時間的時段才走 SP（留 10 分鐘緩衝，避免 SP 執行時已經過了開始時間）
	@old_price_retired_on DATE = DATEADD(DAY, -60, @today),
	@leo_resigned_on DATE = DATEADD(DAY, -20, @today),
	@admin INT = 1,
	-- bcrypt('crm-dev-pass')，由後端的 app.auth.hash_password 產生；開發用，正式環境不可使用
	@dev_password_hash NVARCHAR(255) = N'$2b$12$BZCo3D66AatWJdwGXdYOn.SWoybbyubBV6wMgwsBiokFT4Zs5sxhC';

BEGIN TRAN;

-- =====================================================================
-- 1. 基本資料
-- =====================================================================
SET IDENTITY_INSERT dbo.clinic ON;
INSERT dbo.clinic (clinic_id, clinic_name, closed_on) VALUES
	(1, N'台北', NULL),
	(2, N'台中', NULL),
	(3, N'台南', NULL),
	(4, N'高雄', DATEADD(DAY, -200, @today));
SET IDENTITY_INSERT dbo.clinic OFF;

-- position_id 的編號 SP 會直接使用，一定要是 1 管理員、2 員工、3 客戶
SET IDENTITY_INSERT dbo.position ON;
INSERT dbo.position (position_id, position_name) VALUES
	(1, N'管理員'),
	(2, N'員工'),
	(3, N'客戶');
SET IDENTITY_INSERT dbo.position OFF;

SET IDENTITY_INSERT dbo.employee ON;
INSERT dbo.employee
	(employee_id, employee_name, position_id, clinic_id, username, password_hash,
	 email, phone, sex, birth_on, on_board_date, resigned_on)
SELECT
	v.id, v.name, v.pos, v.clinic, v.username, @dev_password_hash,
	CONCAT(v.username, N'@example.com'), v.phone, v.sex,
	DATEADD(DAY, -v.id * 37, DATEADD(YEAR, -v.age, @today)),
	DATEADD(DAY, -v.id * 11, DATEADD(YEAR, -v.years, @today)),
	CASE WHEN v.id = 11 THEN @leo_resigned_on END
FROM (VALUES
	-- id, 姓名, 身份, 分院, 帳號, 電話, 性別, 年紀, 年資
	(1,  N'Admin', 1, 1, N'admin', N'0900000001', N'unknown', 40, 6),
	(2,  N'Sam',   2, 1, N'sam',   N'0900000002', N'male',    28, 3),
	(3,  N'Mia',   2, 1, N'mia',   N'0900000003', N'female',  25, 1),
	(4,  N'Max',   2, 1, N'max',   N'0900000004', N'male',    33, 5),
	(5,  N'Amy',   2, 2, N'amy',   N'0900000005', N'female',  39, 8),
	(6,  N'Ben',   2, 2, N'ben',   N'0900000006', N'male',    27, 2),
	(7,  N'Zoe',   2, 2, N'zoe',   N'0900000007', N'female',  42, 10),
	(8,  N'Jay',   2, 3, N'jay',   N'0900000008', N'male',    32, 6),
	(9,  N'Eva',   2, 3, N'eva',   N'0900000009', N'female',  29, 4),
	(10, N'Tom',   2, 3, N'tom',   N'0900000010', N'male',    31, 6),
	(11, N'Leo',   2, 2, N'leo',   N'0900000011', N'male',    30, 2)
) AS v (id, name, pos, clinic, username, phone, sex, age, years);
SET IDENTITY_INSERT dbo.employee OFF;

SET IDENTITY_INSERT dbo.therapy_list ON;
INSERT dbo.therapy_list (list_id, list_name, price, commission_rate, session_count, retired_on) VALUES
	(1, N'徒手治療',             2000, 0.50, 1, NULL),
	(2, N'高階儀器',             1500, 0.40, 1, NULL),
	(3, N'徒手治療五堂',         9500, 0.50, 5, NULL),
	(4, N'徒手治療五堂（舊價）', 9000, 0.50, 5, @old_price_retired_on);
SET IDENTITY_INSERT dbo.therapy_list OFF;

-- 客戶：分院依編號輪流；first_visit_on 先放暫定值，排完預約後改成第一次完課的日期
SET IDENTITY_INSERT dbo.client ON;
INSERT dbo.client (client_id, client_name, position_id, phone, email, sex, birth_on, clinic_visit, first_visit_on, line_id)
SELECT
	v.id, v.name, 3,
	CASE WHEN v.id % 7 = 0 THEN NULL
		 ELSE CONCAT(N'0912', RIGHT(CONCAT(N'000000', v.id * 7919), 6)) END,
	CASE WHEN v.id % 4 = 0 THEN NULL ELSE CONCAT(N'client', v.id, N'@example.com') END,
	v.sex,
	DATEADD(DAY, -(v.id * 53 % 365), DATEADD(YEAR, -(22 + v.id * 7 % 48), @today)),
	(v.id - 1) % 3 + 1,
	@today,
	CASE WHEN v.id % 3 = 0
		 THEN CONCAT(N'U', LOWER(CONVERT(VARCHAR(32), HASHBYTES('MD5', CONCAT('seed-line-', v.id)), 2))) END
FROM (VALUES
	(1,  N'陳怡君', N'female'), (2,  N'林志豪', N'male'),   (3,  N'黃淑芬', N'female'),
	(4,  N'張家豪', N'male'),   (5,  N'李雅婷', N'female'), (6,  N'王建宏', N'male'),
	(7,  N'吳佩珊', N'female'), (8,  N'劉冠宇', N'male'),   (9,  N'蔡宜蓁', N'female'),
	(10, N'楊俊傑', N'male'),   (11, N'許雅雯', N'female'), (12, N'鄭宗翰', N'male'),
	(13, N'謝佳穎', N'female'), (14, N'郭承恩', N'male'),   (15, N'洪詩涵', N'female'),
	(16, N'曾柏翰', N'male'),   (17, N'邱靜怡', N'female'), (18, N'廖品睿', N'male'),
	(19, N'賴雅琪', N'female'), (20, N'周子傑', N'male'),   (21, N'徐郁婷', N'female'),
	(22, N'蘇志明', N'male'),   (23, N'葉欣怡', N'female'), (24, N'莊明哲', N'male'),
	(25, N'呂惠如', N'female'), (26, N'江俊宏', N'male'),   (27, N'何美玲', N'female'),
	(28, N'羅彥廷', N'male'),   (29, N'高嘉玲', N'female'), (30, N'潘冠廷', N'male')
) AS v (id, name, sex);
SET IDENTITY_INSERT dbo.client OFF;

-- 客戶 31：客戶 1 到另一間分院重新建檔（SP）。先在這裡建檔讓編號固定是 31，購課與約課在 4-1。
-- 電話、email 只在同一分院內不可重複，所以同一支電話、同一個 email 可以再建一筆。
DECLARE @dup_name NVARCHAR(20), @dup_phone NVARCHAR(20), @dup_email NVARCHAR(254), @dup_sex NVARCHAR(10), @dup_birth DATE,
	@dup_home INT, @dup_clinic INT, @dup_client INT;

SELECT @dup_name = client_name, @dup_phone = phone, @dup_email = email, @dup_sex = sex, @dup_birth = birth_on, @dup_home = clinic_visit
FROM dbo.client WHERE client_id = 1;

SELECT TOP (1) @dup_clinic = clinic_id
FROM dbo.clinic
WHERE closed_on IS NULL AND clinic_id <> @dup_home
ORDER BY clinic_id;

EXEC dbo.usp_add_client
	@client_name = @dup_name, @clinic_visit = @dup_clinic, @phone = @dup_phone, @email = @dup_email,
	@sex = @dup_sex, @birth_on = @dup_birth,
	@client_id = @dup_client OUTPUT;

-- 客戶 32–49：只有過去紀錄的客戶（每間營業中分院 6 位），讓歷史畫面與報表的資料多一點。
-- 電話、email、LINE、生日的規則同客戶 1–30
SET IDENTITY_INSERT dbo.client ON;
INSERT dbo.client (client_id, client_name, position_id, phone, email, sex, birth_on, clinic_visit, first_visit_on, line_id)
SELECT
	v.id, v.name, 3,
	CASE WHEN v.id % 7 = 0 THEN NULL
		 ELSE CONCAT(N'0912', RIGHT(CONCAT(N'000000', v.id * 7919), 6)) END,
	CASE WHEN v.id % 4 = 0 THEN NULL ELSE CONCAT(N'client', v.id, N'@example.com') END,
	v.sex,
	DATEADD(DAY, -(v.id * 53 % 365), DATEADD(YEAR, -(22 + v.id * 7 % 48), @today)),
	(v.id - 1) % 3 + 1,
	@today,
	CASE WHEN v.id % 3 = 0
		 THEN CONCAT(N'U', LOWER(CONVERT(VARCHAR(32), HASHBYTES('MD5', CONCAT('seed-line-', v.id)), 2))) END
FROM (VALUES
	(32, N'林佳蓉', N'female'), (33, N'陳冠霖', N'male'),   (34, N'黃詩婷', N'female'),
	(35, N'吳承翰', N'male'),   (36, N'張雅筑', N'female'), (37, N'李宗憲', N'male'),
	(38, N'王怡萱', N'female'), (39, N'劉家銘', N'male'),   (40, N'蔡佩君', N'female'),
	(41, N'楊子豪', N'male'),   (42, N'許心怡', N'female'), (43, N'鄭凱文', N'male'),
	(44, N'謝宜庭', N'female'), (45, N'郭俊廷', N'male'),   (46, N'洪雅琳', N'female'),
	(47, N'曾國峰', N'male'),   (48, N'邱思妤', N'female'), (49, N'廖柏宇', N'male')
) AS v (id, name, sex);
SET IDENTITY_INSERT dbo.client OFF;

-- =====================================================================
-- 2. 客戶 1–27、32–49：購買與預約歷程
--    每位客戶依序購買 1–3 次（32–49 是 3–4 次），上完一筆才買下一筆。每堂間隔一週，同一客戶固定偏好的時段，
--    被占用就往後找。結束時間早於現在的寫成最終狀態（直接 INSERT），晚於現在的走 SP。
--    32–49 只有過去的紀錄：歷史從更早開始（約 5 個月前），不在今天回購，昨天以後的堂數留著不約。
--    退費（一律全額退，只有一堂都還沒上過的購買能退）：第一堂客戶取消，隔天退費。
--    客戶 13、22 的第一筆五堂課退費後就不再來；32–49 每間分院 2 位（35–37、44–46）第 2 筆購買退費，之後照常回購。
-- =====================================================================
DECLARE
	@c INT = 1, @clinic INT, @n_purchase INT, @k INT, @pref INT, @stop_client BIT,
	@pday DATE, @list INT, @session_count INT,
	@purchased_id BIGINT, @purchased_at DATETIME2(3), @op INT,
	@i INT, @used INT, @completed INT, @day DATE, @try INT, @found BIT, @hour INT, @emp INT,
	@start DATETIME2(0), @end DATETIME2(0),
	@created DATETIME2(3), @booked DATETIME2(3), @ref DATETIME2(3), @final_at DATETIME2(3),
	@h INT, @status NVARCHAR(20), @canceled_by NVARCHAR(10), @reason NVARCHAR(200), @note NVARCHAR(200),
	@booking_id BIGINT, @last_end DATETIME2(0), @refund_at DATETIME2(3),
	@is_current BIT, @past_only BIT, @refund_case BIT;

WHILE @c <= 49
BEGIN
	-- 28–30 今天才建檔（第 4 節）、31 是客戶 1 的另一間分院（4-1），沒有歷史
	IF @c BETWEEN 28 AND 31
	BEGIN
		SET @c += 1;
		CONTINUE;
	END;

	SELECT @clinic = clinic_visit FROM dbo.client WHERE client_id = @c;
	SET @past_only = CASE WHEN @c >= 32 THEN 1 ELSE 0 END;
	SET @n_purchase = CASE
		WHEN @past_only = 1 THEN 3 + @c % 2
		ELSE CASE @c % 4 WHEN 1 THEN 2 WHEN 2 THEN 3 ELSE 1 END END;
	SET @pref = @c % 8;
	SET @pday = CASE
		WHEN @past_only = 1 THEN DATEADD(DAY, (@c * 13) % 100 - 30, @hist_start)  -- 約 5 個月前到 2 個月前開始，近幾個月也有新購買
		ELSE DATEADD(DAY, (@c * 4) % 40, @hist_start) END;
	SET @k = 1;
	SET @stop_client = 0;

	WHILE @stop_client = 0
	BEGIN
		IF DATEDIFF(DAY, '19000107', @pday) % 7 = 0 SET @pday = DATEADD(DAY, 1, @pday);  -- 週日不營業（1900-01-07 是週日）

		-- 前一筆的課還沒上完（下一次購買落在未來）：不再買
		IF @pday > @today BREAK;

		-- 只有過去紀錄的客戶：買完預定的次數，或下一次購買太接近今天，就不再買
		IF @past_only = 1 AND (@k > @n_purchase OR @pday >= DATEADD(DAY, -3, @today)) BREAK;

		-- 歷史購買都排完（或下一筆剛好落在今天）：約 2/3 的客戶今天回購，透過 SP 購買，之後的課也走 SP
		SET @is_current = CASE WHEN @k > @n_purchase OR @pday = @today THEN 1 ELSE 0 END;
		IF @is_current = 1
		BEGIN
			IF @c % 3 = 0 BREAK;
			SET @pday = @today;
		END;

		-- 療程：一半五堂、其餘單堂；舊價五堂只在停售前賣給偶數號客戶
		SET @list = CASE (@c + @k) % 4 WHEN 0 THEN 1 WHEN 1 THEN 2 ELSE 3 END;
		IF @list = 3 AND @c % 2 = 0 AND @pday < @old_price_retired_on SET @list = 4;
		SELECT @session_count = session_count FROM dbo.therapy_list WHERE list_id = @list;
		SET @refund_case = CASE
			WHEN @is_current = 0
			 AND ((@c IN (13, 22) AND @list IN (3, 4)) OR (@past_only = 1 AND (@c - 32) / 3 IN (1, 4) AND @k = 2))
			THEN 1 ELSE 0 END;

		-- 購買的操作者：偶數號客戶由管理員（櫃台）建立，奇數號由購買當天的主治療師建立
		SELECT @op = t.employee_id
		FROM (
			SELECT employee_id,
				ROW_NUMBER() OVER (ORDER BY employee_id) - 1 AS rn,
				COUNT(*) OVER () AS cnt
			FROM dbo.employee
			WHERE position_id = 2 AND clinic_id = @clinic
			  AND on_board_date <= @pday AND (resigned_on IS NULL OR resigned_on > @pday)
		) AS t
		WHERE t.rn = (@c + CASE WHEN @c % 5 = 0 THEN @k ELSE 0 END) % t.cnt;  -- 大多固定同一位治療師，每 5 位客戶有 1 位每次購買換人
		IF @c % 2 = 0 SET @op = @admin;

		IF @is_current = 1
		BEGIN
			EXEC dbo.usp_purchase_course
				@client_id = @c, @purchased_list_id = @list, @operator = @op,
				@purchased_id = @purchased_id OUTPUT;
			SET @purchased_at = @now;
		END
		ELSE
		BEGIN
			SET @purchased_at = DATEADD(MINUTE, 600 + @c * 3, CAST(@pday AS DATETIME2(3)));
			INSERT dbo.client_purchased (client_id, purchased_list_id, purchased_at, purchased_operator)
			VALUES (@c, @list, @purchased_at, @op);
			SET @purchased_id = SCOPE_IDENTITY();
		END;

		SET @i = 0;
		SET @used = 0;
		SET @completed = 0;
		SET @day = DATEADD(DAY, CASE WHEN @is_current = 1 THEN 1 + @c % 3 ELSE 2 END, @pday);  -- 第一堂：歷史購買後 2 天；今天回購的分散在未來 1–3 天
		SET @ref = @purchased_at;  -- 預約時間：第一堂在購買時約，之後每堂在上一堂結束（或取消）時約下一堂

		WHILE @used < @session_count AND @i < 20
		BEGIN
			IF DATEDIFF(DAY, '19000107', @day) % 7 = 0 SET @day = DATEADD(DAY, 1, @day);
			IF @day > @future_end OR (@past_only = 1 AND @day >= @today)
			BEGIN
				SET @stop_client = 1;  -- 剩下的堂數留著不約（畫面上看得到剩餘堂數）
				BREAK;
			END;

			-- 找時段：治療師（當天在職、同分院輪流）與客戶都沒有重疊
			SET @try = 0;
			SET @found = 0;
			WHILE @found = 0
			BEGIN
				SELECT @emp = t.employee_id
				FROM (
					SELECT employee_id,
						ROW_NUMBER() OVER (ORDER BY employee_id) - 1 AS rn,
						COUNT(*) OVER () AS cnt
					FROM dbo.employee
					WHERE position_id = 2 AND clinic_id = @clinic
					  AND on_board_date <= @day AND (resigned_on IS NULL OR resigned_on > @day)
				) AS t
				WHERE t.rn = (@c + CASE WHEN @c % 5 = 0 THEN @k ELSE 0 END) % t.cnt;  -- 大多固定同一位治療師，每 5 位客戶有 1 位每次購買換人

				SET @hour = CHOOSE((@pref + @try) % 8 + 1, 9, 10, 11, 13, 14, 15, 16, 17);
				SET @start = DATEADD(HOUR, @hour, CAST(@day AS DATETIME2(0)));
				SET @end = DATEADD(HOUR, 1, @start);

				IF NOT EXISTS (
					SELECT 1 FROM dbo.booking
					WHERE employee_id = @emp AND status <> N'canceled'
					  AND started_at < @end AND ended_at > @start
				)
				AND NOT EXISTS (
					SELECT 1 FROM dbo.booking AS b
					JOIN dbo.client_purchased AS cp ON cp.purchased_id = b.purchased_id
					WHERE cp.client_id = @c AND b.status <> N'canceled'
					  AND b.started_at < @end AND b.ended_at > @start
				)
					SET @found = 1;
				ELSE
				BEGIN
					SET @try += 1;
					IF @try >= 8
					BEGIN
						SET @try = 0;
						SET @day = DATEADD(DAY, 1, @day);
						IF DATEDIFF(DAY, '19000107', @day) % 7 = 0 SET @day = DATEADD(DAY, 1, @day);
					END;
				END;
			END;

			IF @start > @sp_after
			BEGIN
				-- 未來的時段：透過 SP 開設並預約
				EXEC dbo.usp_create_booking
					@operator = @emp, @employee_id = @emp,
					@started_at = @start, @ended_at = @end,
					@booking_id = @booking_id OUTPUT;
				EXEC dbo.usp_booking_client
					@operator = @emp, @booking_id = @booking_id,
					@client_id = @c, @purchased_id = @purchased_id;
				SET @used += 1;
			END
			ELSE
			BEGIN
				-- 過去（含進行中）的時段：直接寫入，欄位與 log 比照 SP
				SET @created = DATEADD(DAY, -10, DATEADD(HOUR, 8, CAST(@day AS DATETIME2(3))));  -- 10 天前開設
				SET @booked = CASE WHEN @ref > @created THEN @ref ELSE DATEADD(MINUTE, 1, @created) END;
				IF @booked >= @start SET @booked = DATEADD(MINUTE, -30, @start);

				-- 固定的假亂數（同一份資料每次重灌結果相同）；CHECKSUM 對小整數分布不均，改用 MD5
				SET @h = CAST(SUBSTRING(HASHBYTES('MD5', CONCAT(@c, '-', @k, '-', @i)), 1, 2) AS INT) % 100;
				SET @status = CASE
					WHEN @end > @now THEN N'booked'  -- 進行中，還沒記完課
					WHEN @h < 6  THEN N'no_show'
					WHEN @h < 15 THEN N'canceled'
					ELSE N'completed' END;
				SET @canceled_by = CASE WHEN @status = N'canceled' THEN CASE WHEN @h < 12 THEN N'client' ELSE N'employee' END END;
				-- 退費情境：第一堂客戶取消（之後隔天退費，見下方）
				IF @refund_case = 1 AND @i = 0 AND @end <= @now
				BEGIN
					SET @status = N'canceled';
					SET @canceled_by = N'client';
				END;
				SET @final_at = CASE @status
					WHEN N'completed' THEN CASE WHEN DATEADD(MINUTE, 5, @end) < @now THEN DATEADD(MINUTE, 5, @end) ELSE @now END
					WHEN N'no_show'   THEN DATEADD(MINUTE, 15, @start)
					WHEN N'canceled'  THEN DATEADD(MINUTE, DATEDIFF(MINUTE, @booked, @start) / 2, @booked)  -- 約好之後、開始之前
					END;
				SET @reason = CASE
					WHEN @canceled_by = N'client'   THEN CHOOSE(@h % 3 + 1, N'臨時加班', N'身體不適', N'家中有事')
					WHEN @canceled_by = N'employee' THEN N'治療師請假' END;

				-- 客戶取消（比照 usp_change_status）：同一列回到 pending，清掉購買紀錄與預約時間
				INSERT dbo.booking
					(purchased_id, employee_id, clinic_id, started_at, ended_at, status,
					 created_at, booked_at, completed_at)
				VALUES
					(CASE WHEN @canceled_by = N'client' THEN NULL ELSE @purchased_id END,
					 @emp, @clinic, @start, @end,
					 CASE WHEN @canceled_by = N'client' THEN N'pending' ELSE @status END,
					 @created,
					 CASE WHEN @canceled_by = N'client' THEN NULL ELSE @booked END,
					 CASE WHEN @status = N'completed' THEN @final_at END);
				SET @booking_id = SCOPE_IDENTITY();

				INSERT dbo.booking_log
					(booking_id, action, from_status, to_status, actor_type, operator, acted_at,
					 purchased_id, employee_id, clinic_id, started_at, ended_at)
				VALUES
					(@booking_id, N'create', NULL, N'pending', N'employee', @emp, @created,
					 NULL, @emp, @clinic, @start, @end),
					(@booking_id, N'book', N'pending', N'booked', N'employee', @emp, @booked,
					 @purchased_id, @emp, @clinic, @start, @end);

				SET @note = CASE @canceled_by
					WHEN N'client'   THEN N'客戶取消，時段重新開放'
					WHEN N'employee' THEN N'員工取消已預約的時段，不重新開放' END;

				IF @status <> N'booked'
					INSERT dbo.booking_log
						(booking_id, action, from_status, to_status, actor_type, operator, acted_at,
						 purchased_id, employee_id, clinic_id, started_at, ended_at, reason, note)
					VALUES
						(@booking_id,
						 CASE @status WHEN N'completed' THEN N'complete' WHEN N'no_show' THEN N'no_show' ELSE N'cancel' END,
						 N'booked',
						 CASE WHEN @canceled_by = N'client' THEN N'pending' ELSE @status END,
						 N'employee', @emp, @final_at,
						 @purchased_id, @emp, @clinic, @start, @end, @reason, @note);

				IF @status IN (N'booked', N'completed') SET @used += 1;
				IF @status = N'completed' SET @completed += 1;
				SET @ref = COALESCE(@final_at, @end);
			END;

			SET @last_end = @end;

			-- 退費：第一堂客戶取消後隔天退費（一堂都還沒上過，比照 usp_refund 的 50804、50805；退費時間要已經過去）
			IF @refund_case = 1 AND @i = 0 AND @end <= @now AND @completed = 0 AND @used = 0
			   AND DATEADD(DAY, 2, CAST(CAST(@final_at AS DATE) AS DATETIME2(3))) < @now
			BEGIN
				SET @refund_at = DATEADD(MINUTE, 660 + @c * 7 % 240, CAST(DATEADD(DAY, 1, CAST(@final_at AS DATE)) AS DATETIME2(3)));  -- 隔天營業時間
				UPDATE dbo.client_purchased
				SET refund_at = @refund_at,
					refund_operator = @admin,
					refund_reason = CASE
						WHEN @past_only = 0 THEN N'客戶搬家，無法繼續上課'
						ELSE CHOOSE(@c / 3 % 3 + 1, N'工作調動，時間無法配合', N'改到離家近的診所', N'身體狀況改變，醫師建議暫停') END
				WHERE purchased_id = @purchased_id;

				IF @past_only = 0 SET @stop_client = 1;  -- 客戶 13、22 退費後就不再來
				BREAK;
			END;

			SET @day = DATEADD(DAY, 7, @day);
			SET @i += 1;
		END;

		IF @is_current = 1 SET @stop_client = 1;
		SET @k += 1;
		SET @pday = DATEADD(DAY, 3 + @c % 5, CAST(@last_end AS DATE));  -- 上完後隔幾天回來買下一筆
	END;

	SET @c += 1;
END;

-- 初診日 = 第一次完課的日期（還沒完課過的維持今天）
UPDATE c
SET first_visit_on = COALESCE(f.first_on, @today)
FROM dbo.client AS c
OUTER APPLY (
	SELECT MIN(CAST(b.started_at AS DATE)) AS first_on
	FROM dbo.booking AS b
	JOIN dbo.client_purchased AS cp ON cp.purchased_id = b.purchased_id
	WHERE cp.client_id = c.client_id AND b.status = N'completed'
) AS f;

-- =====================================================================
-- 3. 未來 2 週的空時段（SP）：每位在職治療師約 1/3 的時段開放預約
-- =====================================================================
DECLARE @d DATE = @today;
WHILE @d <= DATEADD(DAY, 14, @today)
BEGIN
	IF DATEDIFF(DAY, '19000107', @d) % 7 <> 0
	BEGIN
		SET @emp = 2;
		WHILE @emp <= 11
		BEGIN
			IF EXISTS (SELECT 1 FROM dbo.employee WHERE employee_id = @emp AND position_id = 2 AND resigned_on IS NULL)
			BEGIN
				SET @try = 0;
				WHILE @try < 8
				BEGIN
					SET @hour = CHOOSE(@try + 1, 9, 10, 11, 13, 14, 15, 16, 17);
					SET @start = DATEADD(HOUR, @hour, CAST(@d AS DATETIME2(0)));
					SET @end = DATEADD(HOUR, 1, @start);

					IF (@emp + DAY(@d) + @try) % 3 = 0
					   AND @start > @sp_after
					   AND NOT EXISTS (
							SELECT 1 FROM dbo.booking
							WHERE employee_id = @emp AND status <> N'canceled'
							  AND started_at < @end AND ended_at > @start
					   )
						EXEC dbo.usp_create_booking
							@operator = @emp, @employee_id = @emp,
							@started_at = @start, @ended_at = @end;

					SET @try += 1;
				END;
			END;
			SET @emp += 1;
		END;
	END;
	SET @d = DATEADD(DAY, 1, @d);
END;

-- =====================================================================
-- 4. 新客戶 28–30（SP）：今天由櫃台購課，約已開放的空時段
--    客戶 29 買五堂，先約兩堂（間隔一週以上）
-- =====================================================================
DECLARE @j INT, @n_book INT, @after DATETIME2(0);
SET @c = 28;
WHILE @c <= 30
BEGIN
	SELECT @clinic = clinic_visit FROM dbo.client WHERE client_id = @c;
	SET @list = CASE @c WHEN 28 THEN 1 WHEN 29 THEN 3 ELSE 2 END;
	SET @n_book = CASE @c WHEN 29 THEN 2 ELSE 1 END;

	EXEC dbo.usp_purchase_course
		@client_id = @c, @purchased_list_id = @list, @operator = @admin,
		@purchased_id = @purchased_id OUTPUT;

	SET @j = 1;
	SET @after = DATEADD(DAY, 1, CAST(@today AS DATETIME2(0)));  -- 從明天開始找
	WHILE @j <= @n_book
	BEGIN
		SET @booking_id = NULL;
		SELECT TOP (1) @booking_id = booking_id, @start = started_at
		FROM dbo.booking
		WHERE status = N'pending' AND clinic_id = @clinic AND started_at >= @after
		ORDER BY started_at, booking_id;

		IF @booking_id IS NOT NULL
		BEGIN
			EXEC dbo.usp_booking_client
				@operator = @admin, @booking_id = @booking_id,
				@client_id = @c, @purchased_id = @purchased_id;
			SET @after = DATEADD(DAY, 7, CAST(CAST(@start AS DATE) AS DATETIME2(0)));
		END;
		SET @j += 1;
	END;

	SET @c += 1;
END;

-- =====================================================================
-- 4-1. 同一個人到另一間分院（SP）：客戶 31（第 1 節已建檔，是客戶 1 在另一間分院的資料）今天購課、約課。
-- =====================================================================
EXEC dbo.usp_purchase_course
	@client_id = @dup_client, @purchased_list_id = 1, @operator = @admin,
	@purchased_id = @purchased_id OUTPUT;

SET @booking_id = NULL;
SELECT TOP (1) @booking_id = booking_id
FROM dbo.booking
WHERE status = N'pending' AND clinic_id = @dup_clinic AND started_at >= DATEADD(DAY, 2, CAST(@today AS DATETIME2(0)))
ORDER BY started_at, booking_id;

IF @booking_id IS NOT NULL
	EXEC dbo.usp_booking_client
		@operator = @admin, @booking_id = @booking_id,
		@client_id = @dup_client, @purchased_id = @purchased_id;

-- =====================================================================
-- 5. 其他操作（SP），讓操作歷程畫面有資料
-- =====================================================================
-- 5-1. 客戶取消 2 筆未來的預約（同一列回到 pending）
SET @j = 1;
WHILE @j <= 2
BEGIN
	SET @booking_id = NULL;
	SELECT TOP (1) @booking_id = booking_id
	FROM dbo.booking
	WHERE status = N'booked' AND started_at > DATEADD(DAY, 2, @now)
	ORDER BY booking_id DESC;

	IF @booking_id IS NOT NULL
		EXEC dbo.usp_change_status
			@booking_id = @booking_id, @operator = @admin,
			@status = N'canceled', @canceled_by = N'client',
			@reason = N'臨時要出差';
	SET @j += 1;
END;

-- 5-2. 治療師撤掉 2 個沒人預約的空時段
SET @j = 1;
WHILE @j <= 2
BEGIN
	SET @booking_id = NULL;
	SELECT TOP (1) @booking_id = booking_id, @emp = employee_id
	FROM dbo.booking
	WHERE status = N'pending' AND started_at > DATEADD(DAY, 3, @now)
	ORDER BY started_at DESC, booking_id DESC;

	IF @booking_id IS NOT NULL
		EXEC dbo.usp_change_status
			@booking_id = @booking_id, @operator = @emp,
			@status = N'canceled', @canceled_by = N'employee',
			@reason = N'治療師請假';
	SET @j += 1;
END;

-- 5-3. 改期 1 筆：最早一筆未來的預約往後挪一天（同治療師、同時間，找沒有重疊的那天）
SET @booking_id = NULL;
SELECT TOP (1) @booking_id = b.booking_id, @emp = b.employee_id, @start = b.started_at, @c = cp.client_id
FROM dbo.booking AS b
JOIN dbo.client_purchased AS cp ON cp.purchased_id = b.purchased_id
WHERE b.status = N'booked' AND b.started_at > DATEADD(DAY, 1, @now)
ORDER BY b.started_at, b.booking_id;

IF @booking_id IS NOT NULL
BEGIN
	SET @j = 1;
	SET @found = 0;
	WHILE @j <= 6 AND @found = 0
	BEGIN
		SET @day = DATEADD(DAY, @j, CAST(@start AS DATE));
		SET @end = DATEADD(HOUR, 1, DATEADD(DAY, @j, @start));
		IF DATEDIFF(DAY, '19000107', @day) % 7 <> 0
		   AND NOT EXISTS (
				SELECT 1 FROM dbo.booking
				WHERE employee_id = @emp AND status <> N'canceled' AND booking_id <> @booking_id
				  AND started_at < @end AND ended_at > DATEADD(DAY, @j, @start)
		   )
		   AND NOT EXISTS (
				SELECT 1 FROM dbo.booking AS b
				JOIN dbo.client_purchased AS cp ON cp.purchased_id = b.purchased_id
				WHERE cp.client_id = @c AND b.status <> N'canceled' AND b.booking_id <> @booking_id
				  AND b.started_at < @end AND b.ended_at > DATEADD(DAY, @j, @start)
		   )
		BEGIN
			SET @start = DATEADD(DAY, @j, @start);
			EXEC dbo.usp_reschedule_booking
				@operator = @admin, @booking_id = @booking_id, @employee_id = @emp,
				@started_at = @start, @ended_at = @end,
				@reason = N'客戶要求改期';
			SET @found = 1;
		END;
		SET @j += 1;
	END;
END;

COMMIT;

-- =====================================================================
-- 結果摘要
-- =====================================================================
SELECT N'clinic' AS tbl, COUNT(*) AS cnt FROM dbo.clinic
UNION ALL SELECT N'employee', COUNT(*) FROM dbo.employee
UNION ALL SELECT N'therapy_list', COUNT(*) FROM dbo.therapy_list
UNION ALL SELECT N'client', COUNT(*) FROM dbo.client
UNION ALL SELECT N'client_purchased', COUNT(*) FROM dbo.client_purchased
UNION ALL SELECT N'booking', COUNT(*) FROM dbo.booking
UNION ALL SELECT N'booking_log', COUNT(*) FROM dbo.booking_log;

SELECT status, COUNT(*) AS cnt,
	SUM(CASE WHEN started_at > SYSDATETIME() THEN 1 ELSE 0 END) AS future_cnt
FROM dbo.booking
GROUP BY status
ORDER BY status;
GO
