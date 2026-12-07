/** 登入頁：帳號、密碼。登入成功後停留在原本的網址（例如重新整理前所在的頁面）。 */

import { LockOutlined, MedicineBoxOutlined, UserOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Form, Input, Typography } from 'antd'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { useAuth } from '../context/Auth'

interface LoginForm {
  username: string
  password: string
}

export default function LoginPage() {
  const { login, notice } = useAuth()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onFinish = async ({ username, password }: LoginForm) => {
    setSubmitting(true)
    setError(null)
    try {
      await login(username, password)
    } catch (e) {
      setError(errorMessage(e))
      setSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <Card className="login-card">
        <div className="login-brand">
          <MedicineBoxOutlined className="login-brand-icon" />
          <Typography.Title level={3} style={{ margin: 0 }}>
            物理治療個案管理系統
          </Typography.Title>
          <Typography.Text type="secondary">員工登入</Typography.Text>
        </div>

        {/* 被登出的原因（登入過期等）；送出後改顯示這次登入的錯誤 */}
        {(error ?? notice) && (
          <Alert type={error ? 'error' : 'warning'} title={error ?? notice} showIcon style={{ marginBottom: 16 }} />
        )}

        <Form<LoginForm> layout="vertical" size="large" requiredMark={false} onFinish={onFinish} disabled={submitting}>
          <Form.Item label="帳號" name="username" rules={[{ required: true, whitespace: true, message: '請輸入帳號' }]}>
            <Input prefix={<UserOutlined />} autoComplete="username" autoFocus maxLength={50} />
          </Form.Item>
          <Form.Item label="密碼" name="password" rules={[{ required: true, message: '請輸入密碼' }]}>
            <Input.Password prefix={<LockOutlined />} autoComplete="current-password" maxLength={200} />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={submitting}>
            登入
          </Button>
        </Form>
      </Card>
    </div>
  )
}
