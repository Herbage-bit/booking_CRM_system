# API 說明：日曆功能的資料流向

以目前實作的日曆畫面為例，逐一說明資料從畫面、API 到 SQL Server 經過哪些檔案，以及每一層做了什麼。偏重 DBA 與雲端工程師需要了解的部分：連線、參數化查詢、交易與鎖、錯誤代碼、權限。

- 0：各流程共用的部分（先看這節）
- 1：顯示日曆預約、開課畫面（讀取：view）
- 2：變更預約狀態流程：完課、未到課、取消（寫入：SP）
- 3：治療師開課、約課流程（寫入：SP；約課前的查詢：view + function）
- 4：總整理

程式碼節錄自實際檔案，為了閱讀有刪減（以 `...` 表示）。檔案行號會隨改動變化，所以本文件以檔案與函式名稱標示位置。

---

## 0. 共通部分

### 0-1 各層檔案

```
瀏覽器（React）                                    後端（FastAPI）                          SQL Server
pages/、components/ ─→ api/queries.ts ─→ api/client.ts ─→ main.py ─→ routers/*.py ─→ db.py ─→ view / function / SP
     畫面與按鈕          快取、讀寫動作      送 HTTP          組裝 API    檢查參數、組 SQL   連線、執行
```

| 層 | 檔案 | 角色 |
|---|---|---|
| 畫面 | `frontend/src/pages/CalendarPage.tsx`、`frontend/src/components/*.tsx` | 日曆、詳情抽屜、對話框、按鈕 |
| 前端規則 | `frontend/src/lib/bookingRules.ts` | 按鈕何時停用（只是方便使用，最終以 SP 檢查為準） |
| 讀寫動作 | `frontend/src/api/queries.ts` | TanStack Query：讀取用 `useQuery`，寫入用 `useMutation` |
| HTTP | `frontend/src/api/client.ts` | `fetch`、帶操作者 header、把錯誤轉成 `ApiError` |
| 開發代理 | `frontend/vite.config.ts` | 開發時把 `/api` 轉給 `localhost:8000`；上線後由 CloudFront 轉給後端 |
| API 組裝 | `backend/app/main.py` | 建立 app、註冊錯誤處理、掛上各 router |
| 路由 | `backend/app/routers/bookings.py`、`clients.py`、`masters.py` | 每支 API 的實作 |
| 請求格式 | `backend/app/schemas.py` | 檢查 request body（Pydantic） |
| 操作者 | `backend/app/deps.py` | 目前操作者（開發模式從 header 讀，之後換 JWT） |
| 資料庫存取 | `backend/app/db.py` | `run`（查詢）、`call_procedure`（呼叫 SP） |
| 錯誤代碼 | `backend/app/errors.py` | SP 的 `THROW 5xxxx` → HTTP 狀態碼 |
| 設定 | `backend/app/config.py`、`backend/.env` | 連線字串、`AUTH_MODE` |

### 0-2 API 怎麼連到 SQL Server

```
FastAPI (Python) → pyodbc → ODBC Driver 18 for SQL Server → TCP 1433 → SQL Server (booking_sys)
```

連線字串放在 `backend/.env`（不進 git），由 `config.py` 讀入：

```
DB_CONNECTION_STRING=Driver={ODBC Driver 18 for SQL Server};Server=localhost;Database=booking_sys;Trusted_Connection=yes;TrustServerCertificate=yes;
```

`db.py`：

```python
pyodbc.pooling = True                     # ODBC 連線池：關掉的連線還回池子重用

def _connect() -> pyodbc.Connection:
    # autocommit：transaction 由 SP 自己管理
    return pyodbc.connect(settings.db_connection_string, autocommit=True)
```

- **連線池**：每個請求都會「開連線 → 執行 → 關連線」，關掉其實是還回池子。從 SQL Server 端追蹤，重用連線前會看到 `sp_reset_connection`。
- **`autocommit=True`**：Python 不開交易，交易邊界完全在 SP 裡（`BEGIN TRAN` / `COMMIT` / `ROLLBACK`），不會出現 API 開了交易卻忘記 commit、一直鎖著表的情況。
- **目前的權限**：`Trusted_Connection=yes` 是用開發者本人的 Windows 帳號登入，本機多半是 sysadmin。API 專用帳號 `booking_app_api`（員工後台，資料庫內的 user 是 `app_api`）與 `booking_client_api`（LIFF，user `client_api`）由 `db/security/setup_logins.sql` 建立，後端尚未改用（見第 4 節的權限對照）。
- **上 AWS 時要改**：
  - 改成 `Server=<RDS endpoint>;UID=...;PWD=...`，密碼放在 SSM Parameter Store，容器啟動時注入環境變數。
  - RDS 放在 private subnet，Security Group 只開 1433 給後端的 Security Group。
  - 拿掉 `TrustServerCertificate=yes`，改成信任 RDS 的 CA 憑證。
  - SP 用 `SYSDATETIME()` 判斷「現在」，前端送的也是不帶時區的本地時間，所以資料庫時區必須是台北。RDS for SQL Server 的時區要在建立執行個體時選定，建立後不能改。

### 0-3 讀取：`db.run`

```python
def run(sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
    conn = _connect()
    try:
        cursor = conn.cursor()
        cursor.execute(sql, list(params))          # SQL 與參數分開送出
        first = None
        while True:                                # 讀完所有結果集（見下方說明）
            if cursor.description is not None and first is None:
                first = _rows(cursor)              # 每一列轉成 {欄位名: 值}
            if not cursor.nextset():
                break
        return first or []
    except pyodbc.Error as exc:
        business = parse_db_error(exc)             # 5xxxx → BusinessError
        if business is not None:
            raise business from exc
        logger.exception("database error")         # 其他錯誤只寫 log
        raise DatabaseError() from exc
    finally:
        conn.close()                               # 還回連線池
```

- **參數一律用 `?` 綁定**：值不會拼進 SQL 字串，不會被 SQL injection；SQL Server 也會當成參數化查詢，同一個查詢形狀可以重用執行計畫。
- **讀完所有結果集**：SP 的 THROW 有時要讀到後面的結果集才會變成 Python 例外，不讀完的話錯誤可能被吞掉，API 會誤回成功。

### 0-4 寫入：`db.call_procedure`

```python
def call_procedure(name, params, outputs=None):
    if not name.isidentifier():                    # SP 名稱、參數名稱只能是識別字
        raise ValueError(name)
    ...
    declares = "".join(f"DECLARE @o_{k} {t}; " for k, t in outputs.items())
    args = [f"@{k} = ?" for k in params] + [f"@{k} = @o_{k} OUTPUT" for k in outputs]
    select = " SELECT " + ", ".join(f"@o_{k} AS {k}" for k in outputs) + ";" if outputs else ""
    sql = f"SET NOCOUNT ON; {declares}EXEC dbo.{name} {', '.join(args)};{select}"

    rows = run(sql, list(params.values()))
    return rows[0] if rows else {}
```

