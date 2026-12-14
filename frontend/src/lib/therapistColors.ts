/**
 * 每位治療師一個固定顏色，依 employee_id 取色盤，所以換天、換分院都不會變色。
 * 色盤 12 色，彼此差異明顯，也避開主題色 #0066FF；超過 12 位才會重複。
 */

const PALETTE = [
  '#e8590c', // 橘
  '#2f9e44', // 綠
  '#7048e8', // 紫
  '#d6336c', // 桃紅
  '#1098ad', // 青
  '#f08c00', // 琥珀
  '#4c6ef5', // 靛藍
  '#66a80f', // 黃綠
  '#c92a2a', // 紅
  '#0ca678', // 藍綠
  '#9c36b5', // 葡萄紫
  '#8d6e63', // 棕
]

export function therapistColor(employeeId: number): string {
  return PALETTE[employeeId % PALETTE.length]
}

/** 頭像用：客戶、管理員等非治療師也依編號取同一組色盤，只是區分色，不代表治療師 */
export const personColor = therapistColor
