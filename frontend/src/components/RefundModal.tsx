/** 退費確認（usp_refund），客戶頁與療程管理共用。purchase 為 null 時關閉。 */

import { useRefund } from '../api/queries'
import type { Purchase } from '../api/types'
import ReasonModal from './ReasonModal'

interface Props {
  purchase: Purchase | null
  onClose: () => void
}

export default function RefundModal({ purchase, onClose }: Props) {
  const refund = useRefund()
  return (
    <ReasonModal
      open={purchase !== null}
      title={purchase ? `退費：${purchase.client_name}・${purchase.list_name}` : '退費'}
      description="退費後不能恢復，這筆購買也不能再約課。還有「已預約」的時段要先取消；部分完課可以退，全部完課則不能退。已完課的堂數照樣算治療師業績。"
      okText="確認退費"
      danger
      placeholder="退費原因（選填）"
      maxLength={100}
      onSubmit={(reason) => refund.mutateAsync({ purchasedId: purchase!.purchased_id, reason })}
      onClose={onClose}
    />
  )
}
