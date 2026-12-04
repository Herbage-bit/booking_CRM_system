/** 換療程：把已預約時段改綁同一位客戶的另一筆購買紀錄（usp_change_booking_purchase）。 */

import { App, Form, Input, Modal, Typography } from 'antd'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { useChangePurchase } from '../api/queries'
import type { Booking } from '../api/types'
import PurchasePicker from './PurchasePicker'

interface Props {
  open: boolean
  booking: Booking
  onClose: () => void
}

export default function ChangePurchaseModal({ open, booking, onClose }: Props) {
  const { message } = App.useApp()
  const [purchasedId, setPurchasedId] = useState<number | undefined>()
  const [reason, setReason] = useState('')
  const change = useChangePurchase(booking.booking_id)

  const handleOk = async () => {
    if (purchasedId === undefined) return
    try {
      await change.mutateAsync({ purchased_id: purchasedId, reason: reason.trim() || undefined })
      message.success('已更換療程')
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  return (
    <Modal
      open={open}
      title="換療程"
      okText="更換"
      okButtonProps={{ disabled: purchasedId === undefined }}
      confirmLoading={change.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
    >
      <Typography.Paragraph type="secondary">
        客戶 {booking.client_name}，目前療程：{booking.list_name}。只能換成同一位客戶的其他療程；要換客戶請取消後重新約課。
      </Typography.Paragraph>
      <Form layout="vertical">
        <Form.Item label="改用">
          <PurchasePicker
            clientId={booking.client_id}
            value={purchasedId}
            onChange={setPurchasedId}
            excludeId={booking.purchased_id}
          />
        </Form.Item>
        <Form.Item label="原因（選填）">
          <Input.TextArea rows={2} maxLength={200} showCount value={reason} onChange={(e) => setReason(e.target.value)} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
