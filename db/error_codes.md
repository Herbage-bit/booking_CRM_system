# 錯誤代碼

Stored procedure 以 `THROW <代碼>, <訊息>, 1` 回報的自訂錯誤。後端依代碼判斷錯誤類型，訊息可直接顯示給使用者。

自訂錯誤代碼一律 ≥ 50000（SQL Server 保留 50000 以下給系統錯誤）。

## 代碼區段

每支 SP 各自使用一個區段（每段 100 個代碼），看代碼的前三碼就知道是哪支 SP 丟出的。新增 SP 時往下分配新區段。

| 區段 | Stored procedure | 用途 |
|---|---|---|
| 50001–50099 | `usp_create_booking` | 治療師開設時段 |
| 50101–50199 | `usp_booking_client` | 客戶預約時段 |
| 50201–50299 | `usp_reschedule_booking` | 修改時段（時間、治療師） |
| 50301–50399 | `usp_change_booking_purchase` | 更換已預約時段的療程（購買紀錄） |
| 50401–50499 | `usp_change_status` | 取消、報到完課、爽約 |
| 50501–50599 | （未分配） | |

代碼一經使用就不要改變意義；檢查拿掉後，該代碼保留不再重複使用。

## `usp_create_booking`（500xx）

| 代碼 | 訊息 | 觸發條件 | 檢查位置 |
|---|---|---|---|
| 50001 | 操作者不存在或已離職 | `@operator` 不存在，或 `resigned_on` ≤ 今天 | transaction 前 |
| 50002 | 員工不存在 | `@employee_id` 不存在 | transaction 前 |
| 50003 | 員工已離職 | `@employee_id` 的 `resigned_on` 不為 NULL | transaction 前 |
| 50004 | （未使用） | | |
| 50005 | 該時段與既有預約重疊 | 同一治療師已有非 canceled 的時段與 `@started_at`～`@ended_at` 重疊 | transaction 內（`UPDLOCK, HOLDLOCK`） |
| 50006 | 結束時間必須晚於開始時間 | `@ended_at` ≤ `@started_at` | transaction 前 |
| 50007 | 不可開設過去的時段 | `@started_at` ≤ 現在 | transaction 前 |

檢查順序：50006 → 50007 → 50002 → 50003 → 50001 → 50005

50003 與 50001 的離職判斷刻意不同：治療師只要登記了離職日（即使還沒到），就不能再開新時段；操作者則到離職日當天才失去操作權限，離職前仍可替別人操作。

## `usp_booking_client`（501xx）

| 代碼 | 訊息 | 觸發條件 | 檢查位置 |
|---|---|---|---|
| 50101 | 該時段不存在 | `@booking_id` 不存在 | transaction 內（鎖時段：`UPDLOCK`） |
| 50102 | 該時段已被預約或不開放 | 時段 `status` 不是 pending | transaction 內（鎖時段：`UPDLOCK`） |
| 50103 | 該時段已過 | 時段 `started_at` ≤ 現在 | transaction 內（鎖時段：`UPDLOCK`） |
| 50104 | 購買紀錄不存在 | `@purchased_id` 不存在 | transaction 內（鎖購買紀錄：`UPDLOCK`） |
| 50105 | 此購買紀錄不屬於該客戶 | `@client_id` 為 NULL，或與購買紀錄的 `client_id` 不同 | transaction 內（鎖購買紀錄：`UPDLOCK`） |
| 50106 | 此購買紀錄已退費 | 購買紀錄 `refund_at` 不為 NULL | transaction 內（鎖購買紀錄：`UPDLOCK`） |
| 50107 | 堂數已用完 | 此購買紀錄 booked + completed 的筆數 ≥ `session_count`（no_show、canceled 不扣堂；規則見 `fn_get_used_session_count`） | transaction 內（靠購買紀錄的鎖保護） |
| 50108 | 操作者不存在或已離職 | `@operator` 不存在，或 `resigned_on` ≤ 今天 | transaction 前 |
| 50109 | 該客戶在此時段已有其他預約 | 該客戶（任何一筆購買紀錄）已有非 canceled 的預約與此時段重疊 | transaction 內（鎖客戶：`UPDLOCK`） |

檢查順序：50108 → 50101 → 50102 → 50103 → 50104 → 50105 → 50106 → 50107 → 50109

