/**
 * 新增或修改客戶。新增時分院 = 目前選的分院（客戶依分院隔離，建檔後不能改）；
 * 修改是整筆覆蓋（usp_update_client），電話、email 清空就是刪掉。打開時才掛載，每次重新帶入初始值。
 */

import { App, DatePicker, Form, Input, Modal, Select } from 'antd'
import type { Dayjs } from 'dayjs'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { useCreateClient, useUpdateClient } from '../api/queries'
import type { Client, Sex } from '../api/types'
import dayjs from '../lib/dayjs'
import { SEX_OPTIONS } from '../lib/labels'

interface Props {
  /** 沒給 = 新增 */
  client?: Client
  clinicId: number
  clinicName: string
  onClose: () => void
  onSaved?: (client: Client) => void
}

interface FormValues {
  client_name: string
  phone?: string
  email?: string
  sex: Sex
  birth_on: Dayjs
  first_visit_on: Dayjs
}

const DATE = 'YYYY-MM-DD'
// 只擋明顯打錯的格式，與 SP 的檢查一致（要有 @ 與網域的點、不能有空白）
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 空白字串送 null：SP 也會把空白存成 NULL，這裡先處理，畫面上的值才一致 */
const blankToNull = (value?: string) => (value?.trim() ? value.trim() : null)

export default function ClientFormModal({ client, clinicId, clinicName, onClose, onSaved }: Props) {
  const { message } = App.useApp()
  const [form] = Form.useForm<FormValues>()
  const create = useCreateClient()
  const update = useUpdateClient(client?.client_id ?? 0)
  const [initialValues] = useState<Partial<FormValues>>(() =>
    client
      ? {
          client_name: client.client_name,
          phone: client.phone ?? undefined,
          email: client.email ?? undefined,
          sex: client.sex,
          birth_on: dayjs(client.birth_on),
          first_visit_on: dayjs(client.first_visit_on),
        }
      : { sex: 'unknown', first_visit_on: dayjs() },
  )

  const handleOk = async () => {
    const v = await form.validateFields()
    const common = {
      client_name: v.client_name.trim(),
      phone: blankToNull(v.phone),
      email: blankToNull(v.email),
      sex: v.sex,
      birth_on: v.birth_on.format(DATE),
      first_visit_on: v.first_visit_on.format(DATE),
    }
    try {
      const saved = client
        ? await update.mutateAsync(common)
        : await create.mutateAsync({ ...common, clinic_visit: clinicId })
      message.success(client ? '已更新客戶資料' : '已新增客戶')
      onSaved?.(saved)
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  const today = dayjs()
  return (
    <Modal
      open
      title={client ? '編輯客戶' : '新增客戶'}
      okText={client ? '儲存' : '新增'}
      confirmLoading={create.isPending || update.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
      width={520}
    >
      <Form form={form} layout="vertical" requiredMark={false} initialValues={initialValues}>
        <Form.Item label="所屬分院" extra="客戶只能在所屬分院上課，建檔後不能更改">
          <Input value={client?.clinic_name ?? clinicName} disabled />
        </Form.Item>
        <Form.Item
          name="client_name"
          label="姓名"
          rules={[
            { required: true, whitespace: true, message: '請輸入姓名' },
            { max: 20, message: '姓名最多 20 個字' },
          ]}
        >
          <Input />
        </Form.Item>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="phone" label="電話" rules={[{ max: 20, message: '電話最多 20 個字' }]} style={{ flex: 1 }}>
            <Input placeholder="選填，同分院不可重複" />
          </Form.Item>
          <Form.Item name="sex" label="性別" rules={[{ required: true }]} style={{ width: 120 }}>
            <Select options={SEX_OPTIONS} />
          </Form.Item>
        </div>
        <Form.Item
          name="email"
          label="Email"
          rules={[
            { max: 254, message: 'email 最多 254 個字' },
            { pattern: EMAIL_PATTERN, message: 'email 格式不正確' },
          ]}
        >
          <Input placeholder="選填，同分院不可重複" />
        </Form.Item>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="birth_on" label="生日" rules={[{ required: true, message: '請選擇生日' }]} style={{ flex: 1 }}>
            <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isAfter(today, 'day')} />
          </Form.Item>
          <Form.Item
            name="first_visit_on"
            label="初診日"
            dependencies={['birth_on']}
            rules={[
              { required: true, message: '請選擇初診日' },
              ({ getFieldValue }) => ({
                validator(_, value?: Dayjs) {
                  const birth: Dayjs | undefined = getFieldValue('birth_on')
                  if (!value || !birth || !value.isBefore(birth, 'day')) return Promise.resolve()
                  return Promise.reject(new Error('初診日不可早於生日'))
                },
              }),
            ]}
            style={{ flex: 1 }}
          >
            <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isAfter(today, 'day')} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  )
}
