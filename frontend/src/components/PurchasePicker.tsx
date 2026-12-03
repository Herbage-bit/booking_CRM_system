/** 選擇客戶可用的購買紀錄（未退費、還有剩餘堂數）。約課與換療程共用。 */

import { Empty, Radio, Space, Spin, Typography } from 'antd'
import { useClientPurchases } from '../api/queries'
import dayjs from '../lib/dayjs'

interface Props {
  clientId: number | null
  value?: number
  onChange?: (purchasedId: number) => void
  /** 換療程時排除目前這筆 */
  excludeId?: number | null
}

export default function PurchasePicker({ clientId, value, onChange, excludeId }: Props) {
  const { data, isLoading } = useClientPurchases(clientId, true)

  if (clientId === null) return <Typography.Text type="secondary">請先選擇客戶</Typography.Text>
  if (isLoading) return <Spin size="small" />

  const purchases = (data ?? []).filter((p) => p.purchased_id !== excludeId)
  if (purchases.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="沒有可用的療程（請先購課）" />
  }

  return (
    <Radio.Group value={value} onChange={(e) => onChange?.(e.target.value)}>
      <Space orientation="vertical">
        {purchases.map((p) => (
          <Radio key={p.purchased_id} value={p.purchased_id}>
            <Space>
              <strong>{p.list_name}</strong>
              <span>
                剩 {p.remaining_count} / {p.session_count} 堂
              </span>
              <Typography.Text type="secondary">{dayjs(p.purchased_at).format('YYYY/MM/DD')} 購買</Typography.Text>
            </Space>
          </Radio>
        ))}
      </Space>
    </Radio.Group>
  )
}
