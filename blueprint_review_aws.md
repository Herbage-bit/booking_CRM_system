# 自費物理治療預約與客戶管理系統 — 企畫書審閱與 AWS 架構建議

> 本文件根據 `blueprint.md` 撰寫，**原檔未做任何修改**。
> 內容包含：整體評估、流程梳理、設計建議、AWS 架構（補上原檔兩處 `[未定案]`）、預算估算、導入時程與給老師的討論清單。
> 文中的價格皆為**概估**（以東京區 `ap-northeast-1`、24 小時不關機為假設），實際請以 AWS Pricing Calculator 與帳單為準。

---

## 0. 總評（先講結論）

| 項目 | 評價 |
|---|---|
| 題目價值 | 好。預約、課程扣堂、業績抽成是真實營運會遇到的問題，有商業情境，不是玩具題。 |
| 範圍 | **偏大**。CRM、權限、備份、CI/CD、LINE 推播、LIFF、AI agent 全做，期末專案的時間可能不夠。建議分成 MVP 與加分項（見第 7 節）。 |
| AWS 可行性 | 可行，但**$100 預算是最大限制**。SQL Server 在 RDS 要算授權費，ALB 與 Public IPv4 也都會計費。不能 24 小時全開跑兩個月以上（見第 5 節）。 |
| 最大風險 | ① 預算燒太快 ② 病患資料屬個資，缺少加密與稽核的說明 ③ AI agent 直接寫入資料庫，需有確認機制 ④ RDS 上的 SQL Server 有幾項與本機不同的限制（第 3.4 節） |

---

## 1. 專案流程梳理

### 1.1 業務流程（建議寫進提案，老師比較容易看懂系統在做什麼）

```mermaid
flowchart TD
    A["新客戶來訪"] --> B["usp_add_client 建立個案"]
    B --> C["usp_purchase_course 購買課程"]
    C --> D["usp_booking 預約時段"]
    D --> E["系統於前一天推播 LINE 提醒"]
    E --> F{"客戶到院?"}
    F -->|"到院"| G["報到 checked_in"]
    F -->|"取消"| H["取消 cancelled"]
    F -->|"未到"| I["爽約 no_show"]
    G --> J["治療師填寫治療紀錄 → 完課 completed"]
    J --> K["扣 1 堂，剩餘堂數更新"]
    K --> L["業績與抽成列入報表"]
    H --> M["堂數回補，時段釋出"]
    I --> N["依院所規則決定是否扣堂"]
```

### 1.2 預約狀態機（原檔只有 `status NVARCHAR(10)`，沒有定義有哪些值）

```mermaid
stateDiagram-v2
    [*] --> booked: 預約成功
    booked --> checked_in: 報到
    booked --> cancelled: 取消
    booked --> no_show: 爽約
    checked_in --> completed: 治療完成
    completed --> [*]
    cancelled --> [*]
    no_show --> [*]
```

建議用 `CHECK` constraint 限制 `status` 只能是這 5 個值，並且在 stored procedure 內檢查合法的狀態轉換（例如 `completed` 不能再改回 `booked`）。

### 1.3 LINE 提醒與查詢流程

```mermaid
sequenceDiagram
    participant EB as EventBridge Scheduler
    participant API as FastAPI
    participant DB as SQL Server
    participant L as LINE Messaging API
    participant U as 客戶 LINE

    EB->>API: 每天 18:00 呼叫 /internal/send-reminders
    API-->>EB: 202 Accepted（立刻回應）
    API->>DB: 查詢明天且尚未發送提醒的預約
    API->>L: push message
    L->>U: 預約提醒
    API->>DB: 寫入 notification_log（避免重送）
    U->>API: 開啟 LIFF 查詢我的預約
    API->>API: 驗證 LINE ID token
    API->>DB: 以 client-api 身份查詢
```

---

## 2. 設計建議

### 2.1 資料庫（ER 與欄位）

