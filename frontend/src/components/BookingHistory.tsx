/** 預約的操作歷程。每筆 log 是操作完成後的快照，和前一筆比較就知道改了什麼。 */

import { Empty, Spin, Tag, Timeline, Typography } from 'antd'
import { useBookingLogs } from '../api/queries'
import type { BookingLog } from '../api/types'
import { STATUS_LABEL } from '../lib/bookingRules'
import dayjs, { formatRange } from '../lib/dayjs'

const ACTION_LABEL: Record<BookingLog['action'], string> = {
  create: '開設時段',
  book: '約課',
  update: '修改',
  cancel: '取消',
  complete: '完課',
  no_show: '未到課',
}

const ACTION_COLOR: Record<BookingLog['action'], string> = {
  create: 'gray',
  book: 'blue',
  update: 'purple',
  cancel: 'red',
  complete: 'green',
  no_show: 'orange',
}

/** usp_save_therapy_record 寫的 log：action 是 update、reason 固定是這句，歷程裡顯示成「寫治療紀錄」 */
const THERAPY_RECORD_REASON = '寫治療紀錄'
const isTherapyRecord = (l: BookingLog) => l.action === 'update' && l.reason === THERAPY_RECORD_REASON

const slot = (l: BookingLog) => formatRange(l.started_at, l.ended_at, 'MM/DD (dd)')

function changes(log: BookingLog, prev: BookingLog | undefined): string[] {
  if (log.action === 'book') return [`客戶 ${log.client_name}・${log.list_name}`]
  // 取消已預約的時段：這筆 log 的購買紀錄就是被取消的那筆（客戶取消時是快照的例外）
  if (log.action === 'cancel' && log.client_name) {
    return [`${log.canceled_by === 'client' ? '客戶取消' : '治療師取消'}：${log.client_name}・${log.list_name}`]
  }
  if (!prev) return [`${log.employee_name}・${slot(log)}`]
  const result: string[] = []
  if (prev.employee_id !== log.employee_id) result.push(`治療師 ${prev.employee_name} → ${log.employee_name}`)
  if (prev.clinic_id !== log.clinic_id) result.push(`分院 ${prev.clinic_name} → ${log.clinic_name}`)
  if (prev.started_at !== log.started_at || prev.ended_at !== log.ended_at) result.push(`時間 ${slot(prev)} → ${slot(log)}`)
  if (prev.purchased_id !== log.purchased_id && log.purchased_id !== null && prev.purchased_id !== null) {
    result.push(`療程 ${prev.list_name} → ${log.list_name}`)
  }
  return result
}

export default function BookingHistory({ bookingId }: { bookingId: number }) {
  const { data, isLoading } = useBookingLogs(bookingId)
  if (isLoading) return <Spin size="small" />
  if (!data?.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有紀錄" />

  return (
    <Timeline
      items={data.map((log, i) => ({
        color: isTherapyRecord(log) ? 'cyan' : ACTION_COLOR[log.action],
        content: (
          <div>
            <div>
              <strong>{isTherapyRecord(log) ? THERAPY_RECORD_REASON : ACTION_LABEL[log.action]}</strong>
              {log.from_status && !isTherapyRecord(log) && (
                <Tag style={{ marginLeft: 8 }}>
                  {STATUS_LABEL[log.from_status]} → {STATUS_LABEL[log.to_status]}
                </Tag>
              )}
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {dayjs(log.acted_at).format('YYYY/MM/DD HH:mm')}・{log.operator_name ?? (log.actor_type === 'client' ? '客戶' : '系統')}
            </Typography.Text>
            {changes(log, data[i - 1]).map((c) => (
              <div key={c}>{c}</div>
            ))}
            {log.reason && !isTherapyRecord(log) && <div>原因：{log.reason}</div>}
            {log.note && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {log.note}
              </Typography.Text>
            )}
          </div>
        ),
      }))}
    />
  )
}
