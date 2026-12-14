/**
 * 報表上方的數字卡：左邊彩色圖示、右邊標題與數字。多張放在 .stat-grid 裡自動排列。
 */

import { Statistic } from 'antd'
import type { CSSProperties, ReactNode } from 'react'

interface Props {
  title: string
  value: ReactNode
  icon: ReactNode
  color: string
  suffix?: ReactNode
  loading?: boolean
}

export default function StatTile({ title, value, icon, color, suffix, loading }: Props) {
  return (
    <div className="stat-tile" style={{ '--sc': color } as CSSProperties}>
      <span className="stat-tile-icon">{icon}</span>
      <Statistic title={title} value={value as string} suffix={suffix} loading={loading} />
    </div>
  )
}
