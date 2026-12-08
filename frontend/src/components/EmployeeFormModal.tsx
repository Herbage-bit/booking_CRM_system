/**
 * 新增或修改員工（只限管理員）。打開時才掛載，每次重新帶入初始值。
 * 新增：設定登入帳號與初始密碼（後端以 bcrypt 雜湊）。
 * 修改：整筆覆蓋（usp_update_employee），含轉調分院與離職日；帳號不能改，密碼另由「重設密碼」處理。
 */

import { Alert, App, DatePicker, Form, Input, Modal, Select } from 'antd'
import type { Dayjs } from 'dayjs'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { useClinics, useCreateEmployee, usePositions, useUpdateEmployee } from '../api/queries'
import type { EmployeeDetail, Sex } from '../api/types'
import { useAuth, useCurrentUser } from '../context/Auth'
import dayjs from '../lib/dayjs'
import { blankToNull, EMAIL_PATTERN, passwordProblem } from '../lib/form'
import { SEX_OPTIONS } from '../lib/labels'

interface Props {
  /** 沒給 = 新增 */
  employee?: EmployeeDetail
  /** 新增時預設的分院 */
  defaultClinicId: number
  onClose: () => void
}

interface FormValues {
  employee_name: string
  position_id: number
  clinic_id: number
  username: string
  password: string
  password_confirm: string
  email: string
  phone?: string
  sex: Sex
  birth_on: Dayjs
  on_board_date: Dayjs
  resigned_on?: Dayjs | null
}

const DATE = 'YYYY-MM-DD'