- 用具名參數（`@booking_id = ?`）呼叫，SP 調整參數順序也不會錯位。
- pyodbc 不支援 OUTPUT 參數，所以用 DECLARE 變數接值，再 SELECT 出來（例子見 3-1）。

router 用 `from .. import db` 匯入這個模組：`..` 是上一層的 `app/`，所以 `db` 就是 `app/db.py`，`db.run`、`db.call_procedure` 就是這個檔案裡的兩個函式。

### 0-5 錯誤代碼：SP → 畫面

```
SQL Server  THROW 50403, N'預約不存在或已結束', 1
   ↓ SP 的 CATCH：ROLLBACK，再 THROW
pyodbc      pyodbc.Error："[SQL Server]預約不存在或已結束 (50403)"
   ↓ db.py：except pyodbc.Error → parse_db_error
errors.py   用正規表示式取出代碼；≥ 50000 是業務錯誤 → BusinessError
   ↓ 依代碼決定 HTTP 狀態
main.py     business_error_handler → {"code": 50403, "message": "預約不存在或已結束"}
   ↓
client.ts   !response.ok → throw new ApiError(status, code, message)
   ↓
畫面        message.error(...) 顯示 SP 寫的中文訊息
```

`errors.py` 的對應規則：

| 代碼 | HTTP | 意義 |
|---|---|---|
| 50001、50108、50201、50301、50401、50701、50801 | 403 | 操作者不存在或已離職（各 SP 的第一個檢查） |
| 50101、50206、50302 | 404 | 網址上的資源不存在 |
| 其他 ≥ 50000 | 409 | 業務規則不允許（重疊、堂數用完等） |
| < 50000（系統錯誤） | 500 | 只寫進後端 log，畫面只顯示「資料庫發生錯誤」，不外流內部訊息 |

代碼定義見 `db/error_codes.md`，每支 SP 一個 100 碼的區段。

### 0-6 目前操作者

寫入的 API 都有 `operator: CurrentEmployee` 參數（`deps.py`）：

```python
def get_current_employee(x_dev_employee_id: Annotated[int | None, Header()] = None) -> int:
    if settings.auth_mode != "dev":
        raise HTTPException(status_code=401, detail="尚未登入")
    if x_dev_employee_id is None:
        raise HTTPException(status_code=401, detail="請先選擇目前操作者")
    return x_dev_employee_id      # 員工是否存在、是否在職由各 SP 檢查
```

前端 `client.ts` 每次請求都把畫面右上角選的操作者放進 header `X-Dev-Employee-Id`。這個值會傳給 SP 的 `@operator`，最後寫進 `booking_log.operator`。登入完成後只要把這個函式換成驗證 JWT，router 不用改。

---

## 1. 顯示日曆預約、開課畫面

### 1-1 顯示當週的預約時段

以「打開日曆，看到 2026/11/30（一）到 12/6（日）台北分院的時段」為例。

```
CalendarPage.tsx ─→ queries.ts ─→ client.ts ─→ vite proxy ─→ main.py ─→ bookings.py ─→ db.py ─→ vw_booking_detail
      ↑                                                                                       │
      └──────────────────────────── JSON（一列一個時段）←─────────────────────────────────────┘
```

#### ① 算出「這週」的範圍：`CalendarPage.tsx`

```tsx
const { clinicId } = useAppSettings()                  // 上方選的分院（存在 localStorage），台北 = 1
const [view, setView] = useState<CalendarView>('week') // 預設週檢視
const [date, setDate] = useState(() => new Date())     // 今天

const rangeStart = dayjs(date).startOf(view === 'day' ? 'day' : 'week')  // 2026-11-30 00:00
const rangeEnd = rangeStart.add(1, view)                                  // 2026-12-07 00:00
```

- 一週從週一開始，是 `lib/dayjs.ts` 的 `weekStart: 1` 設定的。
- 範圍是「起點含、終點不含」，和 SQL 的 `>= AND <` 一致。
- 按「下一週」時 `onNavigate={setDate}` 改掉 `date`，React 用新的日期重算這段，就會查下一週。

#### ② 決定要查什麼：`CalendarPage.tsx`

```tsx
const CALENDAR_STATUSES: BookingStatus[] = ['pending', 'booked', 'completed', 'no_show']  // 已取消的不放上日曆

const bookings = useBookings({
  from: toApi(rangeStart),     // '2026-11-30T00:00:00'（不帶時區的本地時間）
  to: toApi(rangeEnd),         // '2026-12-07T00:00:00'
  clinic_id: clinicId,         // 1
  status: CALENDAR_STATUSES,
})
```

#### ③ 快取與查詢：`api/queries.ts`

```ts
export function useBookings(filter: BookingFilter) {
  return useQuery({
    queryKey: ['bookings', filter],           // 查詢條件就是快取的 key
    queryFn: () => api<Booking[]>('/bookings', { query: { ...filter } }),
    placeholderData: (previous) => previous,  // 換週時先顯示上一週，新資料到了再換掉
  })
}
```

同一組條件查過就放進快取。寫入成功後會讓 `['bookings']` 開頭的快取過期，日曆自動重新查詢。

#### ④ 送出 HTTP 請求：`api/client.ts`

```ts
function buildUrl(path, query) {           // 陣列展開成同名參數重複出現
  ...
  return `/api${path}${qs ? `?${qs}` : ''}`
}

export async function api<T>(path, options = {}) {
  const operatorId = getStoredOperatorId()
  if (operatorId !== null) headers['X-Dev-Employee-Id'] = String(operatorId)
  response = await fetch(buildUrl(path, options.query), { method: options.method ?? 'GET', headers, ... })
  ...
  return (await response.json()) as T
}
```

實際送出的請求：

```
GET /api/bookings?from=2026-11-30T00:00:00&to=2026-12-07T00:00:00&clinic_id=1&status=pending&status=booked&status=completed&status=no_show
```

#### ⑤ 轉給後端：`vite.config.ts`

```ts
proxy: { '/api': 'http://localhost:8000' }
```

瀏覽器對 5173 發請求，Vite 再轉給 8000 的 FastAPI。前後端同源，不需要 CORS。上線後這一步改由 CloudFront 把 `/api/*` 轉給後端。瀏覽器永遠不會直接連資料庫，所以 RDS 可以放在 private subnet。

#### ⑥ 找到路由：`main.py` → `routers/bookings.py`

```python
app.include_router(bookings.router, prefix="/api")      # main.py
router = APIRouter(prefix="/bookings", tags=["預約"])   # bookings.py
@router.get("")                                         # 合起來是 GET /api/bookings
```

