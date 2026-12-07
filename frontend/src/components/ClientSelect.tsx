/** 搜尋客戶（姓名、電話或病歷號）的下拉選單。只列這間分院的客戶（客戶只能在所屬分院上課）。 */

import { Select, Space, Typography } from 'antd'
import { useEffect, useState } from 'react'
import { useClientSearch } from '../api/queries'
import type { Client } from '../api/types'

interface Props {
  value?: number
  onChange?: (clientId: number, client: Client) => void
  /** 時段所在的分院 */
  clinicId: number
}

export default function ClientSelect({ value, onChange, clinicId }: Props) {
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')

  // 輸入停 300ms 才查詢
  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])

  const { data: clients = [], isFetching } = useClientSearch(q, clinicId)

  return (
    <Select
      showSearch={{ filterOption: false, onSearch: setInput }}
      value={value}
      placeholder="輸入姓名、電話或病歷號搜尋"
      loading={isFetching}
      notFoundContent={isFetching ? '搜尋中…' : '這間分院找不到這位客戶'}
      onChange={(id: number) => {
        const client = clients.find((c) => c.client_id === id)
        if (client) onChange?.(id, client)
      }}
      options={clients.map((c) => ({
        value: c.client_id,
        label: (
          <Space>
            <span>{c.client_name}</span>
            {/* 病歷號用來分辨同名的客戶 */}
            <Typography.Text type="secondary">病歷號 {c.client_id}</Typography.Text>
            <Typography.Text type="secondary">{c.phone ?? '未留電話'}</Typography.Text>
          </Space>
        ),
      }))}
    />
  )
}
