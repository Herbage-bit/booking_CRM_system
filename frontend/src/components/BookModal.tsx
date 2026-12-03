/** 約課：把客戶的購買紀錄綁到一個可預約的時段（usp_booking_client）。打開時才掛載，state 每次重新開始。 */

import { App, Descriptions, Form, Modal } from 'antd'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { useBookClient } from '../api/queries'
import type { Booking } from '../api/types'
import { formatRange } from '../lib/dayjs'
import ClientSelect from './ClientSelect'
import PurchasePicker from './PurchasePicker'

interface Props {
  open: boolean
  booking: Booking
  onClose: () => void
}

export default function BookModal({ open, booking, onClose }: Props) {
  const { message } = App.useApp()
  const [clientId, setClientId] = useState<number | null>(null)
  const [purchasedId, setPurchasedId] = useState<number | undefined>()
  const book = useBookClient(booking.booking_id)

  const handleOk = async () => {
    if (clientId === null || purchasedId === undefined) {
      message.warning('請選擇客戶與療程')
      return
    }
    try {
      await book.mutateAsync({ client_id: clientId, purchased_id: purchasedId })
      message.success('已完成約課')
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  return (
    <Modal
      open={open}
      title="約課"
      okText="確認約課"
      okButtonProps={{ disabled: clientId === null || purchasedId === undefined }}
      confirmLoading={book.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
      width={560}
    >
      <Descriptions size="small" column={1} style={{ marginBottom: 16 }}>
        <Descriptions.Item label="時段">{formatRange(booking.started_at, booking.ended_at)}</Descriptions.Item>
        <Descriptions.Item label="治療師">
          {booking.employee_name}（{booking.clinic_name}）
        </Descriptions.Item>
      </Descriptions>
      <Form layout="vertical">
        <Form.Item label="客戶" required>
          <ClientSelect
            value={clientId ?? undefined}
            clinicId={booking.clinic_id}
            onChange={(id) => {
              setClientId(id)
              setPurchasedId(undefined)
            }}
          />
        </Form.Item>
        <Form.Item label="療程" required>
          <PurchasePicker clientId={clientId} value={purchasedId} onChange={setPurchasedId} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
