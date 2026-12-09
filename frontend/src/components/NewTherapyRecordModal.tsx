/**
 * 新增治療紀錄（治療紀錄頁）：選客戶 → 選一堂已完成的課 → 寫紀錄。
 * 課程清單與寫入都沿用客戶治療紀錄頁的 API（GET /clients/{id}/therapy-records、usp_save_therapy_record），
 * 那堂課已經有紀錄時會一起顯示，新寫的接在後面。
 */

import { Alert, Empty, Form, Modal, Select, Space, Tag, Typography } from 'antd'
import { useState } from 'react'
import { useClientTherapyRecords } from '../api/queries'
import ClientSelect from './ClientSelect'
import TherapyRecord from './TherapyRecord'
import { formatRange } from '../lib/dayjs'

interface Props {
  open: boolean
  onClose: () => void
  /** 目前選的分院：只列這間分院的客戶 */
  clinicId: number
}

export default function NewTherapyRecordModal({ open, onClose, clinicId }: Props) {
  const [clientId, setClientId] = useState<number>()
  const [bookingId, setBookingId] = useState<number>()

  const close = () => {
    setClientId(undefined)
    setBookingId(undefined)
    onClose()
  }

  return (
    <Modal title="新增治療紀錄" open={open} onCancel={close} footer={null} centered width={640} destroyOnHidden>
      <Form layout="vertical">
        <Form.Item label="客戶" required>
          <ClientSelect
            clinicId={clinicId}
            value={clientId}
            onChange={(id) => {
              setClientId(id)
              setBookingId(undefined)
            }}
          />
        </Form.Item>
        {clientId !== undefined && (
          <SessionPicker
            key={clientId}
            clientId={clientId}
            bookingId={bookingId}
            onChange={setBookingId}
            onSaved={close}
          />
        )}
      </Form>
    </Modal>
  )
}

interface PickerProps {
  clientId: number
  bookingId?: number
  onChange: (bookingId: number) => void
  onSaved: () => void
}

/** 治療日期（只列已完成的課，新的在前）與紀錄輸入框 */
function SessionPicker({ clientId, bookingId, onChange, onSaved }: PickerProps) {
  const records = useClientTherapyRecords(clientId)
  const rows = records.data ?? []
  const selected = rows.find((b) => b.booking_id === bookingId)

  if (records.isError) return <Alert type="error" showIcon title={records.error.message} />
  if (records.data && rows.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="這位客戶還沒有完成的課" />
  }

  return (
    <>
      <Form.Item label="治療日期" required extra="只列出已完成的課">
        <Select
          value={bookingId}
          onChange={onChange}
          loading={records.isLoading}
          placeholder="選擇要寫紀錄的那堂課"
          options={rows.map((b) => ({
            value: b.booking_id,
            label: (
              <Space>
                {formatRange(b.started_at, b.ended_at)}
                <Typography.Text type="secondary">
                  {b.employee_name}・{b.list_name}
                </Typography.Text>
                {b.therapy_record ? <Tag color="green">已填寫</Tag> : <Tag color="orange">未填寫</Tag>}
              </Space>
            ),
          }))}
        />
      </Form.Item>
      {selected && (
        <Form.Item label="治療紀錄" required>
          <TherapyRecord key={selected.booking_id} booking={selected} onSaved={onSaved} />
        </Form.Item>
      )}
    </>
  )
}