| # | 問題 / 建議 | 原因與做法 |
|---|---|---|
| 1 | **`client ||--|| position` 關係畫錯** | 一個 position 可對應多位客戶，應為 `position ||--o{ client`。另外「客戶」其實不一定要放在 position 表，可以改成用 `client` 表本身代表客戶身份，`position` 只放員工職位，邏輯較乾淨。 |
| 2 | **缺少「治療師可預約時段」的表** | `usp_open_booking`（開啟預約時段）暗示有班表或時段概念，但 ER 沒有對應的 table。建議新增 `employee_schedule(schedule_id, employee_id, work_date, start_time, end_time)`；或預先產生 `slot` 表。否則無法判斷哪些時間可約。 |
| 3 | **業績要記「當時」的價格與抽成** | 課程定價與抽成日後會調整。`client_purchased` 應新增 `price_paid`、`commission_rate_snapshot`、`session_count_snapshot`，否則改價後舊業績會被連帶算錯。 |
| 4 | **`price` 與 `single_session_price` 重複** | `single_session_price = price / session_count` 可推算。若要保留，請在 mock data 明確定義（五堂 9500 → 單堂 1900）。 |
| 5 | **抽成的認列時點要寫清楚** | 建議：**課程完成（completed）當下**，依該堂的單堂價 × 抽成率，認列給「實際上課的治療師」。五堂課若由不同治療師上，也能正確分配。這件事請寫進提案，老師很可能會問。 |
| 6 | **防止重複預約** | 同一治療師同一時段只能有一筆有效預約。除了在 `usp_booking` 內檢查重疊，還要用交易加鎖（`UPDLOCK, HOLDLOCK`）或建立 filtered unique index（`WHERE status IN ('booked','checked_in')`），避免兩人同時預約造成 double booking。 |
| 7 | **剩餘堂數要有單一計算來源** | 剩餘堂數 = `session_count` − 狀態為 `booked / checked_in / completed` 的預約數。建議做成 view 或 function（例如 `fn_get_client_purchased` 內回傳），不要在前端自己算。預約前要在交易內檢查剩餘堂數 > 0。 |
| 8 | **`therapy_record NVARCHAR(150)` 太短** | 治療紀錄通常會超過 150 字，建議改 `NVARCHAR(MAX)` 或至少 2000。 |
| 9 | **拼字與命名** | `refund_reseaon` → `refund_reason`。`therapy_list.resigned_on` 對課程來說應改為 `discontinued_on`（停售日）。`commission_rate DECIMAL(10,2)` 抽成率改 `DECIMAL(5,4)` 較合理。`clinic.closed_on` 的註解寫「是否還有營業」，但型別是 DATE，建議註解改為「結束營業日，NULL 表示營業中」。 |
| 10 | **唯一性與索引** | `client.line_id` 建 filtered unique index（`WHERE line_id IS NOT NULL`）；`client.phone` 在同院所內唯一；`booking(employee_id, start_at)`、`booking(purchased_id)`、`booking(start_at)` 建索引（日曆查詢最常用）。 |
| 11 | **稽核欄位** | 每張表加 `created_at`、`updated_at`，`booking` 與 `client_purchased` 加 `rowversion`（樂觀鎖），避免兩位員工同時修改同一筆資料互相覆蓋。 |
| 12 | **時區** | `DATETIME2` 不含時區。**RDS for SQL Server 的時區只能在建立執行個體時指定，之後無法更改**。建立時請選 `Taipei Standard Time`，否則 `SYSDATETIME()` 會是 UTC，預約時間與報表日期可能差 8 小時。 |
| 13 | **LINE 綁定流程** | `line_id` 註解寫「未來會綁定」，建議現在就定義：客戶在 LIFF 輸入手機號碼 + 一次性驗證碼（由櫃台提供），後端驗證後寫入 `line_id`。不要只憑手機號碼直接綁定，否則別人可冒用他人預約資料。 |
| 14 | **新增通知紀錄表** | `notification_log(log_id, booking_id, type, sent_at, status, error_message)`，用來避免重複推播、追蹤失敗，也能算每月使用了多少則 LINE 訊息。 |