#### ⑦ 檢查參數、組 SQL：`bookings.py` 的 `list_bookings`

```python
def list_bookings(
    from_: Annotated[datetime, Query(alias="from")],    # 字串自動轉成 datetime，格式錯誤直接回 422
    to: datetime,
    clinic_id: int | None = None,
    ...
    status: Annotated[list[str] | None, Query()] = None,  # 重複的 status 收成 list
):
    if to - from_ > MAX_RANGE:                           # 最多 62 天，避免一次撈太多
        raise HTTPException(status_code=422, detail="查詢區間最多 62 天")

    where, params = ["started_at >= ?", "started_at < ?"], [from_, to]
    for column, value in (("clinic_id", clinic_id), ("employee_id", employee_id), ("client_id", client_id)):
        if value is not None:
            where.append(f"{column} = ?")
            params.append(value)
    if status:
        where.append(f"status IN ({', '.join('?' for _ in status)})")   # 有幾個狀態就放幾個 ?
        params.extend(status)

    sql = f"SELECT {BOOKING_COLUMNS} FROM dbo.vw_booking_detail WHERE {' AND '.join(where)}"
    return db.run(sql + " ORDER BY started_at, booking_id", params)
```

SQL 字串裡只有程式寫死的欄位名和 `?`，值全部放在 `params`。

#### ⑧ 執行：`db.run`（見 0-3）

#### ⑨ SQL Server 執行的查詢：`db/repeatable/views/vw_booking_detail.sql`

```sql
SELECT booking_id, status, employee_id, employee_name, ..., started_at, ended_at, ...
FROM dbo.vw_booking_detail
WHERE started_at >= @P1 AND started_at < @P2 AND clinic_id = @P3
  AND status IN (@P4, @P5, @P6, @P7)
ORDER BY started_at, booking_id
-- 參數：'2026-11-30 00:00', '2026-12-07 00:00', 1, 'pending', 'booked', 'completed', 'no_show'
```

view 的內容：

```sql
CREATE OR ALTER VIEW dbo.vw_booking_detail AS
SELECT b.booking_id, b.status, b.employee_id, e.employee_name, b.clinic_id, cb.clinic_name,
       cp.client_id, c.client_name, ..., tl.list_name, ..., b.started_at, b.ended_at, ...
FROM dbo.booking AS b
LEFT JOIN dbo.client_purchased AS cp ON b.purchased_id = cp.purchased_id   -- pending 沒有客戶，所以用 LEFT
LEFT JOIN dbo.client AS c ON cp.client_id = c.client_id
LEFT JOIN dbo.therapy_list AS tl ON cp.purchased_list_id = tl.list_id
LEFT JOIN dbo.clinic AS cc ON c.clinic_visit = cc.clinic_id
JOIN dbo.employee AS e ON b.employee_id = e.employee_id
JOIN dbo.clinic AS cb ON b.clinic_id = cb.clinic_id;
```

**DBA 觀點**：view 會被展開進查詢，WHERE 條件直接作用在 `booking` 上。`clinic_id = ? AND started_at 範圍` 剛好對上索引 `ix_booking_clinic_id_started_at (clinic_id, started_at)`（見 `db/schema.md`），可以用 index seek 只讀這間分院這一週的資料。

#### ⑩ 回傳 JSON

`db.run` 回傳 `list[dict]`，FastAPI 轉成 JSON。`datetime` 變成 `"2026-12-05T09:00:00"`，不帶時區。

#### ⑪ 轉成日曆事件：`CalendarPage.tsx`

```tsx
const events = (bookings.data ?? [])
  .filter((b) => isShown(b.employee_id))       // 治療師標籤篩選在前端做，不必重新查 DB
  .map((b) => ({
    id: b.booking_id,
    title: [b.employee_name, STATUS_LABEL[b.status], b.client_name, b.list_name].filter(Boolean).join('・'),
    start: new Date(b.started_at),              // 不帶時區的字串，瀏覽器當成本地時間
    end: new Date(b.ended_at),
    booking: b,
  }))
```

#### ⑫ 畫到畫面上：`CalendarPage.tsx`

```tsx
<Calendar
  events={events}                       // react-big-calendar 依 start/end 放到對應的日期與時間
  dayLayoutAlgorithm="no-overlap"       // 同時段多位治療師並排
  eventPropGetter={(e) => ({            // 框的樣式：治療師顏色；已結束或已完課就反灰
    className: `booking-event${e.booking.status === 'completed' || dayjs(e.end).isBefore(dayjs()) ? ' past' : ''}`,
    style: { '--tc': therapistColor(e.booking.employee_id) },
  })}
  components={{ event: EventContent }}  // 框裡的文字
/>
```

`EventContent` 決定框裡的文字：第一行治療師；已預約顯示客戶姓名；完課顯示客戶姓名與「完課」；可預約、未到課只顯示狀態。顏色與反灰的樣式在 `index.css` 的 `.booking-event`、`.booking-event.past`。

### 1-2 開課畫面（開設時段對話框）

#### ① 打開對話框：`CalendarPage.tsx`

點日曆空白處（或拖曳一段時間）會觸發 `onSelectSlot={handleSelectSlot}`；右上角「開設時段」按鈕也可以打開。

```tsx
const handleSelectSlot = (slot: SlotInfo) => {
  if (!dayjs(slot.start).isAfter(dayjs())) {
    message.warning('不能開設過去的時段')
    return
  }
  const dragged = slot.action === 'select' ? dayjs(slot.end).diff(slot.start, 'minute') : undefined
  setSlotDraft({
    employeeId: activeFilter.length === 1 ? activeFilter[0] : undefined,   // 只篩選一位治療師時直接帶入
    start: slot.start,                                                     // 點的時間
    durationMinutes: dragged && dragged >= 30 ? dragged : undefined,       // 拖曳的長度
  })
}

{slotDraft !== null && (
  <CreateSlotModal open draft={slotDraft} therapists={assignableHere} onClose={() => setSlotDraft(null)} />
)}
```

#### ② 治療師下拉選單的資料：`GET /api/employees`

```tsx
// CalendarPage.tsx
const employees = useEmployees()
const assignable = (employees.data ?? []).filter((e) => e.position_id === POSITION_THERAPIST && !e.resigned_on)
const assignableHere = assignable.filter((e) => e.clinic_id === clinicId)   // 這間分院、沒登記離職的治療師
```

```ts
// queries.ts
export function useEmployees() {
  return useQuery({
    queryKey: ['employees'],
    queryFn: () => api<Employee[]>('/employees'),
    staleTime: 5 * 60_000,          // 員工資料不常變，5 分鐘內不重新查
  })
}
```

