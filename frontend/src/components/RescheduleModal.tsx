/** 改期：修改時段的時間與治療師（usp_reschedule_booking）。可預約與已預約的時段都可以改。 */

import { App, DatePicker, Form, Input, Modal, Select, Typography } from 'antd'
import type { Dayjs } from 'dayjs'
import { errorMessage } from '../api/client'
import { useReschedule } from '../api/queries'
import type { Booking, Employee } from '../api/types'
import dayjs, { formatRange, toApi } from '../lib/dayjs'
import { DURATION_OPTIONS, endsByCloseRule, minutesOf, START_TIME_OPTIONS } from './timeOptions'

interface Props {
  open: boolean
  booking: Booking
  /** 可以改派的治療師（沒有登記離職日的） */
  therapists: Employee[]
  onClose: () => void
}

interface FormValues {
  employee_id: number
  date: Dayjs
  start_time: string
  duration: number
  reason?: string
}

export default function RescheduleModal({ open, booking, therapists, onClose }: Props) {
  const { message } = App.useApp()
  const [form] = Form.useForm<FormValues>()
  const reschedule = useReschedule(booking.booking_id)

  // 打開時才掛載（見 BookingDrawer），初始值取目前的時段
  const start0 = dayjs(booking.started_at)
  const currentDuration = dayjs(booking.ended_at).diff(start0, 'minute')
  const initialValues: Partial<FormValues> = {
    employee_id: booking.employee_id,
    date: start0.startOf('day'),
    start_time: start0.format('HH:mm'),
    duration: currentDuration,
  }

  const handleOk = async () => {
    const v = await form.validateFields()
    const start = v.date.startOf('day').add(minutesOf(v.start_time), 'minute')
    try {
      await reschedule.mutateAsync({
        employee_id: v.employee_id,
        started_at: toApi(start),
        ended_at: toApi(start.add(v.duration, 'minute')),
        reason: v.reason?.trim() || undefined,
      })
      message.success('已改期')
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  // 已預約：客戶只能在所屬分院上課，只列那間分院的治療師（SP 也會擋，50212）。
  // 空時段：可以改派到任何分院，依分院分組；時段的分院會跟著新治療師改（由 SP 決定）
  const clientClinicId = booking.status === 'booked' ? booking.client_clinic_id : null
  const candidates = clientClinicId === null ? therapists : therapists.filter((t) => t.clinic_id === clientClinicId)
  const groups = new Map<string, { value: number; label: string }[]>()
  for (const t of candidates) {
    const list = groups.get(t.clinic_name) ?? []
    list.push({ value: t.employee_id, label: t.employee_name })
    groups.set(t.clinic_name, list)
  }
  const durationOptions = DURATION_OPTIONS.some((o) => o.value === currentDuration)
    ? DURATION_OPTIONS
    : [...DURATION_OPTIONS, { value: currentDuration, label: `${currentDuration} 分鐘` }]

  return (
    <Modal
      open={open}
      title="改期 / 改派治療師"
      okText="儲存"
      confirmLoading={reschedule.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
      width={560}
    >
      <Typography.Paragraph type="secondary">
        目前：{formatRange(booking.started_at, booking.ended_at)}・{booking.employee_name}
        {booking.client_name && `・客戶 ${booking.client_name}`}
      </Typography.Paragraph>
      <Form form={form} layout="vertical" requiredMark={false} initialValues={initialValues}>
        <Form.Item
          name="employee_id"
          label="治療師"
          rules={[{ required: true }]}
          extra={clientClinicId !== null ? `已預約的時段只能改給客戶所屬分院（${booking.client_clinic_name}）的治療師` : undefined}
        >
          <Select options={[...groups].map(([label, options]) => ({ label, options }))} />
        </Form.Item>
        <Form.Item label="時間" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <Form.Item name="date" rules={[{ required: true }]} style={{ flex: 2 }}>
              <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
            </Form.Item>
            <Form.Item name="start_time" rules={[{ required: true }]} style={{ flex: 1 }}>
              <Select options={START_TIME_OPTIONS} showSearch />
            </Form.Item>
            <Form.Item name="duration" dependencies={['start_time']} rules={[endsByCloseRule('start_time')]} style={{ flex: 1 }}>
              <Select options={durationOptions} />
            </Form.Item>
          </div>
        </Form.Item>
        <Form.Item name="reason" label="原因（選填）">
          <Input.TextArea rows={2} maxLength={200} showCount />
        </Form.Item>
      </Form>
    </Modal>
  )
}
