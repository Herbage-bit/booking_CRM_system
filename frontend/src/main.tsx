import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App as AntApp, ConfigProvider, type ThemeConfig } from 'antd'
import zhTW from 'antd/locale/zh_TW'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import 'react-big-calendar/lib/css/react-big-calendar.css'
import App from './App.tsx'
import { AuthProvider } from './context/Auth.tsx'
import './index.css'
import './lib/dayjs'

// 主題色 #0066FF；上排用主題藍、側邊欄用深藍（選中的項目用主題藍）
const theme: ThemeConfig = {
  token: { colorPrimary: '#0066ff', borderRadius: 8 },
  components: {
    Layout: { headerBg: '#0066ff', siderBg: '#0b2f6b' },
    // 卡片圓角大一點、標題列高一點；陰影在 index.css（.app-content .ant-card）
    Card: { borderRadiusLG: 12, headerHeight: 60 },
    // 表頭淡灰底、不要欄位間的分隔線；滑過的列淡藍
    Table: { headerBg: '#f7f8fa', headerColor: 'rgba(0, 0, 0, 0.65)', headerSplitColor: 'transparent', rowHoverBg: '#f4f8ff' },
    Menu: {
      // 側邊欄選單字放大
      fontSize: 16,
      itemHeight: 48,
      iconSize: 18,
      collapsedIconSize: 20,
      darkItemBg: '#0b2f6b',
      // 子選單（客戶 → 客戶列表、療程管理）展開時的底色：比側邊欄略深
      darkSubMenuItemBg: '#082553',
      darkItemSelectedBg: '#0066ff',
      darkItemColor: 'rgba(255, 255, 255, 0.78)',
      darkItemHoverColor: '#fff',
      darkItemDisabledColor: 'rgba(255, 255, 255, 0.38)',
    },
  },
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider locale={zhTW} theme={theme}>
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </AuthProvider>
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
)
