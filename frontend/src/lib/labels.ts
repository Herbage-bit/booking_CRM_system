/** 畫面上的中文標籤 */

import type { Sex } from '../api/types'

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
