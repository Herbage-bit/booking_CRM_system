/** 後端回應的型別，欄位對應各 view（見 db/schema.md）。時間都是本地時間字串（不帶時區）。 */

export type BookingStatus = 'pending' | 'booked' | 'completed' | 'canceled' | 'no_show'

export interface Clinic {
  clinic_id: number
  clinic_name: string
  closed_on: string | null
}

/** GET /employees：下拉選單、日曆用的員工清單（不含聯絡資料） */
export interface Employee {
  employee_id: number
  employee_name: string
  position_id: number
  position_name: string
  clinic_id: number
  clinic_name: string
  on_board_date: string
  resigned_on: string | null
}

/** GET /employees?detail=true、GET /employees/{id}：員工管理頁用，只限管理員 */
export interface EmployeeDetail extends Employee {
  username: string
  email: string
  phone: string | null
  sex: Sex
  birth_on: string
}

export interface Position {
  position_id: number
  position_name: string
}

/** 新增、修改員工共用的欄位 */
interface EmployeeFields {
  employee_name: string
  position_id: number
  clinic_id: number
  email: string
  phone: string | null
  sex: Sex
  birth_on: string
  on_board_date: string
}

/** 新增員工（POST /employees）：密碼由後端以 bcrypt 雜湊 */
export interface EmployeeCreateInput extends EmployeeFields {
  username: string
  password: string
}

/** 修改員工（PUT /employees/{id}）：整筆覆蓋；resigned_on 一定要帶，null = 在職（撤銷離職） */
export interface EmployeeUpdateInput extends EmployeeFields {
  resigned_on: string | null
}

/** 目前登入的員工（GET /auth/me、POST /auth/login 的 employee） */
export interface CurrentUser {
  employee_id: number
  employee_name: string
  username: string
  position_id: number
  position_name: string
  clinic_id: number
  clinic_name: string
}

/** GET /auth/config：登入頁需要的設定。google_client_id 為 null = 沒有啟用 Google 登入 */
export interface AuthConfig {
  google_client_id: string | null
}

export interface LoginResponse {
  access_token: string
  token_type: 'bearer'
  employee: CurrentUser
}

export interface Booking {
  booking_id: number
  status: BookingStatus
  employee_id: number
  employee_name: string
  clinic_id: number
  clinic_name: string
  client_id: number | null
  client_name: string | null
  /** 客戶所屬分院；客戶只能在這間分院上課 */
  client_clinic_id: number | null
  client_clinic_name: string | null
  purchased_id: number | null
  purchased_list_id: number | null
  list_name: string | null
  session_count: number | null
  started_at: string
  ended_at: string
  created_at: string
  booked_at: string | null
  completed_at: string | null
  /** 治療紀錄：只有單筆查詢（GET /bookings/{id}）有；每段開頭是 [yyyy-mm-dd hh:mi 操作者] */
  therapy_record?: string | null
}

export interface BookingLog {
  log_id: number
  booking_id: number
  action: 'create' | 'book' | 'update' | 'cancel' | 'complete' | 'no_show'
  from_status: BookingStatus | null
  to_status: BookingStatus
  /** 誰要取消（cancel 才有值）：客戶取消時段回到 pending，員工取消改為 canceled */
  canceled_by: 'client' | 'employee' | null
  actor_type: 'employee' | 'client' | 'system'
  operator: number | null
  operator_name: string | null
  acted_at: string
  employee_id: number
  employee_name: string
  clinic_id: number
  clinic_name: string
  started_at: string
  ended_at: string
  purchased_id: number | null
  client_id: number | null
  client_name: string | null
  purchased_list_id: number | null
  list_name: string | null
  reason: string | null
  note: string | null
}

export type Sex = 'male' | 'female' | 'unknown'

export interface Client {
  client_id: number
  client_name: string
  phone: string | null
  email: string | null
  sex: Sex
  birth_on: string
  first_visit_on: string
  clinic_visit: number
  clinic_name: string
  is_line_bound: boolean
}

/** GET /clients/therapy-records：治療紀錄總覽，一位客戶一列；latest_* 是最新一筆有寫的治療紀錄，沒有時為 null */
export interface TherapyOverviewRow {
  client_id: number
  client_name: string
  phone: string | null
  sex: Sex
  birth_on: string
  first_visit_on: string
  clinic_visit: number
  clinic_name: string
  completed_count: number
  missing_count: number
  last_completed_at: string | null
  latest_booking_id: number | null
  latest_started_at: string | null
  latest_ended_at: string | null
  latest_employee_id: number | null
  latest_employee_name: string | null
  latest_list_name: string | null
  latest_therapy_record: string | null
}