**mock data 補充建議**：目前只有治療師資料。建議再用一支可重複執行的 Python 腳本（Faker）產生：約 90 位客戶、約 3 個月的購買與預約紀錄、含取消與爽約的比例，這樣業績報表與日曆畫面才有資料可展示。腳本請放進 repo（`/db/seed/`）。

### 2.2 權限設計

原檔的設計方向正確（最小權限），但有幾個地方需要調整：

1. **`sysadmin` 是 SQL Server 內建的固定伺服器角色名稱，且 RDS 不提供 sysadmin 權限。** RDS 的主要使用者不是真正的 sysadmin。建議把角色命名改為 `admin-api`、`employee-api`、`client-api`，並在提案中註明「RDS 上沒有 sysadmin」。
2. **名稱含 `-` 的 login / user 在 T-SQL 要加方括號**（`[employee-api]`），建議改用底線（`employee_api`）省事。
3. **「只能存取自己資料」光靠 DB login 做不到。** API 對 DB 通常是用連線池，DB 看到的永遠是同一個 login，不知道網頁上登入的是誰。建議兩層設計：
   - **應用層**：FastAPI 以 JWT 識別使用者（員工以帳號密碼，客戶以 LINE ID token），每個 endpoint 檢查角色。
   - **資料層**：使用 SQL Server **Row-Level Security**，API 每次請求開始時執行 `EXEC sp_set_session_context 'employee_id', @id`，RLS 的 predicate 讀取 `SESSION_CONTEXT` 過濾資料列。這是本專案很好的技術亮點。
   - 同時**不授權直接寫入 table**，改為只授權 `EXECUTE` 在 stored procedure 上（符合你原本「以 stored procedure 寫入」的設計）。
4. 建議增加一個 **`manager`（店長）角色**：可看自己院所所有治療師的預約與業績，不能看其他院所。因為「三家分院」的設計，若所有員工只能看自己，就沒有人能看分院報表。
5. 員工密碼一律 `bcrypt`/`argon2` 雜湊儲存，不要放明碼。

### 2.3 後端（FastAPI）

- **連線驅動**：SQL Server 用 `pyodbc` + **ODBC Driver 18**。Docker image 需要自己安裝 `msodbcsql18`（`python:3.12-slim` 不含）。Driver 18 預設要求加密連線，連 RDS 時請設定 `Encrypt=yes`，並安裝 RDS 的 CA bundle 或設定 `TrustServerCertificate`（正式做法是載入 CA）。
- **必備 endpoint**：`GET /health`（給 ALB health check 用，不要查資料庫，或另外做 `/health/db`）、`POST /webhook/line`（LINE webhook，驗證 `X-Line-Signature`）、`POST /internal/send-reminders`（給排程呼叫，用 secret header 驗證）。
- **Server**：正式環境用 `gunicorn -k uvicorn.workers.UvicornWorker`，不要只用 `uvicorn --reload`。
- **設定與機密**：LINE channel secret / access token、DB 密碼不要寫在程式碼或 image 內，用環境變數，由 ECS 從 SSM Parameter Store 注入。
- **資料庫 migration**：stored procedure 與 view 不適合用 Alembic 管理。建議自己維護 `/db/migrations/001_xxx.sql` 依序執行，並用一張 `schema_version` 表記錄已執行版本。
- **本機開發**：用 `docker compose` 同時跑 FastAPI 與 `mcr.microsoft.com/mssql/server:2022`，與雲端環境一致。

### 2.4 前端（React / Vite）

- 「React/Vite、Node.js」：Vite build 後是**純靜態檔案**，部署後不需要 Node.js 執行環境，Node.js 只用在開發與 CI build。提案中建議寫清楚，避免老師誤會需要一台跑 Node 的伺服器。
- 日曆畫面（你的截圖是「每位人員一欄」的檢視）可用 **FullCalendar** 的 `resource-timegrid`（resource 為治療師），不需要自己刻。注意 FullCalendar 的 resource 外掛部分為付費授權（Scheduler），請先確認授權是否符合課程用途；替代方案有 `react-big-calendar` 搭配自訂 resource 欄位。
- 資料請求建議用 TanStack Query，處理快取與重新整理。
- 同一個 React 專案內增加 `/liff/*` 路由給客戶使用，與員工後台共用同一個網域，LIFF 的 Endpoint URL 就填 CloudFront 網址。
  - （2026-12-09 實作時調整）改成同一個 Vite 專案的**第二個入口** `liff.html`（`src/liff/`），與員工後台分開打包；Endpoint URL 填 `https://<網域>/liff.html`。不用 `/liff/*` 子路徑：CloudFront 對找不到的路徑會回員工後台的 `index.html`。
