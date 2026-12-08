/** 管理員重設員工的密碼（不需要舊密碼）。密碼由後端以 bcrypt 雜湊。 */

import { Alert, App, Form, Input, Modal } from 'antd'
import { errorMessage } from '../api/client'
import { useResetPassword } from '../api/queries'
import type { EmployeeDetail } from '../api/types'
import { passwordProblem } from '../lib/form'

interface Props {
  employee: EmployeeDetail
  onClose: () => void
}

interface FormValues {
  password: string
  password_confirm: string
}

export default function ResetPasswordModal({ employee, onClose }: Props) {
  const { message } = App.useApp()
  const [form] = Form.useForm<FormValues>()
  const reset = useResetPassword(employee.employee_id)

  const handleOk = async () => {
    const v = await form.validateFields()
    try {
      await reset.mutateAsync(v.password)
      message.success(`已重設 ${employee.employee_name} 的密碼`)
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  return (
    <Modal
      open
      title={`重設密碼：${employee.employee_name}（${employee.username}）`}
      okText="重設"
      confirmLoading={reset.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
      width={480}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="請把新密碼告訴員工本人。已經登入的裝置不會被登出，登入到期（最多 8 小時）前仍可使用。"
      />
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item
          name="password"
          label="新密碼"
          rules={[
            { required: true, message: '請輸入新密碼' },
            {
              validator(_, value?: string) {
                const problem = value ? passwordProblem(value) : null
                return problem ? Promise.reject(new Error(problem)) : Promise.resolve()
              },
            },
          ]}
        >
          <Input.Password autoComplete="new-password" autoFocus />
        </Form.Item>
        <Form.Item
          name="password_confirm"
          label="確認新密碼"
          dependencies={['password']}
          rules={[
            { required: true, message: '請再輸入一次新密碼' },
            ({ getFieldValue }) => ({
              validator: (_, value?: string) =>
                !value || value === getFieldValue('password') ? Promise.resolve() : Promise.reject(new Error('兩次輸入的密碼不同')),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