```python
# routers/masters.py 的 list_employees
sql = (
    "SELECT employee_id, employee_name, position_id, position_name, clinic_id, clinic_name,"
    " on_board_date, resigned_on FROM dbo.vw_employee_details"
)
...
return db.run(sql + " ORDER BY employee_id", params)
```

`vw_employee_details` 只列出畫面需要的欄位，不含 `password_hash` 這類敏感欄位。這也是「讀取只開放 view、不開放 base table」的用意：要藏起來的欄位根本不放進 view。

#### ③ 對話框內容：`components/CreateSlotModal.tsx`

- **單一時段**：治療師、日期、開始時間（15 分鐘一格）、長度（30–120 分鐘）。
- **批次開設**：日期範圍 × 星期幾 × 多個開始時間。
- 表單規則只擋明顯的錯誤：不能選過去的日期、`endsByCloseRule` 檢查不能超過 24:00。重疊、離職等規則由 SP 判斷（見 3-1）。

按下「開設」之後的流程見第 3 節。

---

## 2. 變更預約狀態流程（完課、未到課、取消）

### 2-1 五個按鈕，同一支 API、同一支 SP

詳情抽屜（`components/BookingDrawer.tsx`）依時段目前的狀態顯示不同按鈕，但全部呼叫 `POST /api/bookings/{id}/status` → `usp_change_status`，只差在 body 不同：

| 按鈕 | 出現在 | body | SP 執行後 booking 的變化 | `booking_log.action` |
|---|---|---|---|---|
| 完課 | 已預約 | `{status: 'completed'}` | `status = completed`、`completed_at = 現在` | `complete` |
| 未到課 | 已預約 | `{status: 'no_show', reason}` | `status = no_show` | `no_show` |
| 客戶取消 | 已預約 | `{status: 'canceled', canceled_by: 'client', reason}` | 同一列改回 `pending`，清掉 `purchased_id`、`booked_at`，時段重新開放 | `cancel`（`booked → pending`；log 的 `purchased_id` 記被取消的購買紀錄） |
| 治療師取消 | 已預約 | `{status: 'canceled', canceled_by: 'employee', reason}` | `status = canceled`，保留 `purchased_id`，不重新開放 | `cancel` |
| 撤掉時段 | 可預約 | `{status: 'canceled', canceled_by: 'employee', reason}` | `status = canceled` | `cancel` |

時間規則（SP 檢查，前端 `bookingRules.ts` 先停用按鈕）：

| 規則 | SP 錯誤代碼 | 前端規則 |
|---|---|---|
| 時段開始後（含開始那一刻）不能取消 | 50407 | `canCancel` |
| 時段開始前不能記未到課 | 50408 | `canNoShow` |
| 完課沒有時間限制 | — | `canComplete` 只檢查是不是已預約 |

對堂數的影響（`fn_get_used_session_count`：`booked`、`completed` 算已用）：約課時就已經扣堂，完課不會再扣；未到課、取消會讓這一堂不再算已用，剩餘堂數加回 1。

### 2-2 以「完課」為例走一遍

以「在 12/7 09:00 Mia・曾柏翰（booking 98）的詳情抽屜按完課」為例。

```
BookingDrawer.tsx ─→ queries.ts ─→ client.ts ─→ bookings.py ─→ db.py ─→ EXEC dbo.usp_change_status
       ↑                                              │                      （UPDATE booking + INSERT booking_log，同一個交易）
       │                                              └─→ 再查 vw_booking_detail 取回最新狀態
       └── 成功：顯示「已記完課」，日曆重新查詢 ／ 失敗：顯示 SP 的錯誤訊息
```

#### ① 按鈕與確認框：`BookingDrawer.tsx`

```tsx
const changeStatus = useChangeStatus(booking.booking_id)

const submitStatus = async (input: ChangeStatusInput, success: string) => {
  await changeStatus.mutateAsync(input)
  message.success(success)
}

<Popconfirm
  title="確認完課？"
  disabled={canComplete(booking) !== null}            // 不是已預約就停用
  onConfirm={() => submitStatus({ status: 'completed' }, '已記完課')
                      .catch((e) => message.error(errorMessage(e)))}
>
  <Button type="primary" disabled={canComplete(booking) !== null}>完課</Button>
</Popconfirm>
```

未到課、客戶取消、治療師取消、撤掉時段改用 `ReasonModal`（可填選填原因，記在 `booking_log.reason`），最後一樣呼叫 `submitStatus`：

```tsx
<ReasonModal
  open={dialog === 'cancel-client'}
  title="客戶取消"
  onSubmit={(reason) => submitStatus({ status: 'canceled', canceled_by: 'client', reason }, '已取消，時段重新開放')}
  ...
/>
```

#### ② 寫入動作：`queries.ts`

```ts
export function useChangeStatus(bookingId: number) {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (body: ChangeStatusInput) =>
      api<{ booking: Booking }>(`/bookings/${bookingId}/status`, { method: 'POST', body }),
    onSuccess: invalidate,   // 讓 bookings、booking、booking-logs、purchases 的快取過期
  })
}
```

讀取用 `useQuery`，寫入用 `useMutation`。寫入成功後不必自己更新畫面，讓快取過期，日曆和抽屜就會自動重新查詢，畫面永遠顯示資料庫的最新狀態。

#### ③ 送出的請求：`client.ts`

```
POST /api/bookings/98/status
X-Dev-Employee-Id: 1
Content-Type: application/json

{"status":"completed"}
```

#### ④ 路由與參數檢查：`bookings.py` 的 `change_status`

```python
@router.post("/{booking_id}/status")
def change_status(booking_id: int, body: ChangeStatus, operator: CurrentEmployee):
    db.call_procedure(
        "usp_change_status",
        {"booking_id": booking_id, "operator": operator, "status": body.status,
         "canceled_by": body.canceled_by, "reason": body.reason},
    )
    return {"booking": _get_booking(booking_id)}
```

進到函式前，FastAPI 先做完三件事：

- `booking_id: int`：網址上的 `98` 轉成整數，不是數字就回 422。
- `body: ChangeStatus`（`schemas.py`）：
  ```python
  class ChangeStatus(BaseModel):
      status: Literal["completed", "no_show", "canceled"]   # 只接受這三個值
      canceled_by: Literal["client", "employee"] | None = None
      reason: Reason = None                                   # max_length=200，對應 SP 的 NVARCHAR(200)
  ```
- `operator: CurrentEmployee`：從 header 讀出操作者（見 0-6）。

#### ⑤ 組成 EXEC batch：`db.call_procedure`

```sql
SET NOCOUNT ON; EXEC dbo.usp_change_status @booking_id = ?, @operator = ?, @status = ?, @canceled_by = ?, @reason = ?;
-- 參數：98, 1, N'completed', NULL, NULL
```

