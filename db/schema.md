# 資料庫結構

資料庫 `booking_sys`（SQL Server），所有物件放在 `dbo` schema。

本文件描述**套用完所有 migration 之後**的現況，用來快速掌握整體結構。實際定義以 `migration/` 與 `repeatable/` 的 SQL 為準；欄位的逐一說明寫在各 migration 的 `MS_Description` 裡。改了 schema 就要同步更新本文件。

## 表格一覽

| 表格 | 用途 | 主鍵 |
|---|---|---|
| `clinic` | 分院 | `clinic_id` INT |
| `position` | 身份（職位），例如治療師、客戶 | `position_id` INT |
| `employee` | 員工（治療師），含登入帳號 | `employee_id` INT |
| `client` | 客戶（個案） | `client_id` INT |
| `therapy_list` | 治療項目（產品），一個療程含多堂課 | `list_id` INT |
| `client_purchased` | 客戶購買紀錄 | `purchased_id` BIGINT |
| `booking` | 預約時段 | `booking_id` BIGINT |
| `booking_log` | 預約操作紀錄 | `log_id` BIGINT |

## ER 圖

```mermaid
erDiagram
    clinic ||--o{ employee : "clinic_id"
    clinic ||--o{ client : "clinic_visit"
    position ||--o{ employee : "position_id"
    position ||--o{ client : "position_id"
    client ||--o{ client_purchased : "client_id"
    therapy_list ||--o{ client_purchased : "purchased_list_id"
    client_purchased |o--o{ booking : "purchased_id"
    employee ||--o{ booking : "employee_id（上課治療師）"
    booking ||--o{ booking_log : "booking_id"
    employee |o--o{ booking_log : "operator"
    employee ||--o{ booking_log : "employee_id（快照）"
    client_purchased |o--o{ booking_log : "purchased_id（快照）"

    clinic {
        int clinic_id PK
        nvarchar clinic_name UK
        date closed_on "NULL = 營業中"
    }
    position {
        int position_id PK
        nvarchar position_name UK
    }
    employee {
        int employee_id PK
        nvarchar employee_name
        int position_id FK
        int clinic_id FK
        nvarchar username UK
        nvarchar password_hash "bcrypt"
        nvarchar phone
        nvarchar sex "male / female / unknown"
        date birth_on
        date on_board_date
        date resigned_on "NULL = 在職"
    }
    client {
        int client_id PK
        nvarchar client_name
        int position_id FK
        nvarchar phone
        nvarchar sex "male / female / unknown"
        date birth_on
        int clinic_visit FK
        date first_visit_on
        nvarchar line_id UK "NULL = 未綁定"
    }
    therapy_list {
        int list_id PK
        nvarchar list_name
        decimal price "整個療程總價"
        decimal commission_rate "0 < x <= 1"
        int session_count
        date retired_on "NULL = 販售中"
    }
    client_purchased {
        bigint purchased_id PK
        int client_id FK
        int purchased_list_id FK
        datetime2 purchased_at
        datetime2 refund_at "NULL = 未退費"
        nvarchar refund_reason
    }
    booking {
        bigint booking_id PK
        bigint purchased_id FK "pending 時為 NULL"
        int employee_id FK
        datetime2 started_at
        datetime2 ended_at
        nvarchar status
        datetime2 created_at
        datetime2 booked_at
        datetime2 completed_at
        datetime2 canceled_at
        nvarchar canceled_by "client / employee"
        nvarchar therapy_record
    }
    booking_log {
        bigint log_id PK
        bigint booking_id FK
        nvarchar action
        nvarchar from_status
        nvarchar to_status
        nvarchar actor_type "employee / client / system"
        int operator FK "僅 employee 有值"
        datetime2 acted_at
        bigint purchased_id FK "快照，pending 時為 NULL"
        int employee_id FK "快照：上課治療師"
        datetime2 started_at "快照"
        datetime2 ended_at "快照"
        nvarchar reason "使用者輸入的原因"
        nvarchar note "系統產生的說明"
    }
```

## 預約（booking）的狀態

治療師先開設時段（`pending`），客戶預約後才綁上購買紀錄。

