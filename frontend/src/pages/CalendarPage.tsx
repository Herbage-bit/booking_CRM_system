/**
 * 日曆。目前分院所有治療師的時段放在同一張日曆，用顏色區分治療師；
 * 上方的治療師標籤兼圖例與篩選：都不選＝全部，選了只看選中的。
 * 點空白處開設時段，點時段看詳情並操作；滑鼠移上去用 Popover 顯示完整資訊。
 * 上方工具列（前後切換、跳日期、日 / 週）自己做，不用 react-big-calendar 內建的。
 */

import { LeftOutlined, PlusOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons'
import { Alert, App, Button, Card, DatePicker, Popover, Segmented, Space, Spin, Tag, Tooltip, Typography } from 'antd'
import {
  cloneElement,
  createContext,
  useContext,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import {
  Calendar,
  dayjsLocalizer,
  type EventWrapperProps,
  type HeaderProps,
  type SlotInfo,
} from 'react-big-calendar'
import { POSITION_THERAPIST, useBookings, useEmployees } from '../api/queries'
import type { Booking, BookingStatus } from '../api/types'
import BookingDrawer from '../components/BookingDrawer'
import CreateSlotModal, { type SlotDraft } from '../components/CreateSlotModal'
import { CLOSE_HOUR, OPEN_HOUR } from '../components/timeOptions'
import { useAppSettings } from '../context/AppSettings'
import { STATUS_COLOR, STATUS_LABEL } from '../lib/bookingRules'
import dayjs, { formatRange, formatTimeRange, toApi } from '../lib/dayjs'
import { therapistColor } from '../lib/therapistColors'

const localizer = dayjsLocalizer(dayjs)

type CalendarView = 'day' | 'week'

interface CalendarEvent {
  id: number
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

const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6

/**
 * 框裡第一行治療師，接著：已預約顯示客戶姓名；完課顯示客戶姓名與「完課」；
 * 可預約、未到課只顯示狀態
 */
function EventContent({ event }: { event: CalendarEvent }) {
  const b = event.booking
  return (
    <div className="event-body">
      <div className="event-therapist">{b.employee_name}</div>
      {(b.status === 'booked' || b.status === 'completed') && <div>{b.client_name}</div>}
      {b.status !== 'booked' && <div>{STATUS_LABEL[b.status]}</div>}
    </div>
  )
}

/** 滑鼠移上去的完整資訊：框裡放不下療程、格子窄時名字也會被截斷 */
function EventDetail({ booking: b }: { booking: Booking }) {
  const rows: [string, ReactNode][] = [
    ['治療師', b.employee_name],
    ['狀態', <Tag key="s" color={STATUS_COLOR[b.status]} variant="filled">{STATUS_LABEL[b.status]}</Tag>],
  ]
  if (b.client_name) rows.push(['客戶', b.client_name])
  if (b.list_name) rows.push(['療程', b.list_name])
  return (
    <div className="event-popover">
      <div className="event-popover-time">{formatRange(b.started_at, b.ended_at, 'M/D (dd)')}</div>
      {rows.map(([k, v]) => (
        <div key={k} className="event-popover-row">
          <span className="event-popover-key">{k}</span>
          <span>{v}</span>
        </div>
      ))}
      <div className="event-popover-hint">點一下看詳情與操作</div>
    </div>
  )
}

// 週檢視的格子窄，Popover 放右邊；日檢視的格子幾乎佔滿整排，放右邊會被翻到左邊蓋住側邊欄，改放上面
const PopoverPlacement = createContext<'right' | 'top'>('right')

type EventChild = ReactElement<{ onClick?: (e: MouseEvent<HTMLElement>) => void }>

/** 包住整個時段框（含時間那一行），滑鼠移上去就顯示；點下去開抽屜時收起來 */
function EventWrapper({ event, children }: EventWrapperProps<CalendarEvent> & { children?: EventChild }) {
  const placement = useContext(PopoverPlacement)
  const [open, setOpen] = useState(false)
  if (!children) return null
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      content={<EventDetail booking={event.booking} />}
      placement={placement}
      mouseEnterDelay={0.3}
      styles={{ container: { '--tc': therapistColor(event.booking.employee_id) } as CSSProperties }}
      classNames={{ root: 'event-popover-root' }}
    >
      {cloneElement(children, {
        onClick: (e: MouseEvent<HTMLElement>) => {
          setOpen(false)
          children.props.onClick?.(e)
        },
      })}
    </Popover>
  )
}

/** 日期標題：週六、週日換顏色 */
function DayHeader({ date, label }: HeaderProps) {
  return <span className={isWeekend(date) ? 'weekend-header' : undefined}>{label}</span>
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
      start: new Date(b.started_at),
      end: new Date(b.ended_at),
      booking: b,
    }))

  // 頁首的摘要：這段期間（套用治療師篩選後）各狀態的時段數
  const counts = CALENDAR_STATUSES.map((st) => ({ status: st, n: events.filter((e) => e.booking.status === st).length }))

  const rangeLabel =
    view === 'day'
      ? rangeStart.format('YYYY 年 M 月 D 日 dddd')
      : `${rangeStart.format('YYYY 年 M 月 D 日')} – ${rangeEnd.subtract(1, 'day').format(
          rangeStart.year() === rangeEnd.subtract(1, 'day').year() ? 'M 月 D 日' : 'YYYY 年 M 月 D 日',
        )}`
  const unit = view === 'day' ? '天' : '週'
  const shift = (n: number) => setDate(dayjs(date).add(n, view).toDate())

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
        <Space size={12} wrap>
          <span>預約排程</span>
          <Space size={4} wrap>
            {counts.map(({ status, n }) => (
              <Tag key={status} color={STATUS_COLOR[status]} variant="filled" className="summary-tag">
                {STATUS_LABEL[status]} <b>{n}</b>
              </Tag>
            ))}
          </Space>
        </Space>
      }
      extra={
        <Space>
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
      <div className="calendar-toolbar">
        <Space size={8} wrap>
          <Space.Compact>
            <Tooltip title={`前一${unit}`}>
              <Button icon={<LeftOutlined />} onClick={() => shift(-1)} aria-label={`前一${unit}`} />
            </Tooltip>
            <Button onClick={() => setDate(new Date())}>今天</Button>
            <Tooltip title={`下一${unit}`}>
              <Button icon={<RightOutlined />} onClick={() => shift(1)} aria-label={`下一${unit}`} />
            </Tooltip>
          </Space.Compact>
          <DatePicker
            value={dayjs(date)}
            onChange={(d) => d && setDate(d.toDate())}
            allowClear={false}
            format="YYYY/MM/DD"
            style={{ width: 140 }}
            aria-label="跳到日期"
          />
        </Space>
        <Typography.Title level={4} className="calendar-range">
          {rangeLabel}
        </Typography.Title>
        <Space size={8}>
          <Segmented<CalendarView>
            value={view}
            onChange={setView}
            options={[
              { label: '日', value: 'day' },
              { label: '週', value: 'week' },
            ]}
          />
          <Tooltip title="重新整理">
            <Button
              icon={<ReloadOutlined />}
              onClick={() => bookings.refetch()}
              loading={bookings.isFetching}
              aria-label="重新整理"
            />
          </Tooltip>
        </Space>
      </div>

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
      {/* 換週、換分院重新查詢時日曆淡出，避免看起來像卡住（短於 200ms 不顯示） */}
      <Spin spinning={bookings.isFetching} delay={200}>
      <PopoverPlacement value={view === 'day' ? 'top' : 'right'}>
      <Calendar<CalendarEvent>
        localizer={localizer}
        culture="zh-tw"
        events={events}
        view={view}
        views={['day', 'week']}
        onView={(v) => setView(v === 'week' ? 'week' : 'day')}
        date={date}
        onNavigate={setDate}
        // 工具列自己做（上面的 calendar-toolbar）
        toolbar={false}
        // 不用瀏覽器原生的提示，改用 EventWrapper 的 Popover
        tooltipAccessor={null}
        dayPropGetter={(d) => (isWeekend(d) ? { className: 'weekend-col' } : {})}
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
          // 已經結束或已完課的時段反灰（完課可以在時段結束前就記）
          className: `booking-event${e.booking.status === 'completed' || dayjs(e.end).isBefore(dayjs()) ? ' past' : ''}`,
          style: { '--tc': therapistColor(e.booking.employee_id) } as CSSProperties,
        })}
        // 結束在 24:00 的時段，結束時間是隔天 00:00；不開這個會被當成跨日事件放到整天列（已隱藏）
        showMultiDayTimes
        components={{ event: EventContent, eventWrapper: EventWrapper, header: DayHeader }}
        formats={{
          timeGutterFormat: 'HH:mm',
          eventTimeRangeFormat: ({ start, end }) => formatTimeRange(start, end),
          // 結束在 24:00 的時段超出日曆的 max（23:59:59），rbc 改用這個格式
          eventTimeRangeStartFormat: ({ start, end }) => formatTimeRange(start, end),
          selectRangeFormat: ({ start, end }) => formatTimeRange(start, end),
          dayFormat: 'M/D (dd)',
        }}
        scrollToTime={new Date(1970, 0, 1, 9, 0)}
      />
      </PopoverPlacement>
      </Spin>

      {/* 打開時才掛載：每次依點選的位置重新帶入初始值 */}
      {slotDraft !== null && (
        <CreateSlotModal open draft={slotDraft} therapists={assignableHere} onClose={() => setSlotDraft(null)} />
      )}
      <BookingDrawer bookingId={selectedId} therapists={assignable} onClose={() => setSelectedId(null)} />
    </Card>
  )
}
