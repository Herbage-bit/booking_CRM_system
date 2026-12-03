/**
 * 日曆。日檢視：目前分院一位治療師一欄；週檢視：單一治療師一週。
 * 點空白處開設時段，點時段看詳情並操作。
 */

import { PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, App, Button, Card, Select, Space, Switch, Typography } from 'antd'
import { useState } from 'react'
import { Calendar, dayjsLocalizer, type SlotInfo } from 'react-big-calendar'
import { POSITION_THERAPIST, useBookings, useEmployees } from '../api/queries'
import type { Booking, BookingStatus } from '../api/types'
import BookingDrawer from '../components/BookingDrawer'
import CreateSlotModal, { type SlotDraft } from '../components/CreateSlotModal'
import { CLOSE_HOUR, OPEN_HOUR } from '../components/timeOptions'
import { useAppSettings } from '../context/AppSettings'
import { STATUS_LABEL } from '../lib/bookingRules'
import dayjs, { toApi } from '../lib/dayjs'

const localizer = dayjsLocalizer(dayjs)

type CalendarView = 'day' | 'week'

interface CalendarEvent {
  id: number
  title: string
  start: Date
  end: Date
  resourceId: number
  booking: Booking
}

interface Resource {
  id: number
  title: string
}

const LEGEND: { status: BookingStatus; color: string }[] = [
  { status: 'pending', color: '#ffffff' },
  { status: 'booked', color: '#1677ff' },
  { status: 'completed', color: '#2bb57f' },
  { status: 'no_show', color: '#fa8c16' },
  { status: 'canceled', color: '#d9d9d9' },
]

const MIN_TIME = new Date(1970, 0, 1, OPEN_HOUR, 0)
const MAX_TIME = new Date(1970, 0, 1, CLOSE_HOUR, 0)

function EventContent({ event }: { event: CalendarEvent }) {
  const b = event.booking
  if (b.status === 'pending') return <span>可預約</span>
  return (
    <div style={{ lineHeight: 1.3 }}>
      <strong>{b.client_name}</strong>
      <div>{b.list_name}</div>
      {b.status !== 'booked' && <div>{STATUS_LABEL[b.status]}</div>}
    </div>
  )
}