```mermaid
stateDiagram-v2
    [*] --> pending : create 開設時段
    pending --> booked : book 客戶預約
    pending --> canceled : cancel（只能由治療師取消）
    booked --> canceled : cancel
    booked --> completed : complete 報到完課
    booked --> no_show : no_show 爽約
```

各狀態下欄位必須符合的規則（由 CHECK constraint 強制）：

| status | `purchased_id` | `booked_at` | `completed_at` | `canceled_at` / `canceled_by` |
|---|---|---|---|---|
| pending | NULL | NULL | NULL | NULL |
| booked | 必填 | 必填 | NULL | NULL |
| completed | 必填 | 必填 | 必填 | NULL |
| no_show | 必填 | 必填 | NULL | NULL |
| canceled | 從 pending 取消為 NULL，從 booked 取消則保留 | 與 `purchased_id` 同時有值或同時為 NULL | NULL | 必填；`canceled_by = client` 時一定有 `purchased_id` |

時間順序：`created_at` ≤ `booked_at` ≤ `completed_at`；`created_at` ≤ `canceled_at`；`started_at` < `ended_at`。

## 業務規則

- **堂數**：某筆購買紀錄已使用的堂數 = 狀態為 `booked` + `completed` 的 booking 筆數；`canceled`、`no_show` 不扣堂（定義在 `fn_get_used_session_count`）。剩餘堂數 = `therapy_list.session_count` − 已使用（見 `vw_client_purchased.remaining_count`）。
- **價格**：`price` 是整個療程的總價，單堂價 = `price / session_count`（見 `vw_booking_detail.single_session_price`）。抽成比例 `commission_rate` 刻意只存到小數點後兩位（整數百分比，例如 0.50）。已上架的品項不改價，要調整就設定 `retired_on` 停售，再新增一筆。
- **業績**：只有 `completed` 的課認列業績，以 `started_at` 歸屬日期；抽成 = `vw_booking_detail.single_session_price`（已四捨五入到小數兩位）× `commission_rate`，結果再四捨五入到小數兩位（見 `vw_employee_performance_detail`）。
- **續課率**：截止時間（不含）前，有 2 筆以上「有效購買」的客戶數 ÷ 有 1 筆以上「有效購買」的客戶數 × 100，取小數兩位；沒有任何客戶時為 NULL（定義在 `fn_rebuy_rate`）。有效購買 = 截止前購買、`refund_at` 為 NULL，且截止前至少完成（`completed`、`completed_at` 早於截止時間）一堂課。從沒上過課的購買不算數，只買不上課不算回來上課。
  - **依員工**（`@employee_id`）：該員工在這筆購買中至少完成過一堂，這筆購買就算該員工的；客戶要有 2 筆以上算該員工的購買才算續課。一筆療程由多位員工上課時，會同時算給每一位，所以各員工的客戶數加總可能大於整體。
  - **依療程**（`@therapy_list_id`）：只計算這個療程的購買，同一療程買 2 次以上才算續課；換買其他療程不算。不是「第一次買這個療程的客戶之後有沒有回來」。
  - 兩個條件可以同時使用；都傳 NULL 就是整體。
  - 退費以**目前**的 `refund_at` 判斷：之後才退費的購買，查過去期間時也會被排除，所以同一段期間的續課率可能隨之後的退費而改變。
  - 是從開業累計到截止時間的比例，不是期間內的比例。
- **退費**：`refund_at` 有值就視為已退費，不可再約課。
- **離職**：`resigned_on` 有值（即使是未來日期）的治療師不能再開新時段；但作為操作者時，到 `resigned_on` 當天才失去權限。兩者刻意不同。
- **時段不可重疊**（由 SP 檢查，不是 constraint；兩者都不計 `canceled` 的時段）：
  - 同一治療師的時段不可重疊：開設時段（`usp_create_booking`）、修改時段（`usp_reschedule_booking`）時檢查。
  - 同一客戶的預約不可重疊（跨購買紀錄、跨治療師）：客戶預約（`usp_booking_client`）、修改已預約時段（`usp_reschedule_booking`）時檢查。