- 截圖來源是現成產品（reservalue），簡報時請標明「參考畫面」。

### 2.5 LINE 整合

- **LINE Login channel 與 Messaging API channel 必須建立在同一個 Provider 底下**，否則 LIFF 取得的 `userId` 與推播用的 `userId` 不相同，會無法綁定。
- LIFF 與 webhook 都**必須是 HTTPS**，這決定了 AWS 架構需要 CloudFront（見第 3 節）。
- 推播訊息有**每月則數上限**（免費方案額度有限，請查你所在地區目前的規則）。提醒策略建議只在「預約前一天」發一次，並用 `notification_log` 避免重複，以免展示前把額度用完。
- 加好友事件（`follow`）可作為綁定流程的入口。

### 2.6 AI agent（購課、入課、銷課）

- 建議做成 **tool calling（function calling）**：模型不直接碰 DB，而是呼叫後端既有的函式。工具清單建議：`search_client`、`get_client_purchased`、`list_available_slots`、`purchase_course`、`create_booking`、`cancel_booking`、`check_in`。
- **所有寫入類工具都要「先確認再執行」**：模型先回覆「要為王小姐購買徒手治療五堂（9500 元），確認嗎？」，使用者按下確認按鈕後才真正呼叫。避免模型誤解語意造成資料錯誤。
- **權限沿用登入者身份**：agent 呼叫工具時使用該員工的 JWT 與 RLS，agent 不應該有比使用者更大的權限。
- 記錄每次 tool call（誰、問什麼、呼叫了什麼、結果）到資料表或 CloudWatch，可作為稽核，也方便 demo。
- 名詞釐清：「入課」我理解為「預約/報到」，「銷課」為「完課扣堂」，請在提案內對應到 stored procedure 名稱。

### 2.7 資安與個資

治療紀錄屬於健康相關個資，建議在提案中加一段「資安考量」，這在 AWS 課程中是加分項：

- RDS 開啟 **儲存加密（KMS）**，連線強制 TLS。
- DB 放在 private subnet，**不開放公網**；Security Group 只允許 ECS 的 SG 連入 1433。
- ALB 只接受來自 CloudFront 的流量（見第 3.3 節）。
- IAM 使用最小權限、不使用 root、啟用 MFA。
- 所有機密存放 SSM Parameter Store（SecureString）。
- 模擬資料使用虛構姓名與電話，不要放真實個案資料。

---

## 3. 整合 AWS 架構（補上原檔 `[未定案]`）

### 3.1 服務選型總表

