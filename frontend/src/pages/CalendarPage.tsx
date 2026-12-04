/**
 * 日曆。目前分院所有治療師的時段放在同一張日曆，用顏色區分治療師；
 * 上方的治療師標籤兼圖例與篩選：都不選＝全部，選了只看選中的。
 * 點空白處開設時段，點時段看詳情並操作。
 */

import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, App, Button, Card, Space, Typography } from 'antd'
import { useState, type CSSProperties } from 'react'
import { Calendar, dayjsLocalizer, type SlotInfo } from 'react-big-calendar'
import { POSITION_THERAPIST, useBookings, useEmployees } from '../api/queries'
import type { Booking, BookingStatus } from '../api/types'
import BookingDrawer from '../components/BookingDrawer'
import CreateSlotModal, { type SlotDraft } from '../components/CreateSlotModal'
import { CLOSE_HOUR, OPEN_HOUR } from '../components/timeOptions'
import { useAppSettings } from '../context/AppSettings'
import { STATUS_LABEL } from '../lib/bookingRules'
import dayjs, { formatTimeRange, toApi } from '../lib/dayjs'
import { therapistColor } from '../lib/therapistColors'

const localizer = dayjsLocalizer(dayjs)

type CalendarView = 'day' | 'week'

interface CalendarEvent {
  id: number
  title: string
  start: Date
  end: Date
  booking: Booking
}

interface TherapistChip {
  id: number
  name: string
}

// 日曆只顯示還在排程上的時段。canceled 只會是員工取消（撤掉空時段、治療師請假），不放在日曆上；
// 客戶取消會回到 pending，紀錄在操作歷程。
const CALENDAR_STATUSES: BookingStatus[] = ['pending', 'booked', 'completed', 'no_show']

const MIN_TIME = new Date(1970, 0, 1, OPEN_HOUR, 0)
// 營業到 24:00；rbc 的 max 要在同一天內，用 23:59:59
const MAX_TIME = dayjs(new Date(1970, 0, 1, CLOSE_HOUR - 1)).endOf('hour').toDate()

function EventContent({ event }: { event: CalendarEvent }) {
  const b = event.booking
  return (
    <div className="event-body">
      {/* 狀態放在治療師那一行：完課時客戶、療程會畫刪除線，狀態本身不畫 */}
      <div className="event-therapist">
        {b.employee_name}
        {b.status !== 'pending' && b.status !== 'booked' && `・${STATUS_LABEL[b.status]}`}
      </div>
      {b.status === 'pending' ? (
        <div>可預約</div>
      ) : (
        <>
          <div>
            <strong>{b.client_name}</strong>
          </div>
          <div className="event-therapy">{b.list_name}</div>
        </>
      )}
    </div>
  )
}