- **修改預約**：分成兩支 SP，`booking_log.action` 都是 `update`。新值記在這筆 log 的快照欄位，舊值就是同一預約前一筆 log 的快照（查 `vw_booking_log_detail` 後由前端比較相鄰兩筆）。
  - `usp_reschedule_booking`：改時間與治療師，pending、booked 都可以，限原時段尚未開始。
  - `usp_change_booking_purchase`：更換已預約時段的購買紀錄（療程），只限 booked，新購買紀錄須屬於同一位客戶、未退費、還有堂數。
  - 不能換客戶：要換人就先取消再重新預約。
- **取消**：時段開始後不能取消。不刪除 booking，一律改為 `canceled`。治療師撤掉沒人預約的空時段也是 cancel（`canceled_by = employee`，`purchased_id` 維持 NULL）。`canceled_by` 記誰要取消，`booking_log.actor_type` / `operator` 記誰在系統上操作。
- **鎖的順序**：同時鎖多張表時，一律 `booking` → `client_purchased` → `client`。
- **操作紀錄**：所有寫入 `booking` 的動作都透過 stored procedure，並在同一個 transaction 內寫一筆 `booking_log`。誰在何時做了什麼一律查 `booking_log`（`booking` 本身不記操作者）。
  - 每筆 log 都記下操作完成後這筆預約的快照：`purchased_id`、`employee_id`、`started_at`、`ended_at`。`booking` 只保留目前的值，歷程要看當時的療程、治療師、時段，一律用快照，不要 join `booking`。
  - `reason` 是使用者輸入的原因（`usp_change_status`、`usp_reschedule_booking`、`usp_change_booking_purchase` 的選填參數 `@reason`，空白會存成 NULL）；`note` 是系統產生的說明（例如客戶取消後新時段的編號）。
  - V006 之前的紀錄，快照是套用 V006 當下以 booking 的值回填的近似值。
- **以日期欄位表示狀態**：停業、離職、停售、退費都用可為 NULL 的日期欄位（`closed_on`、`resigned_on`、`retired_on`、`refund_at`），不另設旗標欄位，也不刪除資料。

## 索引

除了 PK 與 UNIQUE constraint 外：

| 索引 | 欄位 | 用途 |
|---|---|---|
| `uq_client_line_id` | `client(line_id)` WHERE NOT NULL | LINE 帳號唯一（filtered unique index） |
| `ix_employee_position_id` | `employee(position_id)` | FK |
| `ix_employee_clinic_id` | `employee(clinic_id)` | FK |
| `ix_client_position_id` | `client(position_id)` | FK |
| `ix_client_clinic_visit` | `client(clinic_visit)` | FK |
| `ix_client_purchased_client_id` | `client_purchased(client_id)` | FK |
| `ix_client_purchased_purchased_list_id` | `client_purchased(purchased_list_id)` | FK |
| `ix_booking_purchased_id` | `booking(purchased_id)` | FK、計算堂數 |
| `ix_booking_employee_id_started_at` | `booking(employee_id, started_at)` | FK、查某治療師的時段、檢查重疊 |
| `ix_booking_log_booking_id_acted_at` | `booking_log(booking_id, acted_at)` | 查單一預約的操作歷程 |
| `ix_booking_log_operator` | `booking_log(operator)` | FK、查某員工的操作 |
| `ix_booking_log_purchased_id` | `booking_log(purchased_id)` | FK、查某筆購買紀錄的異動歷程 |
| `ix_booking_log_employee_id` | `booking_log(employee_id)` | FK、查某位治療師的時段異動 |

## Stored procedure、view 與 function

查詢分工：
- **view**：參數只用來篩選結果的查詢（日曆、預約列表、客戶購課清單）。後端 `SELECT` view，由 Python 以參數化查詢組 WHERE、排序與分頁。
- **inline table-valued function**：SP 與報表要共用的商業規則，或參數會影響計算過程的查詢（例如業績的日期區間）。不用 scalar / multi-statement function。
- `vw_booking_detail` 是「一筆預約一列」，不要 join `booking_log`，操作歷程查 `vw_booking_log_detail`。

