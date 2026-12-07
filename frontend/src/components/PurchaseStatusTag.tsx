/** 購買紀錄的狀態標籤（使用中、已用完、已退費）；已退費滑鼠移上去看退費時間與原因。 */

import { Tag, Tooltip } from 'antd'
import type { Purchase } from '../api/types'
import dayjs from '../lib/dayjs'
import { PURCHASE_STATUS, purchaseStatus } from '../lib/labels'

export default function PurchaseStatusTag({ purchase: p }: { purchase: Purchase }) {
  const { label, color } = PURCHASE_STATUS[purchaseStatus(p)]
  const tag = <Tag color={color}>{label}</Tag>
  if (!p.refund_at) return tag
  return (
    <Tooltip title={`${dayjs(p.refund_at).format('YYYY/MM/DD HH:mm')}${p.refund_reason ? `：${p.refund_reason}` : ''}`}>
      {tag}
    </Tooltip>
  )
}