| 功能 | AWS 服務 | 選這個的原因 |
|---|---|---|
| 前端靜態網站 | **S3 + CloudFront** | Vite build 輸出是靜態檔。CloudFront 免費提供 `*.cloudfront.net` 的 HTTPS，**不需要買網域**就能滿足 LIFF 與 LINE webhook 的 HTTPS 要求。 |
| API 入口 | **CloudFront（`/api/*` 轉 ALB）** | 前後端同一個網域，不用處理 CORS，也能讓 LINE webhook 用 HTTPS。 |
| 負載平衡 | **Application Load Balancer** | 提供 health check、之後可水平擴充；ECS 與 ALB 是 AWS 課程常見組合。 |
| 後端容器 | **ECR + ECS on Fargate** | 你本來就要 Docker 化，Fargate 不用管 EC2。 |
| 資料庫 | **RDS for SQL Server（Express edition）** | 保留 T-SQL、stored procedure、function、view，不用改寫成別種資料庫。 |
| 每日備份 | **RDS 自動備份 + 手動 Snapshot**（可選：AWS Backup） | Express 沒有 SQL Agent，無法排 SQL Agent job，改用 RDS 內建的備份視窗，免費額度內（備份儲存量不超過 DB 大小）不另外收費。 |
| 本機 DB 搬上雲 | **S3 + RDS 原生備份還原（`SQLSERVER_BACKUP_RESTORE` option group）** | 對應你寫的「資料庫 backup 後部署上 AWS」，把本機 `.bak` 上傳 S3 後用 `rds_restore_database` 還原。 |
| 定時提醒 | **EventBridge Scheduler** | 不用自己管 cron 主機，支援時區設定（Asia/Taipei）。 |
| 機密管理 | **SSM Parameter Store（SecureString）** | 標準參數免費；Secrets Manager 每個機密約每月 $0.4，可選。 |
| CI/CD | **GitHub Actions + IAM OIDC** | 不需要把 AWS access key 存進 GitHub，用短期憑證，是目前建議做法。 |
| 日誌與監控 | **CloudWatch Logs / Alarms** | ECS 容器日誌、ALB 5xx、RDS CPU 與儲存空間的告警。 |
| 成本控管 | **AWS Budgets** | 設定 $30 / $60 / $80 的通知，**第一天就要設**。 |
| AI agent | **Amazon Bedrock（Converse API）** | 模型選擇見第 3.5 節。 |
| 身份與權限 | **IAM** | ECS Task Role、Task Execution Role、GitHub OIDC Role，全部最小權限。 |

### 3.2 架構圖（取代原檔第二個 `[未定案]`）

![AWS 部署架構圖](./images/aws_architecture.drawio.svg)

> 原始檔：[`aws_architecture.drawio`](./aws_architecture.drawio)。上圖為 `.drawio.svg`，可直接用 draw.io 開啟編輯。

<details>
<summary>文字版架構圖（Mermaid）</summary>

```mermaid
graph LR
    subgraph users["使用者"]
        staff["員工 / 管理員<br/>瀏覽器"]
        client["客戶<br/>LINE App 與 LIFF"]
    end

    line["LINE Platform<br/>Messaging API / LIFF"]
    gh["GitHub Actions"]

    subgraph aws["AWS Region ap-northeast-1"]
        cf["CloudFront"]
        s3["S3<br/>React 靜態檔"]
        eb["EventBridge Scheduler<br/>每日提醒"]
        ecr["ECR"]
        ssm["SSM Parameter Store"]
        bedrock["Amazon Bedrock"]
        cw["CloudWatch"]
        s3bak["S3<br/>.bak 與匯出備份"]

        subgraph vpc["VPC"]
            subgraph pub["Public Subnets 2 AZ"]
                alb["ALB"]
                ecs["ECS Fargate<br/>FastAPI container"]
            end
            subgraph priv["Private Subnets 2 AZ"]
                rds[("RDS SQL Server<br/>Express")]
            end
        end
    end

    staff -->|"HTTPS"| cf
    client -->|"LIFF HTTPS"| cf
    cf -->|"/*"| s3
    cf -->|"/api/*"| alb
    line -->|"webhook"| cf
    alb --> ecs
    ecs -->|"1433 only from ECS SG"| rds
    ecs -->|"push message"| line
    ecs --> bedrock
    ecs -.->|"讀取機密"| ssm
    ecs -.->|"logs"| cw
    eb -->|"HTTPS 呼叫 /internal/send-reminders"| cf
    rds -.->|"自動備份 / 原生備份"| s3bak
    gh -->|"build and push"| ecr
    gh -->|"s3 sync + invalidation"| s3
    gh -->|"update service"| ecs
    ecr -.->|"pull image"| ecs
```

</details>

### 3.3 網路與安全設計重點

