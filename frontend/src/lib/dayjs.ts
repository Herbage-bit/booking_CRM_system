import dayjs from 'dayjs'
import 'dayjs/locale/zh-tw'
import updateLocale from 'dayjs/plugin/updateLocale'

dayjs.extend(updateLocale)
dayjs.locale('zh-tw')
// 週一開始（dayjs 的 zh-tw 預設週日）；日曆的週檢視與「這週」都依此計算
dayjs.updateLocale('zh-tw', { weekStart: 1 })

/** 後端接受的本地時間格式（不帶時區） */
export const API_DATETIME = 'YYYY-MM-DDTHH:mm:ss'

export function toApi(d: dayjs.Dayjs | Date): string {
  return dayjs(d).format(API_DATETIME)
}

export function formatRange(start: string | Date, end: string | Date): string {
  const s = dayjs(start)
  const e = dayjs(end)
  return `${s.format('YYYY/MM/DD (dd) HH:mm')}–${e.format('HH:mm')}`
}

export default dayjs