export default function EmployeeFormModal({ employee, defaultClinicId, onClose }: Props) {
  const { message } = App.useApp()
  const { refreshUser } = useAuth()
  const user = useCurrentUser()
  const [form] = Form.useForm<FormValues>()
  const clinics = useClinics()
  const positions = usePositions()
  const create = useCreateEmployee()
  const update = useUpdateEmployee(employee?.employee_id ?? 0)
  const isSelf = employee?.employee_id === user.employee_id
  const [initialValues] = useState<Partial<FormValues>>(() =>
    employee
      ? {
          employee_name: employee.employee_name,
          position_id: employee.position_id,
          clinic_id: employee.clinic_id,
          username: employee.username,
          email: employee.email,
          phone: employee.phone ?? undefined,
          sex: employee.sex,
          birth_on: dayjs(employee.birth_on),
          on_board_date: dayjs(employee.on_board_date),
          resigned_on: employee.resigned_on ? dayjs(employee.resigned_on) : null,
        }
      : { position_id: 2, clinic_id: defaultClinicId, sex: 'unknown', on_board_date: dayjs() },
  )

  // 只能轉到營業中的分院；員工目前所在的分院即使已停業也要列出來，才能修改其他資料
  const clinicOptions = (clinics.data ?? []).map((c) => ({ value: c.clinic_id, label: c.clinic_name }))
  if (employee && !clinicOptions.some((o) => o.value === employee.clinic_id)) {
    clinicOptions.push({ value: employee.clinic_id, label: `${employee.clinic_name}（已停業）` })
  }

  const handleOk = async () => {
    const v = await form.validateFields()
    const common = {
      employee_name: v.employee_name.trim(),
      position_id: v.position_id,
      clinic_id: v.clinic_id,
      email: v.email.trim(),
      phone: blankToNull(v.phone),
      sex: v.sex,
      birth_on: v.birth_on.format(DATE),
      on_board_date: v.on_board_date.format(DATE),
    }
    try {
      if (employee) {
        await update.mutateAsync({ ...common, resigned_on: v.resigned_on ? v.resigned_on.format(DATE) : null })
        message.success('已更新員工資料')
        if (isSelf) await refreshUser()
      } else {
        await create.mutateAsync({ ...common, username: v.username.trim(), password: v.password })
        message.success('已新增員工')
      }
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  const today = dayjs()
  return (
    <Modal
      open
      title={employee ? `編輯員工：${employee.employee_name}` : '新增員工'}
      okText={employee ? '儲存' : '新增'}
      confirmLoading={create.isPending || update.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
      width={560}
    >
      {isSelf && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title="這是你自己的帳號：改成「員工」職位後就不能再管理員工；登記今天離職會立刻登出。"
        />
      )}
      <Form form={form} layout="vertical" requiredMark={false} initialValues={initialValues}>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item
            name="employee_name"
            label="姓名"
            rules={[
              { required: true, whitespace: true, message: '請輸入姓名' },
              { max: 20, message: '姓名最多 20 個字' },
            ]}
            style={{ flex: 1 }}
          >
            <Input />
          </Form.Item>
          <Form.Item name="sex" label="性別" rules={[{ required: true }]} style={{ width: 120 }}>
            <Select options={SEX_OPTIONS} />
          </Form.Item>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="position_id" label="職位" rules={[{ required: true, message: '請選擇職位' }]} style={{ flex: 1 }}>
            <Select
              loading={positions.isLoading}
              options={(positions.data ?? []).map((p) => ({ value: p.position_id, label: p.position_name }))}
            />
          </Form.Item>
          <Form.Item
            name="clinic_id"
            label="所屬分院"
            rules={[{ required: true, message: '請選擇分院' }]}
            extra={employee ? '轉調只影響之後新開的時段' : undefined}
            style={{ flex: 1 }}
          >
            <Select loading={clinics.isLoading} options={clinicOptions} />
          </Form.Item>
        </div>

        <Form.Item
          name="username"
          label="登入帳號"
          extra={employee ? '帳號建立後不能更改' : '全系統不可重複'}
          rules={[
            { required: true, whitespace: true, message: '請輸入登入帳號' },
            { max: 50, message: '帳號最多 50 個字' },
          ]}
        >
          <Input disabled={!!employee} autoComplete="off" />
        </Form.Item>
        {!employee && (
          <div style={{ display: 'flex', gap: 12 }}>
            <Form.Item
              name="password"
              label="初始密碼"
              rules={[
                { required: true, message: '請輸入初始密碼' },
                {
                  validator(_, value?: string) {
                    const problem = value ? passwordProblem(value) : null
                    return problem ? Promise.reject(new Error(problem)) : Promise.resolve()
                  },
                },
              ]}
              style={{ flex: 1 }}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
            <Form.Item
              name="password_confirm"
              label="確認密碼"
              dependencies={['password']}
              rules={[
                { required: true, message: '請再輸入一次密碼' },
                ({ getFieldValue }) => ({
                  validator: (_, value?: string) =>
                    !value || value === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('兩次輸入的密碼不同')),
                }),
              ]}
              style={{ flex: 1 }}
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
          </div>
        )}

        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item
            name="email"
            label="Email"
            rules={[
              { required: true, whitespace: true, message: '請輸入 email' },
              { max: 254, message: 'email 最多 254 個字' },
              { pattern: EMAIL_PATTERN, message: 'email 格式不正確' },
            ]}
            style={{ flex: 1 }}
          >
            <Input placeholder="全系統不可重複" />
          </Form.Item>
          <Form.Item name="phone" label="電話" rules={[{ max: 20, message: '電話最多 20 個字' }]} style={{ flex: 1 }}>
            <Input placeholder="選填" />
          </Form.Item>
        </div>

        <div style={{ display: 'flex', gap: 12 }}>
          <Form.Item name="birth_on" label="生日" rules={[{ required: true, message: '請選擇生日' }]} style={{ flex: 1 }}>
            <DatePicker style={{ width: '100%' }} disabledDate={(d) => d.isAfter(today, 'day')} />
          </Form.Item>
          <Form.Item
            name="on_board_date"
            label="到職日"
            dependencies={['birth_on']}
            rules={[
              { required: true, message: '請選擇到職日' },
              ({ getFieldValue }) => ({
                validator(_, value?: Dayjs) {
                  const birth: Dayjs | undefined = getFieldValue('birth_on')
                  if (!value || !birth || !value.isBefore(birth, 'day')) return Promise.resolve()
                  return Promise.reject(new Error('到職日不可早於生日'))
                },
              }),
            ]}
            style={{ flex: 1 }}
          >
            {/* 可以是未來：先建檔、之後才到職 */}
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
        </div>

        {employee && (
          <Form.Item
            name="resigned_on"
            label="離職日"
            dependencies={['on_board_date']}
            extra="空白 = 在職（清空即撤銷離職）。離職日當天起不能登入；離職日（含）之後還有已預約的時段時無法儲存，請先改派或取消。"
            rules={[
              ({ getFieldValue }) => ({
                validator(_, value?: Dayjs | null) {
                  const onBoard: Dayjs | undefined = getFieldValue('on_board_date')
                  if (!value || !onBoard || !value.isBefore(onBoard, 'day')) return Promise.resolve()
                  return Promise.reject(new Error('離職日不可早於到職日'))
                },
              }),
            ]}
          >
            <DatePicker style={{ width: '100%' }} allowClear placeholder="在職" />
          </Form.Item>
        )}
      </Form>
    </Modal>
  )
}