export default function CalendarPage() {
  const { message } = App.useApp()
  const { clinicId } = useAppSettings()
  const [view, setView] = useState<CalendarView>('day')
  const [date, setDate] = useState(() => new Date())
  const [weekEmployeeId, setWeekEmployeeId] = useState<number | null>(null)
  const [showCanceled, setShowCanceled] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [slotDraft, setSlotDraft] = useState<SlotDraft | null>(null)

  const rangeStart = dayjs(date).startOf(view === 'day' ? 'day' : 'week')
  const rangeEnd = rangeStart.add(1, view)

  const employees = useEmployees()
  // 這段期間在這間分院上班的治療師（到職前、離職後的不顯示）
  const therapists = (employees.data ?? []).filter(
    (e) =>
      e.position_id === POSITION_THERAPIST &&
      e.clinic_id === clinicId &&
      !dayjs(e.on_board_date).isAfter(rangeEnd) &&
      (!e.resigned_on || dayjs(e.resigned_on).isAfter(rangeStart)),
  )
  // 可以開新時段、改派的治療師：沒有登記離職日（SP 規則）
  const assignable = (employees.data ?? []).filter((e) => e.position_id === POSITION_THERAPIST && !e.resigned_on)
  const assignableHere = assignable.filter((e) => e.clinic_id === clinicId)

  const weekEmployee = therapists.find((t) => t.employee_id === weekEmployeeId) ?? therapists[0]

  const bookings = useBookings({
    from: toApi(rangeStart),
    to: toApi(rangeEnd),
    clinic_id: clinicId,
    employee_id: view === 'week' ? weekEmployee?.employee_id : undefined,
  })

  const events: CalendarEvent[] = (bookings.data ?? [])
    .filter((b) => showCanceled || b.status !== 'canceled')
    .map((b) => ({
      id: b.booking_id,
      title: b.status === 'pending' ? '可預約' : `${b.client_name} ${b.list_name}`,
      start: new Date(b.started_at),
      end: new Date(b.ended_at),
      resourceId: b.employee_id,
      booking: b,
    }))

  // 治療師欄位；這間分院的時段若屬於已轉調的治療師，也補一欄，避免時段消失
  const resources: Resource[] = therapists.map((t) => ({ id: t.employee_id, title: t.employee_name }))
  for (const b of bookings.data ?? []) {
    if (!resources.some((r) => r.id === b.employee_id)) resources.push({ id: b.employee_id, title: b.employee_name })
  }

  const handleSelectSlot = (slot: SlotInfo) => {
    if (!dayjs(slot.start).isAfter(dayjs())) {
      message.warning('不能開設過去的時段')
      return
    }
    const employeeId = view === 'day' ? Number(slot.resourceId) : weekEmployee?.employee_id
    const dragged = slot.action === 'select' ? dayjs(slot.end).diff(slot.start, 'minute') : undefined
    setSlotDraft({ employeeId, start: slot.start, durationMinutes: dragged && dragged >= 30 ? dragged : undefined })
  }

  return (
    <Card
      className="calendar-card"
      title={
        <Space wrap>
          {view === 'week' && (
            <Select
              style={{ width: 140 }}
              value={weekEmployee?.employee_id}
              onChange={setWeekEmployeeId}
              options={therapists.map((t) => ({ value: t.employee_id, label: t.employee_name }))}
              placeholder="選擇治療師"
            />
          )}
          <Space size={4}>
            <Switch size="small" checked={showCanceled} onChange={setShowCanceled} />
            <Typography.Text>顯示已取消</Typography.Text>
          </Space>
          <Space size={12} style={{ marginLeft: 8 }}>
            {LEGEND.map((l) => (
              <Typography.Text key={l.status} type="secondary" style={{ fontSize: 12 }}>
                <span className="legend-swatch" style={{ background: l.color, border: '1px solid #bfbfbf' }} />
                {STATUS_LABEL[l.status]}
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
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setSlotDraft({ start: dayjs().add(1, 'day').hour(9).minute(0).toDate() })}>
            開設時段
          </Button>
        </Space>
      }
    >
      {bookings.isError && <Alert type="error" showIcon title={bookings.error.message} style={{ marginBottom: 12 }} />}
      {view === 'day' && resources.length === 0 && !employees.isLoading && (
        <Alert type="info" showIcon title="這間分院在這天沒有治療師" style={{ marginBottom: 12 }} />
      )}
      <Calendar<CalendarEvent, Resource>
        localizer={localizer}
        culture="zh-tw"
        events={events}
        view={view}
        views={['day', 'week']}
        onView={(v) => setView(v === 'week' ? 'week' : 'day')}
        date={date}
        onNavigate={setDate}
        resources={view === 'day' ? resources : undefined}
        resourceIdAccessor="id"
        resourceTitleAccessor="title"
        step={30}
        timeslots={2}
        min={MIN_TIME}
        max={MAX_TIME}
        selectable
        onSelectSlot={handleSelectSlot}
        onSelectEvent={(e) => setSelectedId(e.id)}
        eventPropGetter={(e) => ({
          className: `booking-event status-${e.booking.status}${dayjs(e.end).isBefore(dayjs()) ? ' past' : ''}`,
        })}
        components={{ event: EventContent }}
        formats={{
          timeGutterFormat: 'HH:mm',
          eventTimeRangeFormat: ({ start, end }) => `${dayjs(start).format('HH:mm')}–${dayjs(end).format('HH:mm')}`,
          selectRangeFormat: ({ start, end }) => `${dayjs(start).format('HH:mm')}–${dayjs(end).format('HH:mm')}`,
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
