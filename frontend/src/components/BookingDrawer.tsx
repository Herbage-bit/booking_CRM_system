/** 預約詳情：狀態、客戶、療程與剩餘堂數，所有操作按鈕，以及操作歷程。 */

import { App, Button, Descriptions, Divider, Drawer, Popconfirm, Space, Spin, Tag, Tooltip, Typography } from 'antd'
import { useState, type ReactNode } from 'react'
import { errorMessage } from '../api/client'
import { useBooking, useChangeStatus, useClientPurchases, type ChangeStatusInput } from '../api/queries'
import type { Booking, Employee } from '../api/types'
import {
  canBook,
  canCancel,
  canChangePurchase,
  canComplete,
  canNoShow,
  canReschedule,
  STATUS_COLOR,
  STATUS_LABEL,
  type Rule,
} from '../lib/bookingRules'
import dayjs, { formatRange } from '../lib/dayjs'
import BookingHistory from './BookingHistory'
import BookModal from './BookModal'
import ChangePurchaseModal from './ChangePurchaseModal'
import ReasonModal from './ReasonModal'
import RescheduleModal from './RescheduleModal'

interface Props {
  bookingId: number | null
  therapists: Employee[]
  onClose: () => void
}

type Dialog = 'book' | 'reschedule' | 'change-purchase' | 'cancel-client' | 'cancel-employee' | 'no-show' | null

export default function BookingDrawer({ bookingId, therapists, onClose }: Props) {
  const { data: booking, isLoading } = useBooking(bookingId)
  return (
    <Drawer open={bookingId !== null} onClose={onClose} size={480} title={booking ? `預約 #${booking.booking_id}` : '預約'}>
      {isLoading || !booking ? <Spin /> : <BookingDetail booking={booking} therapists={therapists} />}
    </Drawer>
  )
}