export default function CalendarPage() {
  const { message } = App.useApp()
  const { clinicId } = useAppSettings()
  const [view, setView] = useState<CalendarView>('week')
  const [date, setDate] = useState(() => new Date())
  const [filterIds, setFilterIds] = useState<number[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [slotDraft, setSlotDraft] = useState<SlotDraft | null>(null)

  const rangeStart = dayjs(date).startOf(view === 'day' ? 'day' : 'week')
  const rangeEnd = rangeStart.add(1, view)

  const employees = useEmployees()
  // 可以開新時段、改派的治療師：沒有登記離職日（SP 規則）
  const assignable = (employees.data ?? []).filter((e) => e.position_id === POSITION_THERAPIST && !e.resigned_on)
  const assignableHere = assignable.filter((e) => e.clinic_id === clinicId)

  // 一次取整間分院的時段，篩選在前端做，切換治療師不用重新查詢
  const bookings = useBookings({
    from: toApi(rangeStart),
    to: toApi(rangeEnd),
    clinic_id: clinicId,
    status: CALENDAR_STATUSES,
  })

  // 治療師標籤：這段期間在這間分院上班的（到職前、離職後的不列），
  // 再補上這間分院有時段、但已轉調的治療師，避免時段沒有對應的標籤
  const chips: TherapistChip[] = (employees.data ?? [])
    .filter(
      (e) =>
        e.position_id === POSITION_THERAPIST &&
        e.clinic_id === clinicId &&
        !dayjs(e.on_board_date).isAfter(rangeEnd) &&
        (!e.resigned_on || dayjs(e.resigned_on).isAfter(rangeStart)),
    )
    .map((e) => ({ id: e.employee_id, name: e.employee_name }))
  for (const b of bookings.data ?? []) {
    if (!chips.some((c) => c.id === b.employee_id)) chips.push({ id: b.employee_id, name: b.employee_name })
  }

  // 換分院後，原本選的治療師可能不在這裡；只留還在清單上的，都沒有就是全部
  const activeFilter = filterIds.filter((id) => chips.some((c) => c.id === id))
  const isShown = (employeeId: number) => activeFilter.length === 0 || activeFilter.includes(employeeId)
  const toggleChip = (id: number) =>
    setFilterIds(activeFilter.includes(id) ? activeFilter.filter((x) => x !== id) : [...activeFilter, id])

  const events: CalendarEvent[] = (bookings.data ?? [])
    .filter((b) => isShown(b.employee_id))
    .map((b) => ({
      id: b.booking_id,
      title: `${b.employee_name} ${b.status === 'pending' ? '可預約' : `${b.client_name} ${b.list_name}`}`,
      start: new Date(b.started_at),
      end: new Date(b.ended_at),
      booking: b,
    }))

  const handleSelectSlot = (slot: SlotInfo) => {
    if (!dayjs(slot.start).isAfter(dayjs())) {
      message.warning('不能開設過去的時段')
      return
    }
    const dragged = slot.action === 'select' ? dayjs(slot.end).diff(slot.start, 'minute') : undefined
    setSlotDraft({
      // 只篩選一位治療師時，直接帶入；否則在對話框裡選
      employeeId: activeFilter.length === 1 ? activeFilter[0] : undefined,
      start: slot.start,
      durationMinutes: dragged && dragged >= 30 ? dragged : undefined,
    })
  }

  return (
    <Card
      className="calendar-card"
      title={
        <Space wrap size={[16, 8]}>
          <Space size={12}>
            {CALENDAR_STATUSES.map((status) => (
              <Typography.Text key={status} type="secondary" style={{ fontSize: 12 }}>
                <span className={`legend-swatch booking-event status-${status}`} />
                {STATUS_LABEL[status]}
              </Typography.Text>
            ))}
          </Space>
        </Space>
      }
      extra={
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => bookings.refetch()} loading={bookings.isFetching}>
            重新整理
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() =>
              setSlotDraft({
                employeeId: activeFilter.length === 1 ? activeFilter[0] : undefined,
                start: dayjs().add(1, 'day').hour(9).minute(0).toDate(),
              })
            }
          >
            開設時段
          </Button>
        </Space>
      }
    >
      <div className="therapist-filter">
        <Typography.Text type="secondary">治療師</Typography.Text>
        <button
          type="button"
          className={`therapist-chip all${activeFilter.length === 0 ? ' checked' : ''}`}
          onClick={() => setFilterIds([])}
        >
          全部
        </button>
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`therapist-chip${activeFilter.includes(c.id) ? ' checked' : ''}`}
            style={{ '--tc': therapistColor(c.id) } as CSSProperties}
            onClick={() => toggleChip(c.id)}
          >
            <span className="therapist-dot" />
            {c.name}
          </button>
        ))}
        {activeFilter.length > 0 && (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            只顯示 {activeFilter.length} 位，點「全部」取消篩選
          </Typography.Text>
        )}
      </div>

      {bookings.isError && <Alert type="error" showIcon title={bookings.error.message} style={{ marginBottom: 12 }} />}
      {chips.length === 0 && !employees.isLoading && (
        <Alert type="info" showIcon title="這間分院在這段期間沒有治療師" style={{ marginBottom: 12 }} />
      )}
      <Calendar<CalendarEvent>
        localizer={localizer}
        culture="zh-tw"
        events={events}
        view={view}
        views={['day', 'week']}
        onView={(v) => setView(v === 'week' ? 'week' : 'day')}
        date={date}
        onNavigate={setDate}
        step={30}
        timeslots={2}
        min={MIN_TIME}
        max={MAX_TIME}
        // 同時段多位治療師並排顯示，不互相疊住
        dayLayoutAlgorithm="no-overlap"
        selectable
        onSelectSlot={handleSelectSlot}
        onSelectEvent={(e) => setSelectedId(e.id)}
        eventPropGetter={(e) => ({
          className: `booking-event status-${e.booking.status}${dayjs(e.end).isBefore(dayjs()) ? ' past' : ''}`,
          style: { '--tc': therapistColor(e.booking.employee_id) } as CSSProperties,
        })}
        // 結束在 24:00 的時段，結束時間是隔天 00:00；不開這個會被當成跨日事件放到整天列（已隱藏）
        showMultiDayTimes
        components={{ event: EventContent }}
        formats={{
          timeGutterFormat: 'HH:mm',
          eventTimeRangeFormat: ({ start, end }) => formatTimeRange(start, end),
          // 結束在 24:00 的時段超出日曆的 max（23:59:59），rbc 改用這個格式
          eventTimeRangeStartFormat: ({ start, end }) => formatTimeRange(start, end),
          selectRangeFormat: ({ start, end }) => formatTimeRange(start, end),
          dayHeaderFormat: 'YYYY 年 M 月 D 日 dddd',
          dayRangeHeaderFormat: ({ start, end }) => `${dayjs(start).format('YYYY 年 M 月 D 日')} – ${dayjs(end).format('M 月 D 日')}`,
          dayFormat: 'M/D (dd)',
        }}
        messages={{ today: '今天', previous: '‹ 前一' + (view === 'day' ? '天' : '週'), next: '下一' + (view === 'day' ? '天' : '週') + ' ›', day: '日', week: '週' }}
        scrollToTime={new Date(1970, 0, 1, 9, 0)}
      />

      {/* 打開時才掛載：每次依點選的位置重新帶入初始值 */}
      {slotDraft !== null && (
        <CreateSlotModal open draft={slotDraft} therapists={assignableHere} onClose={() => setSlotDraft(null)} />
      )}
      <BookingDrawer bookingId={selectedId} therapists={assignable} onClose={() => setSelectedId(null)} />
    </Card>
  )
}
