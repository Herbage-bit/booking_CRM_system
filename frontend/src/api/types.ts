/** 後端回應的型別，欄位對應各 view（見 db/schema.md）。時間都是本地時間字串（不帶時區）。 */

export type BookingStatus = 'pending' | 'booked' | 'completed' | 'canceled' | 'no_show'

export interface Clinic {
  clinic_id: number
  clinic_name: string
  closed_on: string | null
}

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

export interface Client {
  client_id: number
  client_name: string
  phone: string | null
  sex: 'male' | 'female' | 'unknown'
  birth_on: string
  first_visit_on: string
  clinic_visit: number
  clinic_name: string
  is_line_bound: boolean
}

export interface Purchase {
  purchased_id: number
  client_id: number
  client_name: string
  purchased_list_id: number
  list_name: string
  session_count: number
  used_count: number
  remaining_count: number
  purchased_at: string
  refund_at: string | null
  refund_reason: string | null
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
