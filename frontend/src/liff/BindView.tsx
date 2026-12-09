import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Card, Form, Input, Typography } from 'antd'
import { errorMessage } from '../api/client'
import { bind, normalizePhone, type BindInput } from './api'

/** 第一次使用：輸入電話與姓名，綁定本人在各分院的客戶資料（usp_bind_client_line） */
export default function BindView() {
  const { message } = App.useApp()
  const queryClient = useQueryClient()
  const [form] = Form.useForm<BindInput>()

  const mutation = useMutation({
    mutationFn: (values: BindInput) =>
      bind({ phone: normalizePhone(values.phone), client_name: values.client_name.trim() }),
    onSuccess: () => {
      message.success('綁定完成')
      queryClient.invalidateQueries({ queryKey: ['liff'] })
    },
  })

  return (
    <Card title="綁定 LINE 帳號">
      <Typography.Paragraph type="secondary">
        第一次使用，請輸入您在診所留的電話與姓名。綁定後就能在這裡查詢預約。
      </Typography.Paragraph>
      <Form form={form} layout="vertical" requiredMark={false} onFinish={(values) => mutation.mutate(values)}>
        <Form.Item
          name="phone"
          label="電話"
          rules={[
            { required: true, whitespace: true, message: '請輸入電話' },
            {
              validator: (_, value: string | undefined) =>
                !value || normalizePhone(value).length >= 8
                  ? Promise.resolve()
                  : Promise.reject(new Error('電話號碼格式不正確')),
            },
          ]}
        >
          <Input inputMode="tel" autoComplete="tel" placeholder="例如 0912345678" maxLength={20} />
        </Form.Item>
        <Form.Item name="client_name" label="姓名" rules={[{ required: true, whitespace: true, message: '請輸入姓名' }]}>
          <Input autoComplete="name" placeholder="與診所建檔的姓名相同" maxLength={20} />
        </Form.Item>
        {mutation.isError && (
          <Alert type="error" showIcon title={errorMessage(mutation.error)} style={{ marginBottom: 16 }} />
        )}
        <Button type="primary" htmlType="submit" block loading={mutation.isPending}>
          綁定
        </Button>
      </Form>
    </Card>
  )
}
