/**
 * 放大的版面：客戶、報表頁用。字級 14 → 16，按鈕、輸入框、表格等元件預設為 large；
 * 標籤（Tag）的字級另外由 fontSizeSM 決定，單獨調到 15。
 * 對話框、抽屜也在這個範圍內開啟（React context），所以一起放大；日曆頁不受影響。
 */

import { ConfigProvider } from 'antd'
import type { ReactNode } from 'react'

export default function LargeUI({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider componentSize="large" theme={{ token: { fontSize: 16 }, components: { Tag: { fontSizeSM: 15, lineHeightSM: 1.6 } } }}>
      {children}
    </ConfigProvider>
  )
}
