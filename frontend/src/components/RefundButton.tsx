/** 退費按鈕：已退費不顯示；已用過堂數（約課或完課）時停用並說明原因（見 refundBlockedReason）。 */

import { Button, Tooltip } from 'antd'
import type { Purchase } from '../api/types'
import { refundBlockedReason } from '../lib/labels'

export default function RefundButton({ purchase, onClick }: { purchase: Purchase; onClick: () => void }) {
  if (purchase.refund_at) return null
  const reason = refundBlockedReason(purchase)
  return (
    <Tooltip title={reason}>
      <Button danger disabled={reason !== null} onClick={onClick}>
        退費
      </Button>
    </Tooltip>
  )
}
