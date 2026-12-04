/** 全站共用的選擇：目前分院、目前操作者（開發模式）。存在 localStorage，重新整理後保留。 */

import { createContext, useContext, useState, type ReactNode } from 'react'
import { getStoredOperatorId, storeOperatorId } from '../api/client'

const CLINIC_KEY = 'crm.clinicId'

interface AppSettings {
  clinicId: number
  setClinicId: (id: number) => void
  operatorId: number
  setOperatorId: (id: number) => void
}

const AppSettingsContext = createContext<AppSettings | null>(null)

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const [clinicId, setClinicIdState] = useState(() => Number(localStorage.getItem(CLINIC_KEY) ?? 1))
  const [operatorId, setOperatorIdState] = useState(() => {
    const stored = getStoredOperatorId()
    if (stored !== null) return stored
    storeOperatorId(1) // 預設管理員
    return 1
  })

  const value: AppSettings = {
    clinicId,
    setClinicId: (id) => {
      localStorage.setItem(CLINIC_KEY, String(id))
      setClinicIdState(id)
    },
    operatorId,
    setOperatorId: (id) => {
      storeOperatorId(id)
      setOperatorIdState(id)
    },
  }
  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAppSettings(): AppSettings {
  const value = useContext(AppSettingsContext)
  if (!value) throw new Error('useAppSettings 必須在 AppSettingsProvider 內使用')
  return value
}
