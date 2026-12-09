/**
 * 取得 LINE 的 ID token，後端驗證後才知道是哪個 line_id。
 *
 * 目前還沒接 LIFF SDK（LINE 只能開 HTTPS 的公開網址，要等部署或架 tunnel）。之後在這裡：
 *   1. npm install @line/liff
 *   2. main.tsx 啟動時 await liff.init({ liffId: import.meta.env.VITE_LIFF_ID })
 *   3. 在 LINE 以外的瀏覽器開啟時，liff.isLoggedIn() 為 false 要先 liff.login()
 *   4. 這裡回傳 liff.getIDToken()（約 1 小時過期，過期要重新開啟頁面）
 * 前端不送 line_id 本身：line_id 只能由後端驗證 token 取得，前端送的值都可以被竄改。
 */
export async function getIdToken(): Promise<string | null> {
  return null
}