鎖的順序：時段（booking）→ 購買紀錄（client_purchased）→ 客戶（client）。其他 SP 同時鎖這幾張表時要維持相同順序，避免 deadlock。

鎖客戶是為了讓同一位客戶的預約依序執行：客戶有多筆購買紀錄時，兩個同時進來的預約會鎖到不同的購買紀錄，只靠購買紀錄的鎖擋不住時段重疊。

## `usp_reschedule_booking`（502xx）

| 代碼 | 訊息 | 觸發條件 | 檢查位置 |
|---|---|---|---|
| 50201 | 操作者不存在或已離職 | `@operator` 不存在，或 `resigned_on` ≤ 今天 | transaction 前 |
| 50202 | 結束時間必須晚於開始時間 | `@ended_at` ≤ `@started_at` | transaction 前 |
| 50203 | 不可改到過去的時段 | `@started_at` ≤ 現在 | transaction 前 |
| 50204 | 治療師不存在 | `@employee_id` 不存在 | transaction 前 |
| 50205 | 治療師已離職 | `@employee_id` 的 `resigned_on` 不為 NULL（與 50003 相同） | transaction 前 |
| 50206 | 該時段不存在 | `@booking_id` 不存在 | transaction 內（鎖時段：`UPDLOCK`） |
| 50207 | 只有開放中或已預約的時段可以修改 | 時段 `status` 不是 pending 或 booked | transaction 內（鎖時段：`UPDLOCK`） |
| 50208 | 該時段已開始，不可修改 | 原時段 `started_at` ≤ 現在 | transaction 內（鎖時段：`UPDLOCK`） |
| 50209 | 時間與治療師都沒有變動 | 新的治療師、起訖時間與原本完全相同 | transaction 內（鎖時段：`UPDLOCK`） |
| 50210 | 該治療師在新時段已有其他時段 | 新治療師已有其他非 canceled 的時段與新時段重疊（排除這筆本身） | transaction 內（`UPDLOCK, HOLDLOCK`） |
| 50211 | 該客戶在新時段已有其他預約 | 僅 booked：該客戶（任何一筆購買紀錄）已有其他非 canceled 的預約與新時段重疊 | transaction 內（鎖客戶：`UPDLOCK`） |

檢查順序：50201 → 50202 → 50203 → 50204 → 50205 → 50206 → 50207 → 50208 → 50209 → 50210 → 50211

鎖的順序：時段（booking）→ 客戶（client）。客戶由原本的購買紀錄取得，不由外部傳入。兩項重疊檢查都要排除這筆時段本身，否則時間只挪一點就會撞到自己。

## `usp_change_booking_purchase`（503xx）

| 代碼 | 訊息 | 觸發條件 | 檢查位置 |
|---|---|---|---|
| 50301 | 操作者不存在或已離職 | `@operator` 不存在，或 `resigned_on` ≤ 今天 | transaction 前 |
| 50302 | 該預約不存在 | `@booking_id` 不存在 | transaction 內（鎖時段：`UPDLOCK`） |
| 50303 | 只有已預約的時段可以更換療程 | 時段 `status` 不是 booked | transaction 內（鎖時段：`UPDLOCK`） |
| 50304 | 新的購買紀錄與原本相同 | `@purchased_id` 等於原本的 `purchased_id` | transaction 內（鎖時段：`UPDLOCK`） |
| 50305 | 購買紀錄不存在 | `@purchased_id` 不存在 | transaction 內（鎖購買紀錄：`UPDLOCK`） |
| 50306 | 此購買紀錄不屬於這筆預約的客戶 | 新購買紀錄的 `client_id` 與原購買紀錄不同 | transaction 內（鎖購買紀錄：`UPDLOCK`） |
| 50307 | 此購買紀錄已退費 | 新購買紀錄 `refund_at` 不為 NULL | transaction 內（鎖購買紀錄：`UPDLOCK`） |
| 50308 | 堂數已用完 | 新購買紀錄 booked + completed 的筆數 ≥ `session_count`（與 50107 相同規則） | transaction 內（靠購買紀錄的鎖保護） |

檢查順序：50301 → 50302 → 50303 → 50304 → 50305 → 50306 → 50307 → 50308

鎖的順序：時段（booking）→ 購買紀錄（client_purchased）。時間不變，所以不檢查時段重疊，也不鎖客戶。