#### ⑥ SP 內部：`db/repeatable/stored_procedures/usp_change_status.sql`

```sql
SET NOCOUNT ON;
SET XACT_ABORT ON;                                  -- 任何錯誤都讓整個交易回滾

--- 不需要鎖的檢查，放在交易前 ---
IF NOT EXISTS(... employee_id = @operator AND 在職 ...)
    THROW 50401, N'該名員工不存在或是已離職', 1;
IF @status IS NULL OR @status NOT IN (N'canceled',N'completed',N'no_show') THROW 50402, ...;
ELSE IF @status = N'canceled' AND (@canceled_by 不是 employee / client) THROW 50404, ...;

BEGIN TRY
    BEGIN TRAN
    --- 鎖住這一列再檢查 ---
    SELECT @origin_status = status, @started_at = started_at, @purchased_id = purchased_id, ...
    FROM dbo.booking WITH (UPDLOCK)                 -- 其他人要改這一列，得等這個交易結束
    WHERE booking_id = @booking_id AND status NOT IN (N'completed',N'canceled',N'no_show');

    IF @origin_status IS NULL THROW 50403, N'預約不存在或已結束', 1;
    ELSE IF @status IN (N'completed', N'no_show') AND @origin_status <> N'booked' THROW 50405, ...;
    ELSE IF @canceled_by = N'client' AND @origin_status <> N'booked' THROW 50406, ...;
    ELSE IF @status = N'canceled' AND @started_at <= @now THROW 50407, N'時間已經開始，不能記為取消', 1;
    ELSE IF @status = N'no_show' AND @started_at > @now THROW 50408, ...;

    --- 依 @status、@canceled_by 走不同分支（見 2-1 的表）；完課分支： ---
    UPDATE dbo.booking SET status = @status, completed_at = @now WHERE booking_id = @booking_id;
    INSERT dbo.booking_log(booking_id, action, from_status, to_status, actor_type, operator, acted_at,
                           purchased_id, employee_id, clinic_id, started_at, ended_at, reason)
    VALUES (@booking_id, N'complete', @origin_status, @status, N'employee', @operator, @now,
            @purchased_id, @employee_id, @clinic_id, @started_at, @ended_at, @reason);
    COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;                                          -- 原封不動丟回給 API
END CATCH;
```

**DBA 觀點**：

- **原子性**：改狀態與寫 `booking_log` 在同一個交易裡，不會出現「狀態改了，歷程卻沒記到」。這是「寫入 booking 只能透過 SP，且同一交易寫一筆 log」這條規則的原因。
- **併發控制**：兩個人同時按完課時，`UPDLOCK` 讓第二個人等第一個交易結束；等到時那一列已是 `completed`，不符合 `status NOT IN (...)`，第二個人拿到 50403，不會重複完課或寫兩筆 log。
- **檢查的位置**：不需查表或不需鎖的檢查放在交易前，盡量縮短持有鎖的時間；需要讀最新狀態的檢查放在鎖住之後。
- **最後一道防線**：`booking` 表的 CHECK constraint（例如 `ck_booking_status_completed`）規定 `completed` 一定要有 `completed_at`（`db/schema.md` 的狀態與欄位對照表），即使 SP 寫錯也存不進不一致的資料。

#### ⑦ 成功：再查一次並回傳：`bookings.py` 的 `_get_booking`

```python
def _get_booking(booking_id: int) -> dict:
    rows = db.run(f"SELECT {BOOKING_COLUMNS} FROM dbo.vw_booking_detail WHERE booking_id = ?", [booking_id])
    if not rows:
        raise HTTPException(status_code=404, detail="預約不存在")
    return rows[0]
```

SP 不回傳資料，後端改完再用 view 查一次這一筆，回給前端（HTTP 200，`{"booking": {...}}`）。寫入走 SP、讀取走 view，即使在同一支 API 裡也維持這個分工。

`_get_booking` 前面的底線是 Python 慣例，表示同一個檔案內部用的輔助函式。它沒有 `@router` 裝飾器，所以不是 API。約課、改期、換療程、變更狀態、查單筆都共用它，SELECT 的欄位清單只維護一份（`BOOKING_COLUMNS`）。

#### ⑧ 前端更新畫面

1. `mutateAsync` 完成 → 顯示「已記完課」。
2. `onSuccess: invalidate` 讓快取過期 → 日曆重新發出 1-1 的 `GET /api/bookings?...` → 那個框變成「治療師 / 客戶姓名 / 完課」並反灰。
3. 抽屜的 `GET /api/bookings/98` 和 `/logs` 重新查詢 → 狀態變成完課，操作歷程多一筆「完課」。

失敗時（例如別人剛好先記了完課）走 0-5 的錯誤流程，畫面顯示「預約不存在或已結束」。

---

## 3. 治療師開課、約課流程

一個時段的生命週期：員工開設時段（`pending`，3-1、3-2）→ 替客戶約課（`booked`，3-3）→ 完課、未到課或取消（第 2 節）。

### 3-1 開設單一時段

```
CreateSlotModal.tsx ─→ queries.ts ─→ client.ts ─→ bookings.py ─→ db.py ─→ EXEC dbo.usp_create_booking（OUTPUT @booking_id）
        ↑                                                                    （檢查重疊 + INSERT booking + INSERT booking_log）
        └── 成功：「已開設時段」，日曆重新查詢 ／ 失敗：顯示 SP 的錯誤訊息
```

#### ① 送出表單：`CreateSlotModal.tsx`

```tsx
const createOne = useCreateBooking()

const handleOk = async () => {
  const v = await form.validateFields()
  try {
    if (mode === 'single') {
      const start = v.date.startOf('day').add(minutesOf(v.start_time), 'minute')
      await createOne.mutateAsync({
        employee_id: v.employee_id,
        started_at: toApi(start),                          // '2026-12-08T09:00:00'
        ended_at: toApi(start.add(v.duration, 'minute')),  // '2026-12-08T10:00:00'
      })
      message.success('已開設時段')
      onClose()
    } else { ... }                                         // 批次，見 3-2
  } catch (error) {
    message.error(errorMessage(error))
  }
}
```

#### ② 寫入動作：`queries.ts`

```ts
export function useCreateBooking() {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (body: SlotInput) => api<{ booking_id: number }>('/bookings', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}
```

送出的請求（數值為示意）：

```
POST /api/bookings
X-Dev-Employee-Id: 1
Content-Type: application/json

{"employee_id":2,"started_at":"2026-12-08T09:00:00","ended_at":"2026-12-08T10:00:00"}
```

#### ③ 參數檢查：`schemas.py`

