import {
  AccountBookOutlined,
  BarChartOutlined,
  CalendarOutlined,
  IdcardOutlined,
  LogoutOutlined,
  MedicineBoxOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { Button, Layout, Menu, Select, Space, Spin, Tooltip, Typography } from 'antd'
import { useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { POSITION_ADMIN, useClinics } from './api/queries'
import LargeUI from './components/LargeUI'
import { useAuth, useCurrentUser } from './context/Auth'
import { AppSettingsProvider, useAppSettings } from './context/AppSettings'
import CalendarPage from './pages/CalendarPage'
import ClientDetailPage from './pages/ClientDetailPage'
import ClientsPage from './pages/ClientsPage'
import ClientTherapyRecordsPage from './pages/ClientTherapyRecordsPage'
import EmployeesPage from './pages/EmployeesPage'
import LoginPage from './pages/LoginPage'
import PurchasesPage from './pages/PurchasesPage'
import ReportsPage from './pages/ReportsPage'
import SettlementsPage from './pages/SettlementsPage'
import TherapyRecordsPage from './pages/TherapyRecordsPage'

const { Header, Sider, Content } = Layout

// 側邊欄收合狀態存在 localStorage，重新整理後保留
const COLLAPSED_KEY = 'crm.siderCollapsed'

/** 沒登入就顯示登入頁（網址不變，登入後直接回到原本的頁面）。 */
export default function App() {
  const { status, user } = useAuth()
  if (status === 'checking') {
    return (
      <div className="login-page">
        <Spin size="large" />
      </div>
    )
  }
  if (!user) return <LoginPage />
  // 換人登入時重新建立分院選擇（回到登入者自己的分院）
  return (
    <AppSettingsProvider key={user.employee_id}>
      <AppShell />
    </AppSettingsProvider>
  )
}

function AppShell() {
  const navigate = useNavigate()
  const location = useLocation()
  const user = useCurrentUser()
  const { logout } = useAuth()
  const { clinicId, setClinicId, canSwitchClinic } = useAppSettings()
  const clinics = useClinics()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')
  const toggleCollapsed = () => {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? '0' : '1')
    setCollapsed(!collapsed)
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider width={240} collapsedWidth={72} collapsed={collapsed} trigger={null} collapsible>
        <div className={`brand${collapsed ? ' collapsed' : ''}`}>
          <MedicineBoxOutlined className="brand-icon" />
          {/* 系統全名放不進 240px 的側邊欄，分兩行 */}
          {!collapsed && (
            <span className="brand-name">
              <small>自費物理治療</small>
              預約與客戶管理系統
            </span>
          )}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          // 客戶頁（/clients/:id）也算在「客戶列表」底下
          selectedKeys={[`/${location.pathname.split('/')[1]}`]}
          defaultOpenKeys={['clients-menu']}
          onClick={({ key }) => navigate(key)}
          items={[
            { key: '/calendar', icon: <CalendarOutlined />, label: '預約排程' },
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
            { key: '/settlements', icon: <AccountBookOutlined />, label: '每日結帳' },
            { key: '/reports', icon: <BarChartOutlined />, label: '報表' },
            // 員工管理只有管理員看得到（後端也只允許管理員）
            ...(user.position_id === POSITION_ADMIN
              ? [{ key: '/employees', icon: <IdcardOutlined />, label: '員工管理' }]
              : []),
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
              <Tooltip title={canSwitchClinic ? undefined : '只有管理員可以切換分院'}>
                <Select
                  style={{ width: 120 }}
                  value={clinicId}
                  onChange={setClinicId}
                  disabled={!canSwitchClinic}
                  loading={clinics.isLoading}
                  // 非管理員固定自己的分院：清單還沒載入時先用登入資料的分院名稱
                  options={
                    clinics.data
                      ? clinics.data.map((c) => ({ value: c.clinic_id, label: c.clinic_name }))
                      : [{ value: user.clinic_id, label: user.clinic_name }]
                  }
                />
              </Tooltip>
            </Space>
            <Space>
              <UserOutlined className="header-label" />
              <Typography.Text className="header-label">
                {user.employee_name}（{user.clinic_name}・{user.position_name}）
              </Typography.Text>
              <Button className="header-button" type="text" icon={<LogoutOutlined />} onClick={logout}>
                登出
              </Button>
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
            <Route path="/settlements" element={<LargeUI><SettlementsPage /></LargeUI>} />
            <Route path="/reports" element={<LargeUI><ReportsPage /></LargeUI>} />
            <Route path="/employees" element={<LargeUI><EmployeesPage /></LargeUI>} />
            <Route path="*" element={<Navigate to="/calendar" replace />} />
          </Routes>
        </Content>
      </Layout>
    </Layout>
  )
}
