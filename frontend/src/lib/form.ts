/** 表單共用的檢查與轉換 */

// 只擋明顯打錯的格式，與 SP 的檢查一致（要有 @ 與網域的點、不能有空白）
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 空白字串送 null：SP 也會把空白存成 NULL，這裡先處理，畫面上的值才一致 */
export const blankToNull = (value?: string | null) => (value?.trim() ? value.trim() : null)

/** 與後端 schemas.NewPassword 一致：至少 8 個字元；bcrypt 只看前 72 bytes（中文字一個 3 bytes） */
export const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_BYTES = 72

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `密碼至少 ${MIN_PASSWORD_LENGTH} 個字元`
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) return '密碼太長（最多 72 個英數字，中文字一個算 3 個）'
  return null
}