```python
def _local_minute(value: datetime) -> datetime:
    # DB 存的是本地時間（SYSDATETIME），不接受帶時區的時間，避免前端送 UTC 造成 8 小時誤差
    if value.tzinfo is not None:
        raise ValueError("請傳本地時間，不要帶時區")
    # 預約起訖是 DATETIME2(0)，而且時段以分鐘為單位
    return value.replace(second=0, microsecond=0)

LocalDateTime = Annotated[datetime, AfterValidator(_local_minute)]

class SlotTime(BaseModel):
    employee_id: int
    started_at: LocalDateTime
    ended_at: LocalDateTime

    @model_validator(mode="after")
    def _check_order(self) -> "SlotTime":
        if self.ended_at <= self.started_at:
            raise ValueError("結束時間必須晚於開始時間")
        return self

class CreateBooking(SlotTime):
    pass
```

API 這一層擋掉格式錯誤（帶時區、結束早於開始），回 422；業務規則（重疊、離職、過去的時間）交給 SP。

#### ④ 路由：`bookings.py` 的 `create_booking`

```python
@router.post("", status_code=201)
def create_booking(body: CreateBooking, operator: CurrentEmployee):
    result = db.call_procedure(
        "usp_create_booking",
        {"operator": operator, "employee_id": body.employee_id,
         "started_at": body.started_at, "ended_at": body.ended_at},
        outputs={"booking_id": "BIGINT"},
    )
    return {"booking_id": result["booking_id"]}
```

#### ⑤ 組成 EXEC batch（有 OUTPUT 參數）：`db.call_procedure`

```sql
SET NOCOUNT ON;
DECLARE @o_booking_id BIGINT;
EXEC dbo.usp_create_booking @operator = ?, @employee_id = ?, @started_at = ?, @ended_at = ?,
     @booking_id = @o_booking_id OUTPUT;
SELECT @o_booking_id AS booking_id;
-- 參數：1, 2, '2026-12-08 09:00', '2026-12-08 10:00'
```

最後的 SELECT 是唯一的結果集，`db.run` 取回 `[{'booking_id': 123}]`，`call_procedure` 回傳第一列。

#### ⑥ SP 內部：`usp_create_booking.sql`

```sql
SET NOCOUNT ON;
SET XACT_ABORT ON;

--- 交易前：不需鎖的檢查 ---
IF NOT EXISTS (... @operator 在職 ...)  THROW 50001, N'操作者不存在或已離職', 1;
IF @ended_at <= @started_at            THROW 50006, N'結束時間必須晚於開始時間', 1;
IF @started_at <= @now                 THROW 50007, N'不可開設過去的時段', 1;
IF NOT EXISTS (... @employee_id ...)   THROW 50002, N'員工不存在', 1;
IF EXISTS (... resigned_on IS NOT NULL) THROW 50003, N'員工已離職', 1;

-- 時段所在的分院 = 治療師目前的分院；之後治療師轉調，這個時段的分院不變
SELECT @clinic_id = clinic_id FROM dbo.employee WHERE employee_id = @employee_id;

BEGIN TRY
    BEGIN TRAN;
    --- 同一治療師的時段不能重疊 ---
    IF EXISTS (
        SELECT 1 FROM dbo.booking WITH (UPDLOCK, HOLDLOCK)
        WHERE employee_id = @employee_id
          AND status <> N'canceled'
          AND started_at < @ended_at
          AND ended_at   > @started_at
    )
    THROW 50005, N'該時段與既有預約重疊', 1;

    INSERT INTO dbo.booking (employee_id, clinic_id, started_at, ended_at, status, created_at)
    VALUES (@employee_id, @clinic_id, @started_at, @ended_at, N'pending', @now);
    SET @booking_id = SCOPE_IDENTITY();             -- 新的主鍵，經 OUTPUT 傳回 API

    INSERT INTO dbo.booking_log (booking_id, action, from_status, to_status, actor_type, operator, acted_at,
                                 purchased_id, employee_id, clinic_id, started_at, ended_at)
    VALUES (@booking_id, N'create', NULL, N'pending', N'employee', @operator, @now,
            NULL, @employee_id, @clinic_id, @started_at, @ended_at);
    COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
```

**DBA 觀點**：

- **為什麼要 `HOLDLOCK`**：要防的是「兩個人同時替同一位治療師開重疊的時段」。這時兩邊查的都是「還不存在的列」，只用 `UPDLOCK` 鎖不到不存在的東西。`HOLDLOCK`（等同 SERIALIZABLE）會在查到的索引範圍加 key-range lock，第二個人的 INSERT 要等第一個交易結束；等到時再檢查，就會拿到 50005。
- **索引**：重疊檢查的 `employee_id = ? AND started_at < ?` 用到 `ix_booking_employee_id_started_at (employee_id, started_at)`，range lock 也鎖在這個索引上，範圍越精準，鎖住的列越少。
- **`SCOPE_IDENTITY()`**：只取這個 scope 內產生的 identity，不會拿到 trigger 或其他連線產生的值。

#### ⑦ 回傳與更新畫面

API 回 `201 {"booking_id": 123}`。`onSuccess: invalidate` 讓日曆重新查詢，新時段以「可預約」出現。

### 3-2 批次開設時段

#### ① 前端先展開成多筆：`CreateSlotModal.tsx` 的 `buildBatch`

```tsx
function buildBatch(v: Partial<FormValues>): SlotInput[] {
  ...
  for (let d = v.range[0].startOf('day'); !d.isAfter(v.range[1], 'day'); d = d.add(1, 'day')) {
    if (!v.weekdays.includes(d.day())) continue          // 只留勾選的星期
    for (const t of times) {
      const start = d.add(minutesOf(t), 'minute')
      if (!start.isAfter(now)) continue                  // 已過去的時間略過
      items.push({ employee_id: v.employee_id, started_at: toApi(start), ended_at: toApi(start.add(v.duration, 'minute')) })
    }
  }
  return items
}
```

送出 `POST /api/bookings/batch`，body 是 `{"items": [...]}`。`schemas.py` 的 `CreateBookingBatch` 限制 1–100 筆，每一筆都套用 `SlotTime` 的檢查。

#### ② 後端逐筆呼叫同一支 SP：`bookings.py` 的 `create_booking_batch`

```python
@router.post("/batch")
def create_booking_batch(body: CreateBookingBatch, operator: CurrentEmployee):
    """一次開多個時段。逐筆呼叫 usp_create_booking，不包成同一個 transaction；回傳每筆的結果。"""
    results = []
    for item in body.items:
        entry = {"employee_id": item.employee_id, "started_at": item.started_at, "ended_at": item.ended_at}
        try:
            result = db.call_procedure("usp_create_booking", {"operator": operator, **entry},
                                       outputs={"booking_id": "BIGINT"})
            results.append({**entry, "booking_id": result["booking_id"], "error": None})
        except BusinessError as exc:
            results.append({**entry, "booking_id": None, "error": {"code": exc.code, "message": exc.message}})
    return {"created": ..., "failed": ..., "results": results}
```

