/** 搜尋客戶（姓名或電話）的下拉選單。 */

import { Select, Space, Tag, Typography } from 'antd'
import { useEffect, useState } from 'react'
import { useClientSearch } from '../api/queries'
import type { Client } from '../api/types'

interface Props {
  value?: number
  onChange?: (clientId: number, client: Client) => void
  /** 目前分院的客戶排在前面 */
  clinicId?: number
}

export default function ClientSelect({ value, onChange, clinicId }: Props) {
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')

  // 輸入停 300ms 才查詢
  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])

  const { data = [], isFetching } = useClientSearch(q)
  const clients = [...data].sort((a, b) => Number(b.clinic_visit === clinicId) - Number(a.clinic_visit === clinicId))

  return (
    <Select
      showSearch={{ filterOption: false, onSearch: setInput }}
      value={value}
      placeholder="輸入姓名或電話搜尋"
      loading={isFetching}
      notFoundContent={isFetching ? '搜尋中…' : '找不到客戶'}
      onChange={(id: number) => {
        const client = clients.find((c) => c.client_id === id)
        if (client) onChange?.(id, client)
      }}
      options={clients.map((c) => ({
        value: c.client_id,
        label: (
          <Space>
            <span>{c.client_name}</span>
            <Typography.Text type="secondary">{c.phone ?? '未留電話'}</Typography.Text>
            <Tag>{c.clinic_name}</Tag>
          </Space>
        ),
      }))}
    />
  )
}
