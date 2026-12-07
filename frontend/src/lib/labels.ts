/** 畫面上的中文標籤 */

import type { Purchase, PurchaseStatus, Sex } from '../api/types'

export const SEX_LABEL: Record<Sex, string> = {
  male: '男',
  female: '女',
  unknown: '未提供',
}

export const SEX_OPTIONS = (Object.keys(SEX_LABEL) as Sex[]).map((value) => ({ value, label: SEX_LABEL[value] }))

/** 金額：整數加千分位，例如 12,500 */
export function formatMoney(value: number): string {
  return Math.round(value).toLocaleString('zh-TW')
}

export const PURCHASE_STATUS: Record<PurchaseStatus, { label: string; color: string }> = {
  active: { label: '使用中', color: 'blue' },
  used_up: { label: '已用完', color: 'default' },
  refunded: { label: '已退費', color: 'red' },
}

export function purchaseStatus(p: Purchase): PurchaseStatus {
  if (p.refund_at) return 'refunded'
  return p.remaining_count > 0 ? 'active' : 'used_up'
}

/**
 * 不能退費的原因；null 表示可以按退費（最終仍以 usp_refund 為準，例如還有已預約的會被 50804 擋下）。
 * 剩餘 0 堂代表已用堂數（booked + completed）= 總堂數：不是全數完課（50805），就是還有已預約（50804），都不能退。
 */
export function refundBlockedReason(p: Purchase): string | null {
  if (p.refund_at) return '已經退費'
  if (p.remaining_count <= 0) return '堂數已用完：全部完課的不能退費；還有已預約的，要先取消才能退'
  return null
}