- 沒有另外寫批次用的 SP，重用 `usp_create_booking`，所以規則只有一份。
- **刻意不包成同一個交易**：每一筆各自是 SP 裡的一個交易。重疊的那幾筆失敗（50005），其他照常建立，回傳哪幾筆失敗、為什麼。如果包成一個交易，100 筆裡只要有 1 筆重疊就全部失敗，對排班不實用。
- 前端收到 `failed > 0` 時，留在對話框裡列出失敗的時間與原因。

### 3-3 替客戶約課

約課要先查兩份資料（客戶、可用的療程），再呼叫 SP：

```
BookingDrawer.tsx「約課」─→ BookModal.tsx
   ├─ ClientSelect.tsx   ─→ GET /api/clients?q=...&clinic_id=1            ─→ vw_client_details
   ├─ PurchasePicker.tsx ─→ GET /api/clients/{id}/purchases?usable=true   ─→ vw_client_purchased ─→ fn_get_used_session_count
   └─ 確認約課            ─→ POST /api/bookings/{id}/book                  ─→ usp_booking_client
```

#### ① 搜尋客戶：`ClientSelect.tsx` → `GET /api/clients`

```tsx
// 輸入停 300ms 才查詢，避免每打一個字就查一次 DB
useEffect(() => {
  const timer = setTimeout(() => setQ(input.trim()), 300)
  return () => clearTimeout(timer)
}, [input])

const { data: clients = [] } = useClientSearch(q, clinicId)   // clinicId = 時段所在的分院
```

```python
# routers/clients.py
def _like_pattern(text: str) -> str:
    # LIKE 的萬用字元當成一般字元
    escaped = text.replace("[", "[[]").replace("%", "[%]").replace("_", "[_]")
    return f"%{escaped}%"

@router.get("")
def search_clients(q: str | None = None, clinic_id: int | None = None,
                   limit: Annotated[int, Query(ge=1, le=100)] = 20):
    where, params = [], []
    if q and q.strip():
        pattern = _like_pattern(q.strip())
        where.append("(client_name LIKE ? OR phone LIKE ?)")
        params += [pattern, pattern]
    if clinic_id is not None:
        where.append("clinic_visit = ?")             # 客戶依分院隔離，只查這間分院
        params.append(clinic_id)
    sql = f"SELECT TOP (?) {CLIENT_COLUMNS} FROM dbo.vw_client_details"
    ...
    return db.run(sql + " ORDER BY client_name, client_id", [limit, *params])
```

- **LIKE 跳脫**：使用者輸入 `%` 或 `_` 時當成一般字元，不會變成萬用字元。這和 SQL injection 無關（值仍然用 `?` 綁定），是避免搜尋結果出乎意料。
- **`TOP (?)`**：筆數上限也用參數綁定，`limit` 由 FastAPI 限制在 1–100。

#### ② 可用的療程：`PurchasePicker.tsx` → `GET /api/clients/{id}/purchases?usable=true`

```python
# routers/clients.py 的 list_client_purchases
sql = (
    "SELECT purchased_id, client_id, client_name, purchased_list_id, list_name, session_count,"
    " used_count, remaining_count, purchased_at, refund_at, refund_reason"
    " FROM dbo.vw_client_purchased WHERE client_id = ?"
)
if usable:
    sql += " AND refund_at IS NULL AND remaining_count > 0"     # 未退費、還有剩餘堂數
```

`vw_client_purchased` 用 `CROSS APPLY` 呼叫 function 算出已用堂數：

```sql
CREATE OR ALTER VIEW dbo.vw_client_purchased AS
SELECT cp.purchased_id, ..., tl.session_count, u.used_count,
       tl.session_count - u.used_count AS remaining_count, ...
FROM dbo.client_purchased AS cp
JOIN dbo.client AS c ON c.client_id = cp.client_id
JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id
CROSS APPLY dbo.fn_get_used_session_count(cp.purchased_id) AS u;
```

```sql
CREATE OR ALTER FUNCTION dbo.fn_get_used_session_count (@purchased_id BIGINT)
RETURNS TABLE AS RETURN (
    SELECT COUNT(*) AS used_count                -- 沒有 GROUP BY，沒資料時也會回一列 0
    FROM dbo.booking
    WHERE purchased_id = @purchased_id
      AND status IN (N'booked', N'completed')    -- no_show、canceled 不扣堂
);
```

**API 不直接呼叫 function**。function 包在 view 和 SP 裡使用：畫面顯示的剩餘堂數（view）和約課時的堂數檢查（SP，見 ④）用的是同一份扣堂規則，不會出現「畫面說還有、SP 說用完」的不一致。inline table-valued function 會被展開進查詢計畫，效能和直接寫子查詢一樣。

#### ③ 確認約課：`BookModal.tsx` → `POST /api/bookings/{id}/book`

```tsx
const book = useBookClient(booking.booking_id)
...
await book.mutateAsync({ client_id: clientId, purchased_id: purchasedId })
message.success('已完成約課')
```

```python
# bookings.py 的 book_client
@router.post("/{booking_id}/book")
def book_client(booking_id: int, body: BookClient, operator: CurrentEmployee):
    db.call_procedure(
        "usp_booking_client",
        {"operator": operator, "booking_id": booking_id,
         "client_id": body.client_id, "purchased_id": body.purchased_id},
    )
    return _get_booking(booking_id)
```

```sql
SET NOCOUNT ON; EXEC dbo.usp_booking_client @operator = ?, @booking_id = ?, @client_id = ?, @purchased_id = ?;
```

#### ④ SP 內部：`usp_booking_client.sql`

