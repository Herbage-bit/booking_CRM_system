/** 開設時段：單一時段，或在一段日期內依星期幾批次開設。 */

import { Alert, App, Checkbox, DatePicker, Form, Modal, Segmented, Select, Typography } from 'antd'
import type { Dayjs } from 'dayjs'
import { useMemo, useState } from 'react'
import { errorMessage } from '../api/client'
import { useCreateBooking, useCreateBookingBatch } from '../api/queries'
import type { BatchResult, Employee, SlotInput } from '../api/types'
import dayjs, { toApi } from '../lib/dayjs'
import { DURATION_OPTIONS, endsByCloseRule, minutesOf, START_TIME_OPTIONS } from './timeOptions'

export interface SlotDraft {
  employeeId?: number
  start: Date
  durationMinutes?: number
}

interface Props {
  open: boolean
  draft: SlotDraft | null
  therapists: Employee[]
  onClose: () => void
}

interface FormValues {
  employee_id: number
  date: Dayjs
  range: [Dayjs, Dayjs]
  weekdays: number[]
  start_times: string[]
  start_time: string
  duration: number
}

const WEEKDAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: '日一二三四五六'[d] }))
const MAX_BATCH = 100

export default function CreateSlotModal({ open, draft, therapists, onClose }: Props) {
  const { message } = App.useApp()
  const [form] = Form.useForm<FormValues>()
  const [mode, setMode] = useState<'single' | 'batch'>('single')
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null)
  const createOne = useCreateBooking()
  const createBatch = useCreateBookingBatch()

  // 打開時才掛載（見 CalendarPage），所以初始值在掛載時算一次就好
  const [initialValues] = useState<Partial<FormValues>>(() => {
    const start = dayjs(draft?.start ?? dayjs().add(1, 'day').hour(9).minute(0))
    const startTime = start.format('HH:mm')
    return {
      // 日曆有篩選單一治療師時才帶入；否則讓使用者自己選，避免開錯人
      employee_id: draft?.employeeId ?? (therapists.length === 1 ? therapists[0].employee_id : undefined),
      date: start.startOf('day'),
      range: [start.startOf('day'), start.startOf('day').add(6, 'day')],
      weekdays: [1, 2, 3, 4, 5, 6],
      start_time: startTime,
      start_times: [startTime],
      duration: draft?.durationMinutes ?? 60,
    }
  })

  const values = Form.useWatch([], form)
  const batchItems = useMemo(() => (values ? buildBatch(values) : []), [values])

  const handleOk = async () => {
    const v = await form.validateFields()
    try {
      if (mode === 'single') {
        const start = v.date.startOf('day').add(minutesOf(v.start_time), 'minute')
        await createOne.mutateAsync({
          employee_id: v.employee_id,
          started_at: toApi(start),
          ended_at: toApi(start.add(v.duration, 'minute')),
        })
        message.success('已開設時段')
        onClose()
      } else {
        if (batchItems.length === 0) return message.warning('沒有符合條件的時段')
        if (batchItems.length > MAX_BATCH) return message.warning(`一次最多開設 ${MAX_BATCH} 個時段`)
        const result = await createBatch.mutateAsync(batchItems)
        if (result.failed === 0) {
          message.success(`已開設 ${result.created} 個時段`)
          onClose()
        } else {
          setBatchResult(result) // 有失敗的就留在對話框裡顯示原因
        }
      }
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  const therapistOptions = therapists.map((t) => ({ value: t.employee_id, label: t.employee_name }))

  return (
    <Modal
      open={open}
      title="開設時段"
      okText={mode === 'single' ? '開設' : `開設 ${batchItems.length} 個時段`}
      confirmLoading={createOne.isPending || createBatch.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
      width={560}
    >
      <Segmented
        block
        value={mode}
        onChange={(v) => {
          setMode(v as 'single' | 'batch')
          setBatchResult(null)
        }}
        options={[
          { value: 'single', label: '單一時段' },
          { value: 'batch', label: '批次開設' },
        ]}
        style={{ marginBottom: 16 }}
      />
      <Form form={form} layout="vertical" requiredMark={false} initialValues={initialValues}>
        <Form.Item name="employee_id" label="治療師" rules={[{ required: true, message: '請選擇治療師' }]}>
          <Select options={therapistOptions} placeholder="選擇治療師" />
        </Form.Item>

        {mode === 'single' ? (
          <Form.Item label="時間" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <Form.Item name="date" rules={[{ required: true, message: '請選擇日期' }]} style={{ flex: 2 }}>
                <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
              </Form.Item>
              <Form.Item name="start_time" rules={[{ required: true, message: '請選擇開始時間' }]} style={{ flex: 1 }}>
                <Select options={START_TIME_OPTIONS} showSearch />
              </Form.Item>
              <Form.Item name="duration" dependencies={['start_time']} rules={[endsByCloseRule('start_time')]} style={{ flex: 1 }}>
                <Select options={DURATION_OPTIONS} />
              </Form.Item>
            </div>
          </Form.Item>
        ) : (
          <>
            <Form.Item name="range" label="日期範圍" rules={[{ required: true, message: '請選擇日期範圍' }]}>
              <DatePicker.RangePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
            </Form.Item>
            <Form.Item name="weekdays" label="星期" rules={[{ required: true, message: '至少選一天' }]}>
              <Checkbox.Group options={WEEKDAY_OPTIONS} />
            </Form.Item>
            <div style={{ display: 'flex', gap: 8 }}>
              <Form.Item
                name="start_times"
                label="開始時間（可多選）"
                rules={[{ required: true, message: '至少選一個時間' }]}
                style={{ flex: 3 }}
              >
                <Select mode="multiple" options={START_TIME_OPTIONS} />
              </Form.Item>
              <Form.Item
                name="duration"
                label="長度"
                dependencies={['start_times']}
                rules={[endsByCloseRule('start_times')]}
                style={{ flex: 1 }}
              >
                <Select options={DURATION_OPTIONS} />
              </Form.Item>
            </div>
            <Typography.Text type="secondary">
              共 {batchItems.length} 個時段；已過去的時間會略過，與既有時段重疊的會開設失敗並列出原因。
            </Typography.Text>
          </>
        )}
      </Form>

      {batchResult && (
        <Alert
          style={{ marginTop: 16 }}
          type="warning"
          showIcon
          title={`已開設 ${batchResult.created} 個，${batchResult.failed} 個失敗`}
          description={
            <ul style={{ margin: 0, paddingLeft: 18, maxHeight: 160, overflow: 'auto' }}>
              {batchResult.results
                .filter((r) => r.error)
                .map((r) => (
                  <li key={r.started_at}>
                    {dayjs(r.started_at).format('MM/DD (dd) HH:mm')}：{r.error?.message}
                  </li>
                ))}
            </ul>
          }
        />
      )}
    </Modal>
  )
}

function buildBatch(v: Partial<FormValues>): SlotInput[] {
  if (!v.employee_id || !v.range || !v.weekdays?.length || !v.start_times?.length || !v.duration) return []
  const items: SlotInput[] = []
  const now = dayjs()
  const times = [...v.start_times].sort()
  for (let d = v.range[0].startOf('day'); !d.isAfter(v.range[1], 'day'); d = d.add(1, 'day')) {
    if (!v.weekdays.includes(d.day())) continue
    for (const t of times) {
      const start = d.add(minutesOf(t), 'minute')
      if (!start.isAfter(now)) continue
      items.push({
        employee_id: v.employee_id,
        started_at: toApi(start),
        ended_at: toApi(start.add(v.duration, 'minute')),
      })
    }
  }
  return items
}
