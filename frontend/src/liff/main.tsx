import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App as AntApp, ConfigProvider, type ThemeConfig } from 'antd'
import zhTW from 'antd/locale/zh_TW'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../lib/dayjs'
import LiffApp from './LiffApp'
import './liff.css'

// 客戶（LINE LIFF）入口：不載入員工後台的 AuthProvider、路由、日曆，只放客戶用到的畫面。
// 之後接 LIFF SDK 時，在 render 之前 await liff.init()（見 identity.ts）

// 主題色與員工後台相同；手機上字與按鈕放大一點
const theme: ThemeConfig = {
  token: { colorPrimary: '#0066ff', borderRadius: 8, fontSize: 15, controlHeight: 40 },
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
          <LiffApp />
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
)