1. **VPC**：2 個 AZ，每個 AZ 一個 public subnet 與一個 private subnet。ALB 需要至少 2 個 AZ；RDS 的 DB subnet group 也要求至少 2 個 AZ。
2. **不要建 NAT Gateway**（每月約 $32 起跳，會吃掉預算）。做法：
   - ECS task 放在 **public subnet 並配置 public IP**，這樣可以直接連到 LINE API、ECR、Bedrock，但 Security Group 只允許來自 ALB 的流量，外部無法直接連入。
   - RDS 放在 private subnet，不需要連外。
3. **ALB 只接受 CloudFront**：ALB 的 Security Group 使用 AWS 提供的 CloudFront managed prefix list（`com.amazonaws.global.cloudfront.origin-facing`）；再讓 CloudFront 回源時帶一個自訂 header（secret），ALB listener rule 檢查 header，雙重保護。
4. **誠實說明限制**：沒有自己的網域時，CloudFront → ALB 這一段只能走 HTTP（因為 ALB 無法對 `*.elb.amazonaws.com` 簽發 ACM 憑證）。提案中請註明「正式環境應購買網域 + Route 53 + ACM 讓全程 HTTPS」，這會是加分的回答。若老師要求全程 HTTPS，網域約每年 $10–15 美元。
5. **Security Group 規則**：
   - ALB SG：80 來自 CloudFront prefix list
   - ECS SG：8000 來自 ALB SG
   - RDS SG：1433 來自 ECS SG（開發階段需要用 SSMS 連線時，可臨時加入你自己的 IP，用完立刻移除）

### 3.4 RDS for SQL Server 與本機的差異（容易踩雷）

| 項目 | 說明 |
|---|---|
| 版本與授權 | 建議 SQL Server 2022 Express，授權費已包含在 RDS 價格內（License Included）。 |
| 容量與資源限制 | Express 單一資料庫上限約 10 GB、記憶體約 1 GB。mock data 與期末展示綽綽有餘，但要在提案中說明「正式營運可升級 Standard」。 |
| 不支援 Multi-AZ | Express 為單一 AZ，不提供高可用。若老師要求展示高可用，可說明升級路徑，不建議為了展示而實際開啟（費用會倍增）。 |
| 沒有 SQL Agent | 無法在資料庫內排程。因此你的「每日固定時段備份」改用 **RDS 自動備份視窗**；提醒與報表排程改用 EventBridge。 |
| 沒有 sysadmin | RDS 的 master user 不是 sysadmin，部分系統預存程序與設定無法使用，詳見 2.2。 |
| 時區 | 建立時必須指定 `Taipei Standard Time`，之後無法修改。 |
| 備份還原 | 使用 option group 的 `SQLSERVER_BACKUP_RESTORE` 搭配 S3 與 IAM role，才能還原本機的 `.bak`。 |
| 備份時間點 | 備份視窗以 UTC 設定。台北凌晨 3:00 = UTC 19:00（前一天），請設定為 `19:00-20:00`。 |
| 備份保留 | 自動備份保留期預設 7 天，可設 1–35 天。展示前建議再手動建立 Snapshot 當保險。 |

### 3.5 AI agent 在 AWS 上的做法

- 以 **Bedrock Converse API 的 tool use** 在 FastAPI 內實作（`POST /api/agent/chat`），**不需要用 Bedrock Agents** 服務，後者設定較複雜且較難除錯。
- ECS Task Role 加上 `bedrock:InvokeModel` / `bedrock:Converse` 權限，並**限制到特定模型 ARN**。
- **模型與預算**：請先在 Bedrock 主控台確認模型在你的區域是否可用，並確認 **AWS credits 是否適用於該模型**（部分第三方模型的計費方式可能不適用免費額度）。若不適用，優先考慮 Amazon 自家的 Nova 系列（Micro / Lite），價格低且屬於 AWS 自家服務。這是我無法替你確認的部分，請在帳單頁面或詢問老師後決定。
- 用量控制：設定每位使用者每日請求上限、限制回覆長度（`maxTokens`），避免意外消耗預算。

---

## 4. CI/CD 流程（補充原檔第 4 項）

