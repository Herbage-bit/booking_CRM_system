/**
 * 按鈕何時可以按。只是讓畫面先擋下明顯不行的操作並說明原因，
 * 最終仍以 SP 的檢查為準（例如重疊、堂數、離職由 SP 判斷）。規則見 db/schema.md。
 */

import type { Booking, BookingStatus } from '../api/types'
import dayjs from './dayjs'

export const STATUS_LABEL: Record<BookingStatus, string> = {
  pending: '可預約',
  booked: '已預約',
  completed: '完課',
  no_show: '未到課',
  canceled: '已取消',
}

export const STATUS_COLOR: Record<BookingStatus, string> = {
  pending: 'default',
  booked: 'processing',
  completed: 'success',
  no_show: 'warning',
  canceled: 'error',
}

/** 回傳 null 表示可以；否則回傳不能的原因 */
export type Rule = (b: Booking) => string | null

const started = (b: Booking) => !dayjs().isBefore(dayjs(b.started_at))

export const canBook: Rule = (b) => {
  if (b.status !== 'pending') return '只有可預約的時段可以約課'
  if (started(b)) return '時段已開始，不能約課'
  return null
}

export const canReschedule: Rule = (b) => {
  if (b.status !== 'pending' && b.status !== 'booked') return '只有可預約或已預約的時段可以改期'
  if (started(b)) return '時段已開始，不能改期'
  return null
}

export const canCancel: Rule = (b) => {
  if (b.status !== 'pending' && b.status !== 'booked') return '這個時段已經結束'
  if (started(b)) return '時段開始後不能取消，只能記完課或未到課'
  return null
}

export const canComplete: Rule = (b) => (b.status === 'booked' ? null : '只有已預約的時段可以記完課')

export const canNoShow: Rule = (b) => {
  if (b.status !== 'booked') return '只有已預約的時段可以記未到課'
  if (!started(b)) return '時段還沒開始，不能記未到課'
  return null
}

export const canChangePurchase: Rule = (b) => (b.status === 'booked' ? null : '只有已預約的時段可以換療程')