## `usp_change_status`（504xx）

| 代碼 | 訊息 | 觸發條件 | 檢查位置 |
|---|---|---|---|
| 50401 | 該名員工不存在或是已離職 | `@operator` 不存在，或 `resigned_on` 不為 NULL | transaction 前 |
| 50402 | 狀態只能改為取消、完課或爽約 | `@status` 不是 canceled / completed / no_show | transaction 前 |
| 50403 | 預約不存在或已結束 | `@booking_id` 不存在，或狀態已是 completed / canceled / no_show | transaction 內（鎖時段：`UPDLOCK`） |
| 50404 | 取消時必須指定取消者（client 或 employee） | `@status` 為 canceled，且 `@canceled_by` 為 NULL 或不是 client / employee | transaction 前 |
| 50405 | 只有已預約的時段可以記完課或爽約 | `@status` 為 completed / no_show，且原狀態不是 booked | transaction 內（鎖時段：`UPDLOCK`） |
| 50406 | 沒有客戶預約的時段，不能由客戶取消 | `@canceled_by` 為 client，且原狀態不是 booked | transaction 內（鎖時段：`UPDLOCK`） |
| 50407 | 時間已經開始，不能記為取消 | `@status` 為 canceled，且時段 `started_at` ≤ 現在（客戶、員工都適用） | transaction 內（鎖時段：`UPDLOCK`） |
| 50408 | 時間還沒到，不能算是爽約 | `@status` 為 no_show，且時段 `started_at` > 現在 | transaction 內（鎖時段：`UPDLOCK`） |
| 50499 | 未處理的狀態組合 | 通過前面所有檢查，卻沒有符合任何執行分支。正常不會發生，出現代表 SP 有漏寫的分支 | transaction 內 |

檢查順序：50401 → 50402 → 50404 → 50403 → 50405 → 50406 → 50407 → 50408 →（執行分支，都不符合時 50499）

時間規則：時段開始後（含開始那一刻）不能取消，只能記完課或爽約；開始前不能記爽約。完課沒有時間限制。

允許的狀態變更：

| 原狀態 | 改為 | 取消者 | 結果 |
|---|---|---|---|
| booked | canceled | client | 原時段取消，同時段重新開放一個 pending（`@new_booking_id` 回傳新編號） |
| pending / booked | canceled | employee | 只取消，不重新開放 |
| booked | completed | — | 記完課時間 |
| booked | no_show | — | 記爽約 |

鎖的順序：只鎖時段（booking）。客戶取消時以相同治療師與起訖時間新增 pending 時段，原時段被預約期間不可能有重疊的時段，所以不需要範圍鎖或重疊檢查。

## 操作紀錄（booking_log）

每支寫入 `booking` 的 SP 都要帶 `@operator`，並在同一個 transaction 內寫一筆 `booking_log`（`action`、操作前後狀態、操作者、時間，以及操作完成後的快照 `purchased_id`、`employee_id`、`started_at`、`ended_at`）。目前 `usp_create_booking`（create）、`usp_booking_client`（book）、`usp_reschedule_booking` 與 `usp_change_booking_purchase`（update）、`usp_change_status`（cancel / complete / no_show，客戶取消時另寫一筆新時段的 create）已實作；之後新增的 SP 也要比照辦理。

`update` 不改變狀態（`from_status` = `to_status`），而 `booking` 只保留新值，所以新值記在這筆 log 的快照欄位，舊值就是同一預約前一筆 log 的快照（`vw_booking_log_detail` 的 `prev_*` 欄位），不再寫進 `note`。使用者輸入的原因用選填參數 `@reason` 記在 `reason`；`note` 只放系統產生的說明。

## 常見的系統錯誤

沒被 SP 先擋下、由資料表 constraint 擋下時，會收到 SQL Server 內建錯誤，後端需另外處理：

| 代碼 | 意義 | 常見原因 |
|---|---|---|
| 515 | 欄位不可為 NULL | 參數傳 NULL，寫入 `NOT NULL` 欄位 |
| 547 | 違反 CHECK 或 FOREIGN KEY constraint | 錯誤訊息內含 constraint 名稱，例如 `ck_booking_status_purchased` |
| 1205 | Deadlock，交易被選為犧牲者 | 可重試整個交易 |