```mermaid
flowchart LR
    push["git push main"] --> ga["GitHub Actions"]
    ga --> oidc["OIDC 取得 AWS 短期憑證"]
    oidc --> fe["前端: npm ci → vite build"]
    oidc --> be["後端: docker build"]
    fe --> s3["aws s3 sync"] --> inv["CloudFront invalidation"]
    be --> ecr["push to ECR"] --> ecs["ECS update-service 滾動更新"]
    ecs --> chk["ALB health check 通過才切換"]
```

建議重點：

- **兩個 workflow 分開**：`frontend.yml`（只在 `frontend/**` 變更時觸發）與 `backend.yml`（只在 `backend/**` 變更時觸發），節省時間與 Actions 分鐘數。
- **使用 GitHub OIDC**，在 AWS 建立 IAM Identity Provider 與 role，並在 trust policy 限制只有你的 repo 與 `main` 分支能 assume。**不要**把長期 access key 放進 GitHub Secrets。
- image tag 使用 git commit SHA，不要只用 `latest`，方便回滾。
- ECS 使用滾動更新（minimum healthy percent 100），並啟用 **deployment circuit breaker**，新版本啟動失敗會自動回滾。
- 資料庫 migration 建議以**手動觸發**的獨立 workflow 執行（避免一次 push 就改動資料庫結構），可用一次性的 ECS `run-task` 執行 migration 容器，因為 RDS 在 private subnet，GitHub runner 連不到。
- 加分項：在 workflow 加入 `pytest`、`eslint` 步驟，測試失敗就不部署。

---

## 5. 預算估算（$100 免費額度）

### 5.1 方案 A（建議）：ECS Fargate + ALB + RDS Express

以下為東京區、**全程 24 小時運行**的概估：

| 項目 | 規格假設 | 月費概估（USD） |
|---|---|---|
| RDS SQL Server Express | db.t3.small，單 AZ，20 GB gp3，已含授權 | 約 30–40 |
| ALB | 1 個，低流量 | 約 18–22 |
| Public IPv4 位址 | ALB 2 個 + Fargate 1 個，每個約 $3.65 | 約 11 |
| ECS Fargate | 0.25 vCPU / 0.5 GB，1 個 task | 約 11 |
| CloudFront / S3 / ECR | 低流量 | 約 1–3 |
| CloudWatch Logs、SSM、EventBridge | 低用量 | 約 1–3 |
| Bedrock（AI agent） | 測試與 demo 用量 | 約 1–5 |
| **合計** | | **約 70–95 / 月** |

> 結論：**若 24 小時全開，$100 只夠撐大約 1 個月多一點**。所以不能「做專案的整學期都開著」。

### 5.2 控制成本的做法（重點）

1. **開發全部在本機（docker compose）完成**，只有整合測試與最後 2–3 週才部署到 AWS。
2. 不用時：
   - ECS service 的 desired count 調成 **0**（Fargate 不計費）
   - RDS **Stop**（停止期間不收執行個體費，但儲存仍計費；注意 RDS 停止最多 7 天會被自動重新啟動）
   - ALB 與 Public IPv4 就算沒流量仍會計費，**長時間不用就刪除 ALB**。
3. **強烈建議用 IaC（Terraform 或 CloudFormation / CDK）**：一鍵建立、一鍵銷毀。每次 demo 前 `apply`、結束後 `destroy`，成本可壓到原本的 1/3 以下，也能當作提案的技術亮點。若時間不夠，至少手動保存一份「建置步驟清單」。
4. 第一天就設定 **AWS Budgets** 與帳單警示（$30 / $60 / $80）。
5. **不要開**：NAT Gateway、Multi-AZ RDS、WAF、Aurora、不必要的 EC2 與未綁定的 Elastic IP（都會持續計費）。
6. 驗收完成後，**把所有資源刪除並確認帳單**，以免超出額度後被扣款。

### 5.3 方案 B（若預算吃緊）：EC2 單機 + RDS

用一台 EC2（t3.small）以 docker compose 跑 FastAPI + Nginx，省下 ALB 與 Fargate 的費用，約可省 $15–20/月。缺點：沒有負載平衡與滾動更新、較難展示 AWS 服務整合、需自行管理 OS。**除非預算真的不夠，否則建議用方案 A**，課程成果展示也比較完整。