function BookingDetail({ booking, therapists }: { booking: Booking; therapists: Employee[] }) {
  const { message } = App.useApp()
  const [dialog, setDialog] = useState<Dialog>(null)
  const changeStatus = useChangeStatus(booking.booking_id)
  const purchases = useClientPurchases(booking.client_id)
  const purchase = purchases.data?.find((p) => p.purchased_id === booking.purchased_id)

  const submitStatus = async (input: ChangeStatusInput, success: string) => {
    const result = await changeStatus.mutateAsync(input)
    message.success(result.new_booking_id ? `${success}，同時段已重新開放（#${result.new_booking_id}）` : success)
  }

  const action = (label: string, rule: Rule, onClick: () => void, extra?: { danger?: boolean; type?: 'primary' }) => {
    const reason = rule(booking)
    const button = (
      <Button danger={extra?.danger} type={extra?.type} disabled={reason !== null} onClick={onClick}>
        {label}
      </Button>
    )
    return reason ? (
      <Tooltip key={label} title={reason}>
        {button}
      </Tooltip>
    ) : (
      <span key={label}>{button}</span>
    )
  }

  let actions: ReactNode[] = []
  if (booking.status === 'pending') {
    actions = [
      action('約課', canBook, () => setDialog('book'), { type: 'primary' }),
      action('改期', canReschedule, () => setDialog('reschedule')),
      action('撤掉時段', canCancel, () => setDialog('cancel-employee'), { danger: true }),
    ]
  } else if (booking.status === 'booked') {
    actions = [
      <Popconfirm
        key="complete"
        title="確認完課？"
        description="完課後扣 1 堂並列入業績。"
        okText="完課"
        disabled={canComplete(booking) !== null}
        onConfirm={() => submitStatus({ status: 'completed' }, '已記完課').catch((e) => message.error(errorMessage(e)))}
      >
        <Button type="primary" disabled={canComplete(booking) !== null}>
          完課
        </Button>
      </Popconfirm>,
      action('爽約', canNoShow, () => setDialog('no-show')),
      action('改期', canReschedule, () => setDialog('reschedule')),
      action('換療程', canChangePurchase, () => setDialog('change-purchase')),
      action('客戶取消', canCancel, () => setDialog('cancel-client'), { danger: true }),
      action('治療師取消', canCancel, () => setDialog('cancel-employee'), { danger: true }),
    ]
  }

  return (
    <>
      <Descriptions size="small" column={1} bordered>
        <Descriptions.Item label="狀態">
          <Tag color={STATUS_COLOR[booking.status]}>{STATUS_LABEL[booking.status]}</Tag>
          {booking.canceled_by && (
            <Typography.Text type="secondary">{booking.canceled_by === 'client' ? '客戶取消' : '治療師取消'}</Typography.Text>
          )}
        </Descriptions.Item>
        <Descriptions.Item label="時間">{formatRange(booking.started_at, booking.ended_at)}</Descriptions.Item>
        <Descriptions.Item label="治療師">
          {booking.employee_name}（{booking.clinic_name}）
        </Descriptions.Item>
        {booking.client_id !== null && (
          <>
            <Descriptions.Item label="客戶">{booking.client_name}</Descriptions.Item>
            <Descriptions.Item label="療程">
              {booking.list_name}
              {purchase && (
                <Typography.Text type="secondary">
                  {' '}
                  （已用 {purchase.used_count} / {purchase.session_count} 堂，剩 {purchase.remaining_count} 堂
                  {purchase.refund_at ? '，已退費' : ''}）
                </Typography.Text>
              )}
            </Descriptions.Item>
          </>
        )}
        {booking.booked_at && <Descriptions.Item label="約課時間">{dayjs(booking.booked_at).format('YYYY/MM/DD HH:mm')}</Descriptions.Item>}
        {booking.completed_at && (
          <Descriptions.Item label="完課時間">{dayjs(booking.completed_at).format('YYYY/MM/DD HH:mm')}</Descriptions.Item>
        )}
        {booking.canceled_at && (
          <Descriptions.Item label="取消時間">{dayjs(booking.canceled_at).format('YYYY/MM/DD HH:mm')}</Descriptions.Item>
        )}
      </Descriptions>

      {actions.length > 0 && (
        <Space wrap style={{ marginTop: 16 }}>
          {actions}
        </Space>
      )}

      <Divider titlePlacement="start">操作歷程</Divider>
      <BookingHistory bookingId={booking.booking_id} />

      {/* 打開時才掛載：每次都是新的 state，不用手動重設 */}
      {dialog === 'book' && <BookModal open booking={booking} onClose={() => setDialog(null)} />}
      {dialog === 'reschedule' && (
        <RescheduleModal open booking={booking} therapists={therapists} onClose={() => setDialog(null)} />
      )}
      {dialog === 'change-purchase' && <ChangePurchaseModal open booking={booking} onClose={() => setDialog(null)} />}
      <ReasonModal
        open={dialog === 'cancel-client'}
        title="客戶取消"
        description="不扣堂；同一時間會以同一位治療師重新開放為可預約的時段。"
        okText="確認取消"
        danger
        onSubmit={(reason) => submitStatus({ status: 'canceled', canceled_by: 'client', reason }, '已取消')}
        onClose={() => setDialog(null)}
      />
      <ReasonModal
        open={dialog === 'cancel-employee'}
        title={booking.status === 'pending' ? '撤掉時段' : '治療師取消'}
        description={
          booking.status === 'pending'
            ? '這個時段會改為已取消，不再開放預約。'
            : '不扣堂；這個時段不會重新開放（例如治療師請假）。'
        }
        okText="確認"
        danger
        placeholder="原因（選填），例如：治療師請假"
        onSubmit={(reason) => submitStatus({ status: 'canceled', canceled_by: 'employee', reason }, '已取消')}
        onClose={() => setDialog(null)}
      />
      <ReasonModal
        open={dialog === 'no-show'}
        title="記為爽約"
        description="爽約不扣堂。"
        okText="記為爽約"
        onSubmit={(reason) => submitStatus({ status: 'no_show', reason }, '已記爽約')}
        onClose={() => setDialog(null)}
      />
    </>
  )
}