export interface Purchase {
  purchased_id: number
  client_id: number
  client_name: string
  phone: string | null
  /** 客戶所屬分院 */
  clinic_visit: number
  clinic_name: string
  purchased_list_id: number
  list_name: string
  /** 整個療程的售價 */
  price: number
  session_count: number
  /** booked + completed（fn_get_used_session_count） */
  used_count: number
  remaining_count: number
  purchased_at: string
  purchased_operator: number
  purchased_operator_name: string
  refund_at: string | null
  refund_reason: string | null
  refund_operator: number | null
  refund_operator_name: string | null
}

/** 療程管理的狀態篩選：使用中、已用完、已退費 */
export type PurchaseStatus = 'active' | 'used_up' | 'refunded'

export interface Therapy {
  list_id: number
  list_name: string
  price: number
  commission_rate: number
  session_count: number
  retired_on: string | null
}

/** 新增客戶（POST /clients）。first_visit_on 不給 = 今天 */
export interface ClientCreateInput {
  client_name: string
  clinic_visit: number
  phone: string | null
  email: string | null
  sex: Sex
  birth_on: string
  first_visit_on?: string
}

/** 修改客戶（PUT /clients/{id}）：整筆覆蓋，phone、email 傳 null 就是清掉；所屬分院不能改 */
export interface ClientUpdateInput {
  client_name: string
  phone: string | null
  email: string | null
  sex: Sex
  birth_on: string
  first_visit_on: string
}

/** 客戶取消的紀錄：時段已回到可預約，只留在 booking_log */
export interface ClientCancel {
  log_id: number
  booking_id: number
  acted_at: string
  operator_name: string | null
  employee_id: number
  employee_name: string
  clinic_name: string
  started_at: string
  ended_at: string
  purchased_id: number
  list_name: string | null
  reason: string | null
}

export interface ClientBookings {
  bookings: Booking[]
  client_cancels: ClientCancel[]
}

export type PerformanceGroup = 'employee' | 'clinic' | 'therapy' | 'day'

export interface PerformanceRow {
  group_key: number | string
  group_label: string
  session_count: number
  revenue: number
  commission: number
}

export interface PerformanceReport {
  group_by: PerformanceGroup
  rows: PerformanceRow[]
  total: { session_count: number; revenue: number; commission: number }
}

export type RevenueGroup = 'clinic' | 'therapy' | 'month'

/** 分院營收（vw_revenue_detail）：購買記正數、退費記負數（全額） */
export interface RevenueAmounts {
  sales: number
  /** 退費，負數 */
  refunds: number
  net: number
  purchase_count: number
  refund_count: number
}

export interface RevenueRow extends RevenueAmounts {
  /** 分院、療程是編號；月份是 'YYYY-MM' */
  group_key: number | string
  group_label: string
}

export interface RevenueReport {
  group_by: RevenueGroup
  rows: RevenueRow[]
  total: RevenueAmounts
}

export interface RebuyRate {
  client_count: number
  client_rebuy_count: number
  /** 百分比（0–100，兩位小數）；沒有任何客戶時為 null */
  rebuy_rate: number | null
}

export interface RebuyReport {
  overall: RebuyRate
  by_employee?: (RebuyRate & {
    employee_id: number
    employee_name: string
    clinic_id: number
    clinic_name: string
    resigned_on: string | null
  })[]
}

export interface SlotInput {
  employee_id: number
  started_at: string
  ended_at: string
}

export interface BatchResult {
  created: number
  failed: number
  results: (SlotInput & { booking_id: number | null; error: { code: number; message: string } | null })[]
}

// ---------- 每日結帳 ----------

/** 一天的一筆收款：購買記正數、退費記負數（認列在退費時間） */
export interface SettlementItem {
  revenue_type: 'purchase' | 'refund'
  purchased_id: number
  client_id: number
  client_name: string
  list_name: string
  amount: number
  occurred_at: string
  operator_name: string | null
}

/** 結帳紀錄（vw_daily_settlement_details）：short_amount 0 = 金額無誤 */
export interface Settlement {
  settlement_id: number
  clinic_id: number
  clinic_name: string
  settled_on: string
  /** 結帳當下的系統金額（購買 − 退費） */
  expected_amount: number
  short_amount: number
  /** 實收 = 系統金額 − 短少 */
  actual_amount: number
  settled_at: string
  settled_operator: number
  settled_operator_name: string
}

export interface SettlementDay {
  clinic_id: number
  on: string
  items: SettlementItem[]
  /** 現在的系統金額；結帳後又有異動時會和 settlement.expected_amount 不同 */
  total: { sales: number; refunds: number; net: number }
  settlement: Settlement | null
}