```sql
--- 交易前 ---
IF NOT EXISTS (... @operator 在職 ...) THROW 50108, N'操作者不存在或已離職', 1;

BEGIN TRY
    BEGIN TRAN;
    --- 1. 鎖時段 ---
    SELECT @status = status, @started_at = started_at, @employee_id = employee_id, @clinic_id = clinic_id, ...
    FROM dbo.booking WITH (UPDLOCK) WHERE booking_id = @booking_id;
    IF @status IS NULL        THROW 50101, N'該時段不存在', 1;
    IF @status <> N'pending'  THROW 50102, N'該時段已被預約或不開放', 1;
    IF @started_at <= @now    THROW 50103, N'該時段已過', 1;
    IF 治療師在這個時段的日期已離職 THROW 50110, ...;

    --- 2. 鎖購買紀錄 ---
    SELECT @owner_id = cp.client_id, @refund_at = cp.refund_at, @session_count = tl.session_count
    FROM dbo.client_purchased AS cp WITH (UPDLOCK)
    JOIN dbo.therapy_list AS tl ON tl.list_id = cp.purchased_list_id
    WHERE cp.purchased_id = @purchased_id;
    IF @owner_id IS NULL                              THROW 50104, N'購買紀錄不存在', 1;
    IF @client_id IS NULL OR @client_id <> @owner_id  THROW 50105, N'此購買紀錄不屬於該客戶', 1;
    IF @refund_at IS NOT NULL                         THROW 50106, N'此購買紀錄已退費', 1;

    --- 堂數檢查：和 view 用同一支 function ---
    SELECT @used_count = u.used_count FROM dbo.fn_get_used_session_count(@purchased_id) AS u;
    IF @used_count >= @session_count THROW 50107, N'堂數已用完', 1;

    --- 3. 鎖客戶 ---
    SELECT @client_lock = client_id, @client_clinic = clinic_visit
    FROM dbo.client WITH (UPDLOCK) WHERE client_id = @client_id;
    IF @client_clinic <> @clinic_id THROW 50111, N'客戶不屬於這個時段的分院，不能預約', 1;
    IF 這位客戶在同一時間已有其他預約 THROW 50109, N'該客戶在此時段已有其他預約', 1;

    --- 寫入 ---
    UPDATE dbo.booking SET purchased_id = @purchased_id, status = N'booked', booked_at = @now
    WHERE booking_id = @booking_id;
    INSERT INTO dbo.booking_log (..., action, from_status, to_status, ...)
    VALUES (..., N'book', @status, N'booked', ...);
    COMMIT;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
END CATCH;
```

**DBA 觀點**：

- **三把鎖各擋一種併發問題**：

  | 鎖 | 擋住的情況 |
  |---|---|
  | `booking` | 兩個櫃台同時把同一個時段約給不同客戶 |
  | `client_purchased` | 同一筆購買紀錄同時約兩堂，超過剩餘堂數 |
  | `client` | 同一位客戶有多筆購買紀錄，兩個預約同時進來會鎖到不同的購買紀錄，只靠購買紀錄的鎖擋不住時段重疊；鎖客戶讓同一位客戶的預約依序執行 |

- **固定的上鎖順序**：`booking` → `client_purchased` → `client`。所有 SP 同時鎖這幾張表時都照這個順序，避免 A 鎖了甲等乙、B 鎖了乙等甲的 deadlock。這條規則寫在 `CLAUDE.md` 和 `db/error_codes.md`。
- **扣堂在約課時發生**：`booked` 就算已用堂數，所以約課成功後剩餘堂數立即減 1；之後完課不會再扣（見 2-1）。

#### ⑤ 回傳與更新畫面

API 用 `_get_booking` 回傳約好的那一筆。`onSuccess: invalidate` 讓日曆、抽屜、購買紀錄的快取都過期：日曆上的框從「可預約」變成客戶姓名，下次打開約課時剩餘堂數也是最新的。

---

## 4. 總整理

### 4-1 API 與資料庫物件對照

| 畫面操作 | API | 後端函式 | 資料庫物件 |
|---|---|---|---|
| 顯示日曆 | `GET /api/bookings` | `bookings.list_bookings` | `vw_booking_detail` |
| 點時段看詳情 | `GET /api/bookings/{id}` | `bookings.get_booking` | `vw_booking_detail` |
| 操作歷程 | `GET /api/bookings/{id}/logs` | `bookings.list_booking_logs` | `vw_booking_log_detail` |
| 分院下拉選單 | `GET /api/clinics` | `masters.list_clinics` | `vw_clinic_details` |
| 治療師標籤與下拉選單 | `GET /api/employees` | `masters.list_employees` | `vw_employee_details` |
| 約課：搜尋客戶 | `GET /api/clients` | `clients.search_clients` | `vw_client_details` |
| 約課：可用療程 | `GET /api/clients/{id}/purchases` | `clients.list_client_purchases` | `vw_client_purchased` → `fn_get_used_session_count` |
| 開設時段 | `POST /api/bookings` | `bookings.create_booking` | `usp_create_booking` |
| 批次開設 | `POST /api/bookings/batch` | `bookings.create_booking_batch` | `usp_create_booking`（逐筆） |
| 約課 | `POST /api/bookings/{id}/book` | `bookings.book_client` | `usp_booking_client` → `fn_get_used_session_count` |
| 改期 | `POST /api/bookings/{id}/reschedule` | `bookings.reschedule` | `usp_reschedule_booking` |
| 換療程 | `POST /api/bookings/{id}/change-purchase` | `bookings.change_purchase` | `usp_change_booking_purchase` |
| 完課、未到課、取消 | `POST /api/bookings/{id}/status` | `bookings.change_status` | `usp_change_status` |

完整 API 清單見 `system_layout.md` 的 4-4。

### 4-2 讀取與寫入的差別

| | 讀取 | 寫入 |
|---|---|---|
| 前端 | `useQuery`，有快取 | `useMutation`，成功後讓快取過期 |
| HTTP | GET，條件放在網址 | POST，資料放在 JSON body |
| 後端 | `db.run`，查 view，自己組 WHERE | `db.call_procedure`，執行 EXEC |
| 規則在哪 | view 的 JOIN 與索引 | SP：檢查、鎖、交易、寫 log |
| 交易 | 不需要 | SP 內的 `BEGIN TRAN` / `COMMIT` |
| 錯誤 | 格式錯誤 422 | 業務錯誤 403 / 404 / 409（0-5） |

### 4-3 之後的權限設計

因為 API 只碰 view、function 和 SP，從不直接讀寫 base table，建立 API 專用的資料庫帳號時，只要給這些物件的權限就能正常運作：

```sql
-- 節錄（完整清單見 db/security/setup_logins.sql；權限給 role，app_api 是 role_app 的成員）
GRANT SELECT  ON dbo.vw_booking_detail          TO role_app;
GRANT SELECT  ON dbo.vw_client_purchased        TO role_app;
GRANT SELECT  ON dbo.fn_rebuy_rate              TO role_app;   -- inline TVF 用 SELECT 授權
GRANT EXECUTE ON dbo.usp_create_booking         TO role_app;
GRANT EXECUTE ON dbo.usp_booking_client         TO role_app;
GRANT EXECUTE ON dbo.usp_change_status          TO role_app;
...
-- 不 GRANT 任何 base table：帳號無法直接 SELECT employee（看不到 password_hash），也無法繞過 SP 直接 UPDATE booking
```

透過 ownership chaining，view 和 SP 的擁有者（`dbo`）和底下的表相同，所以帳號不需要表的權限，也能經由 view 讀、經由 SP 寫。這是「讀取只查 view、寫入只呼叫 SP」這條規則在權限面的價值：每個帳號能做的事，就是被授權的那幾支 view 和 SP。