---

## 6. 建議的專案時程

| 階段 | 工作 | 在哪裡做 |
|---|---|---|
| 1 | 定案 ER、建 DB、stored procedure / function / view、seed data 腳本 | 本機 |
| 2 | FastAPI（登入、預約、購課、報表）+ React 日曆畫面 | 本機 |
| 3 | 權限（JWT + RLS）、Docker 化、docker compose | 本機 |
| 4 | 建 AWS 帳號基礎：IAM、Budgets、VPC、RDS、還原 `.bak` | AWS（開始計費） |
| 5 | ECR / ECS / ALB / S3 / CloudFront 上線、連通測試 | AWS |
| 6 | GitHub Actions CI/CD | AWS |
| 7 | LINE 綁定、推播提醒、LIFF 查詢 | AWS + LINE |
| 8 | AI agent（加分項） | AWS |
| 9 | 備份還原演練、壓力與錯誤情境測試、簡報 | AWS |

建議**階段 4 之後才開始產生 AWS 費用**，並盡量把 4–9 壓縮在 3–4 週內。

---

## 7. 範圍分級（MVP / 加分項）

| 等級 | 項目 |
|---|---|
| **必做（MVP）** | 日曆預約、購課 / 約課 / 報到 / 取消、業績報表、員工與客戶權限、Docker 化、部署上 AWS（S3 + CloudFront + ECS + RDS）、每日自動備份 |
| **應做** | CI/CD（GitHub Actions）、LINE 預約提醒推播、LIFF 查詢預約、CloudWatch 監控與 Budgets |
| **加分** | AI agent、RLS、IaC（Terraform）、自訂網域 + 全程 HTTPS、備份還原演練（PITR） |

若時間緊迫，AI agent 可以先降級為「僅查詢類工具」（唯讀），風險最低；寫入類工具有餘力再做。

---

## 8. 下週與老師討論的問題清單

1. **預算**：$100 額度若無法支撐 24 小時運行，是否接受「只在 demo 與驗收期間部署」？
2. **資料庫**：以 SQL Server Express on RDS 實作，是否可行？是否要求展示 Multi-AZ 或 Read Replica？
3. **網域與 HTTPS**：是否必須有自訂網域與全程 HTTPS？還是 CloudFront 預設網域即可？
4. **IaC**：是否要求或加分使用 Terraform / CloudFormation？
5. **AI agent**：期末評分是否看重？Bedrock 模型是否被 credits 涵蓋？
6. **LINE 整合**：LINE 屬於第三方服務，驗收時是否可用測試帳號 demo？
7. **評分重點**：課程是否有指定必須使用的 AWS 服務（例如 Auto Scaling、Lambda、SQS、VPC 設計）？有的話我可以調整架構納入。

---

## 9. 本文件對 `blueprint.md` 兩處 `[未定案]` 的建議填入內容

### 「整合 AWS 架構」可直接貼入的摘要

> 前端以 Vite 打包後部署至 **S3**，透過 **CloudFront** 提供 HTTPS 與全球快取；後端 FastAPI 以 **Docker** 容器化，映像檔存放於 **ECR**，運行於 **ECS Fargate**，前方由 **ALB** 負載平衡，並僅接受來自 CloudFront 的流量。資料庫採用 **RDS for SQL Server（Express）**，置於 **private subnet**，啟用儲存加密，並以 **RDS 自動備份**於每日固定時段備份（含手動 Snapshot 與 S3 原生備份）。LINE 預約提醒由 **EventBridge Scheduler** 每日觸發後端推播。機密由 **SSM Parameter Store** 管理，日誌與告警使用 **CloudWatch**，成本以 **AWS Budgets** 監控。CI/CD 使用 **GitHub Actions** 透過 **OIDC** 取得 AWS 短期憑證，自動建置並部署前後端。AI agent 透過 **Amazon Bedrock** 以 tool use 實作。

### 「放上 AWS 後的架構」

請直接使用本文件 3.2 節的架構圖。