| 物件 | 用途 | 狀態 |
|---|---|---|
| `fn_get_used_session_count` | 某筆購買紀錄的已用堂數（扣堂規則唯一定義處） | 已完成 |
| `fn_rebuy_rate` | 續課率：截止時間前的客戶數（`client_count`）、續課客戶數（`client_rebuy_count`）與續課率（`rebuy_rate`，%），回傳一列。參數 `@before`（截止時間，不含）、`@employee_id`、`@therapy_list_id`，後兩個傳 NULL 表示不篩選；參數都在彙總前套用，所以用 function 而不是 view。T-SQL 的 function 參數即使有預設值也不能省略，要傳 NULL 或 `DEFAULT`：`SELECT * FROM dbo.fn_rebuy_rate(@before, NULL, NULL)`。列出每位員工：`FROM dbo.employee AS e CROSS APPLY dbo.fn_rebuy_rate(@before, e.employee_id, NULL)` | 已完成 |
| `vw_client_purchased` | 客戶購買紀錄與剩餘堂數，一筆購買紀錄一列（含尚未約過的療程） | 已完成 |
| `vw_booking_log_detail` | 預約操作歷程，一筆 log 一列；療程、治療師、時段從快照 join。後端以 `WHERE booking_id = ? ORDER BY acted_at, log_id` 查詢（不要把整張 log 傳到前端），「改了什麼」由前端比較相鄰兩筆 | 已完成 |
| `usp_create_booking` | 治療師開設時段（create） | 已完成 |
| `usp_booking_client` | 客戶預約時段（book），含堂數與客戶時段重疊檢查 | 已完成 |
| `usp_reschedule_booking` | 修改時段的時間與治療師（update），含治療師與客戶時段重疊檢查 | 已完成 |
| `usp_change_booking_purchase` | 更換已預約時段的療程（update），含堂數檢查 | 已完成 |
| `vw_booking_detail` | 預約明細，join 治療師、客戶、分院、療程；療程總價（`total_session_price`）與單堂價（`single_session_price`）只在這裡計算，其他 view 要用就建在它上面 | 已完成 |
| `vw_employee_performance_detail` | 業績明細，一堂已完成（`completed`）的課一列。建在 `vw_booking_detail` 上，沿用其 `single_session_price`，只多算抽成金額（`single_session_price` × `commission_rate`）；部署時 `vw_booking_detail` 要先建。不在 view 裡彙總：後端以 `WHERE employee_id = ? AND started_at >= ? AND started_at < ?` 篩選後自行 `GROUP BY` | 已完成 |
| `usp_change_status` | 取消、報到完課、爽約（cancel / complete / no_show）；取消也涵蓋撤掉空時段 | 已完成 |

`usp_change_status` 允許的狀態變更：

| 原狀態 | 改為 | 取消者 | 結果 |
|---|---|---|---|
| booked | canceled | client | 原列改為 `canceled`（保留 `purchased_id`），同一個 transaction 內以相同治療師與起訖時間新增一列 `pending`（`@new_booking_id` 回傳新編號），兩筆 log 的 `note` 互相記對方的編號 |
| pending / booked | canceled | employee | 只改為 `canceled`，不重新開放（撤掉空時段、治療師請假） |
| booked | completed | — | 記 `completed_at` |
| booked | no_show | — | 只改狀態 |

- 時間規則：時段開始後（含開始那一刻）不能取消，只能記完課或爽約；開始前不能記爽約；完課沒有時間限制。
- 客戶取消不採用「把原列改回 pending」，因為那樣會遺失是誰預約、誰取消的紀錄。
- 其他組合都會被錯誤代碼擋下；萬一通過檢查卻沒進任何分支，丟 50499，不會靜默 COMMIT。

錯誤代碼見 [error_codes.md](error_codes.md)。

## Migration 歷程

| 版本 | 內容 |
|---|---|
| V001 | 建立基本表格（會先 DROP 再重建，只用於初始化） |
| V002 | FK 索引、`line_id` filtered unique index |
| V003 | `booking` 新增 `booked_at`、`completed_at`、`canceled_by` 與對應 constraint |
| V004 | 新增 `booking_log`，回填既有 booking 的操作紀錄 |
| V005 | 移除 `booking.operator`（改由 `booking_log` 記錄），之後須重建 `vw_booking_detail` |
| V006 | `booking_log` 新增快照欄位（`purchased_id`、`employee_id`、`started_at`、`ended_at`）與 `reason`，回填既有紀錄；之後須重建五支寫入 booking 的 SP 與 `vw_booking_log_detail` |
