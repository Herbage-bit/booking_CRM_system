import { BarChartOutlined, CalendarOutlined, TeamOutlined } from '@ant-design/icons'
import { Layout, Menu, Select, Space, Tag, Typography } from 'antd'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useClinics, useEmployees } from './api/queries'
import { useAppSettings } from './context/AppSettings'
import dayjs from './lib/dayjs'
import CalendarPage from './pages/CalendarPage'

const { Header, Sider, Content } = Layout

export default function App() {
  const navigate = useNavigate()
  const location = useLocation()
  const { clinicId, setClinicId, operatorId, setOperatorId } = useAppSettings()
  const clinics = useClinics()
  const employees = useEmployees()

  // 操作者：只列目前在職的員工（已登記離職日、但還沒到的也算在職，SP 以當天判斷）
  const today = dayjs().format('YYYY-MM-DD')
  const operators = (employees.data ?? []).filter((e) => !e.resigned_on || e.resigned_on > today)

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider width={200} theme="light" style={{ borderRight: '1px solid #f0f0f0' }}>
        <div className="brand">物理治療 CRM</div>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          onClick={({ key }) => navigate(key)}
          items={[
            { key: '/calendar', icon: <CalendarOutlined />, label: '日曆' },
            { key: '/clients', icon: <TeamOutlined />, label: '客戶（下一階段）', disabled: true },
            { key: '/reports', icon: <BarChartOutlined />, label: '報表（下一階段）', disabled: true },
          ]}
        />
      </Sider>
      <Layout>
        <Header className="app-header">
          <Space size="large">
            <Space>
              <Typography.Text type="secondary">分院</Typography.Text>
              <Select
                style={{ width: 120 }}
                value={clinicId}
                onChange={setClinicId}
                loading={clinics.isLoading}
                options={(clinics.data ?? []).map((c) => ({ value: c.clinic_id, label: c.clinic_name }))}
              />
            </Space>
            <Space>
              <Typography.Text type="secondary">目前操作者</Typography.Text>
              <Select
                style={{ width: 180 }}
                value={operatorId}
                onChange={setOperatorId}
                loading={employees.isLoading}
                options={operators.map((e) => ({
                  value: e.employee_id,
                  label: `${e.employee_name}（${e.clinic_name}・${e.position_name}）`,
                }))}
              />
              <Tag color="orange">開發模式</Tag>
            </Space>
          </Space>
        </Header>
        <Content className="app-content">
          <Routes>
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="*" element={<Navigate to="/calendar" replace />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  )
}
