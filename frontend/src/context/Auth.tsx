/** 登入狀態：目前登入的員工、登入、登出。token 存在 localStorage（見 api/client.ts）。 */

import { useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, clearToken, getToken, onUnauthorized, setToken } from '../api/client'
import type { CurrentUser, LoginResponse } from '../api/types'

// 登入前的開發模式用來存「目前操作者」，現在改用登入，清掉舊的值
const LEGACY_OPERATOR_KEY = 'crm.operatorId'
// 與 AppSettings 的分院選擇共用：重新登入時清掉，回到登入者自己的分院
const CLINIC_KEY = 'crm.clinicId'

interface AuthState {
  /** checking：有 token，正在向後端確認還有效 */
  status: 'checking' | 'anonymous' | 'authenticated'
  user: CurrentUser | null
  /** 被登出的原因（例如登入已過期），顯示在登入頁 */
  notice: string | null
  login: (username: string, password: string) => Promise<void>
  loginWithGoogle: (credential: string) => Promise<void>
  logout: () => void
  /** 重新讀取目前登入的員工（改了自己的資料之後） */
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [status, setStatus] = useState<AuthState['status']>(() => (getToken() ? 'checking' : 'anonymous'))
  const [notice, setNotice] = useState<string | null>(null)

  const signOut = useCallback(
    (message: string | null) => {
      clearToken()
      // 清掉上一位使用者的快取，避免下一位登入時短暫看到別人的資料
      queryClient.clear()
      setUser(null)
      setStatus('anonymous')
      setNotice(message)
    },
    [queryClient],
  )

  // 重新整理時：有 token 就向後端確認（過期、已離職會回 401）
  useEffect(() => {
    localStorage.removeItem(LEGACY_OPERATOR_KEY)
    if (!getToken()) return
    let cancelled = false
    api<CurrentUser>('/auth/me')
      .then((me) => {
        if (cancelled) return
        setUser(me)
        setStatus('authenticated')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        // 401 已由 onUnauthorized 處理；連不上伺服器等其他錯誤也回到登入頁並顯示原因
        signOut(error instanceof Error ? error.message : '無法確認登入狀態')
      })
    return () => {
      cancelled = true
    }
  }, [signOut])

  // 任何 API 回 401（token 過期）：回到登入頁
  useEffect(() => onUnauthorized((message) => signOut(message)), [signOut])

  // 密碼登入與 Google 登入成功後相同：存 token、回到登入者自己的分院、清掉上一位的快取
  const signIn = useCallback(
    (result: LoginResponse) => {
      setToken(result.access_token)
      localStorage.removeItem(CLINIC_KEY)
      queryClient.clear()
      setUser(result.employee)
      setStatus('authenticated')
      setNotice(null)
    },
    [queryClient],
  )

  const login = useCallback(
    async (username: string, password: string) => {
      signIn(await api<LoginResponse>('/auth/login', { method: 'POST', body: { username, password } }))
    },
    [signIn],
  )

  /** credential：Google Identity Services 回傳的 ID token，由後端驗證並比對白名單 */
  const loginWithGoogle = useCallback(
    async (credential: string) => {
      signIn(await api<LoginResponse>('/auth/google', { method: 'POST', body: { credential } }))
    },
    [signIn],
  )

  const logout = useCallback(() => signOut(null), [signOut])

  // 管理員改了自己的資料（姓名、分院、職位）後重新讀取，頂端列與權限才會跟著變；
  // 401（例如登記自己今天離職）已由 onUnauthorized 處理
  const refreshUser = useCallback(async () => {
    try {
      setUser(await api<CurrentUser>('/auth/me'))
    } catch {
      // 其他錯誤：保留原本的資料，下次重新整理時再確認
    }
  }, [])

  return (
    <AuthContext.Provider value={{ status, user, notice, login, loginWithGoogle, logout, refreshUser }}>{children}</AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth 必須在 AuthProvider 內使用')
  return value
}

/** 已登入的員工；只能在登入後的畫面使用。 */
// eslint-disable-next-line react-refresh/only-export-components
export function useCurrentUser(): CurrentUser {
  const { user } = useAuth()
  if (!user) throw new Error('useCurrentUser 只能在登入後使用')
  return user
}
