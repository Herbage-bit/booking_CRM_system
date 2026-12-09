import { CalendarOutlined, EnvironmentOutlined, ReloadOutlined, UserOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Card, Empty, Skeleton, Tag, Typography } from 'antd'
import { errorMessage } from '../api/client'
import dayjs, { formatTimeRange } from '../lib/dayjs'
import { getBookings, type LiffBooking, type LiffProfile } from './api'

/** 我的預約：本人在各分院還沒開始的預約（vw_client_booking_check，後端只回還沒開始的） */
export default function BookingsView({ profile }: { profile: LiffProfile }) {
  const bookings = useQuery({ queryKey: ['liff', 'bookings'], queryFn: getBookings })
  const sorted = [...(bookings.data ?? [])].sort((a, b) => a.started_at.localeCompare(b.started_at))

  return (
    <>
      <div className="liff-greeting">
        <Typography.Title level={4} style={{ margin: 0 }}>
          {profile.client_name} 您好
        </Typography.Title>
        <Typography.Text type="secondary">{profile.clinic_names.join('、')}</Typography.Text>
      </div>

      <div className="liff-section-title">
        <Typography.Text strong>即將到來的預約</Typography.Text>
        <Button
          type="text"
          size="small"
          icon={<ReloadOutlined />}
          loading={bookings.isFetching}
          onClick={() => bookings.refetch()}
        >
          重新整理
        </Button>
      </div>

      {bookings.isPending ? (
        <Card>
          <Skeleton active />
        </Card>
      ) : bookings.isError ? (
        <Alert type="error" showIcon title={errorMessage(bookings.error)} />
      ) : sorted.length === 0 ? (
        <Card>
          <Empty description="目前沒有即將到來的預約" />
        </Card>
      ) : (
        sorted.map((booking) => <BookingCard key={booking.booking_id} booking={booking} />)
      )}

      <Typography.Paragraph type="secondary" className="liff-hint">
        需要更改或取消預約，請直接聯絡診所。
      </Typography.Paragraph>
    </>
  )
}

function BookingCard({ booking }: { booking: LiffBooking }) {
  const start = dayjs(booking.started_at)
  const isToday = start.isSame(dayjs(), 'day')

  return (
    <Card className="liff-booking" size="small">
      <div className="liff-booking-date">
        <CalendarOutlined />
        <span>{start.format('M/D (dd)')}</span>
        <span>{formatTimeRange(booking.started_at, booking.ended_at)}</span>
        {isToday && <Tag color="blue">今天</Tag>}
      </div>
      <div className="liff-booking-row">
        <Tag color="geekblue">{booking.list_name}</Tag>
      </div>
      <div className="liff-booking-row">
        <EnvironmentOutlined /> {booking.clinic_name}
        <span className="liff-dot">·</span>
        <UserOutlined /> 治療師 {booking.employee_name}
      </div>
    </Card>
  )
}
