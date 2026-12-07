/** 全站共用的選擇：目前分院。存在 localStorage，重新整理後保留。
 *  管理員可以切換分院；其他員工固定是自己的分院。登入時（AuthProvider）會清掉，回到登入者自己的分院。
 *  後端也依操作者的分院隔離資料（app/deps.py 的 Operator），非管理員傳別的分院會被擋（403）。 */

import { createContext, useContext, useState, type ReactNode } from 'react'
import { POSITION_ADMIN } from '../api/queries'
import { useCurrentUser } from './Auth'

const CLINIC_KEY = 'crm.clinicId'

interface AppSettings {
  clinicId: number
  setClinicId: (id: number) => void
  /** 管理員才能切換分院 */
  canSwitchClinic: boolean
}

const AppSettingsContext = createContext<AppSettings | null>(null)

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const user = useCurrentUser()
  const canSwitchClinic = user.position_id === POSITION_ADMIN
  const [storedClinicId, setStoredClinicId] = useState(() => {
    const stored = localStorage.getItem(CLINIC_KEY)
    return stored ? Number(stored) : user.clinic_id
  })

  const value: AppSettings = {
    clinicId: canSwitchClinic ? storedClinicId : user.clinic_id,
    setClinicId: (id) => {
      if (!canSwitchClinic) return
      localStorage.setItem(CLINIC_KEY, String(id))
      setStoredClinicId(id)
    },
    canSwitchClinic,
  }
  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAppSettings(): AppSettings {
  const value = useContext(AppSettingsContext)
  if (!value) throw new Error('useAppSettings 必須在 AppSettingsProvider 內使用')
  return value
}
