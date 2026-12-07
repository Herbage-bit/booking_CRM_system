/**
 * Google 登入按鈕（Google Identity Services）。按鈕由 Google 的程式畫出來，登入後回傳 ID token（credential），
 * 交給後端驗證與比對白名單（POST /auth/google）。只有後端設定了 GOOGLE_CLIENT_ID 才會顯示（見 LoginPage）。
 * Google Cloud Console 的 OAuth client 要把前端網址加進「已授權的 JavaScript 來源」。
 */

import { useEffect, useRef } from 'react'

interface GoogleCredentialResponse {
  credential: string
}

interface GoogleIdentity {
  accounts: {
    id: {
      initialize(options: { client_id: string; callback: (response: GoogleCredentialResponse) => void }): void
      renderButton(parent: HTMLElement, options: Record<string, string | number>): void
    }
  }
}

declare global {
  interface Window {
    google?: GoogleIdentity
  }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client'
let scriptPromise: Promise<void> | null = null

/** 只載入一次；載入失敗時下次重試 */
function loadScript(): Promise<void> {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      scriptPromise = null
      reject(new Error('無法載入 Google 登入，請稍後再試或改用帳號密碼登入'))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

interface Props {
  clientId: string
  /** 卡片內容的寬度（Google 按鈕最寬 400px） */
  width: number
  onCredential: (credential: string) => void
  onError: (message: string) => void
}

export default function GoogleLoginButton({ clientId, width, onCredential, onError }: Props) {
  const container = useRef<HTMLDivElement>(null)
  // Google 的 callback 只在 initialize 時設定一次，用 ref 拿到最新的處理函式
  const handlers = useRef({ onCredential, onError })
  useEffect(() => {
    handlers.current = { onCredential, onError }
  })

  useEffect(() => {
    let cancelled = false
    loadScript()
      .then(() => {
        const google = window.google
        if (cancelled || !container.current || !google) return
        google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => handlers.current.onCredential(response.credential),
        })
        google.accounts.id.renderButton(container.current, {
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          locale: 'zh-TW',
          width,
        })
      })
      .catch((error: Error) => {
        if (!cancelled) handlers.current.onError(error.message)
      })
    return () => {
      cancelled = true
    }
  }, [clientId, width])

  // 高度先留好，按鈕畫出來時版面不跳動
  return <div ref={container} style={{ display: 'flex', justifyContent: 'center', minHeight: 44 }} />
}
