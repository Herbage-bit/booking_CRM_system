import {
  BarChartOutlined,
  CalendarOutlined,
  MedicineBoxOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import { Button, Layout, Menu, Select, Space, Tag, Tooltip, Typography } from 'antd'
import { useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useClinics, useEmployees } from './api/queries'
import LargeUI from './components/LargeUI'
import { useAppSettings } from './context/AppSettings'
import dayjs from './lib/dayjs'
import CalendarPage from './pages/CalendarPage'
import ClientDetailPage from './pages/ClientDetailPage'
import ClientsPage from './pages/ClientsPage'
import ClientTherapyRecordsPage from './pages/ClientTherapyRecordsPage'
import PurchasesPage from './pages/PurchasesPage'
import ReportsPage from './pages/ReportsPage'
import TherapyRecordsPage from './pages/TherapyRecordsPage'

const { Header, Sider, Content } = Layout

// 側邊欄收合狀態存在 localStorage，重新整理後保留
const COLLAPSED_KEY = 'crm.siderCollapsed'

export default function App() {
  const navigate = useNavigate()
  const location = useLocation()
  const { clinicId, setClinicId, operatorId, setOperatorId } = useAppSettings()
  const clinics = useClinics()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')
  const toggleCollapsed = () => {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? '0' : '1')
    setCollapsed(!collapsed)
  }
  const employees = useEmployees()

  // 操作者：只列目前在職的員工（已登記離職日、但還沒到的也算在職，SP 以當天判斷）
  const today = dayjs().format('YYYY-MM-DD')
  const operators = (employees.data ?? []).filter((e) => !e.resigned_on || e.resigned_on > today)

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider width={240} collapsedWidth={72} collapsed={collapsed} trigger={null} collapsible>
        <div className={`brand${collapsed ? ' collapsed' : ''}`}>
          <MedicineBoxOutlined className="brand-icon" />
          {!collapsed && <span>物理治療個案管理系統</span>}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          // 客戶頁（/clients/:id）也算在「客戶列表」底下
          selectedKeys={[`/${location.pathname.split('/')[1]}`]}
          defaultOpenKeys={['clients-menu']}
          onClick={({ key }) => navigate(key)}
          items={[
            { key: '/calendar', icon: <CalendarOutlined />, label: '日曆' },
            {
              key: 'clients-menu',
              icon: <TeamOutlined />,
              label: '客戶',
              children: [
                { key: '/clients', label: '客戶列表' },
                { key: '/purchases', label: '療程管理' },
                { key: '/therapy-records', label: '治療紀錄' },
              ],
            },
            { key: '/reports', icon: <BarChartOutlined />, label: '報表' },
          ]}
        />
      </Sider>
      <Layout>
        <Header className="app-header">
          <Tooltip title={collapsed ? '展開選單' : '收合選單'} placement="right">
            <Button
              type="text"
              className="sider-toggle"
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={toggleCollapsed}
              aria-label={collapsed ? '展開選單' : '收合選單'}
            />
          </Tooltip>
          <Space size="large">
            <Space>
              <Typography.Text className="header-label">分院</Typography.Text>
              <Select
                style={{ width: 120 }}
                value={clinicId}
                onChange={setClinicId}
                loading={clinics.isLoading}
                options={(clinics.data ?? []).map((c) => ({ value: c.clinic_id, label: c.clinic_name }))}
              />
            </Space>
            <Space>
              <Typography.Text className="header-label">目前操作者</Typography.Text>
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
            <Route path="/clients" element={<LargeUI><ClientsPage /></LargeUI>} />
            <Route path="/clients/:clientId" element={<LargeUI><ClientDetailPage /></LargeUI>} />
            <Route path="/purchases" element={<LargeUI><PurchasesPage /></LargeUI>} />
            <Route path="/therapy-records" element={<LargeUI><TherapyRecordsPage /></LargeUI>} />
            <Route path="/therapy-records/:clientId" element={<LargeUI><ClientTherapyRecordsPage /></LargeUI>} />
            <Route path="/reports" element={<LargeUI><ReportsPage /></LargeUI>} />
            <Route path="*" element={<Navigate to="/calendar" replace />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  )
}
