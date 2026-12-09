/**
 * 治療紀錄：先搜尋這間分院的客戶（姓名、電話、email 或病歷號），點一列進該客戶的治療紀錄頁。
 * 「新增治療紀錄」直接在 Modal 裡選客戶、選一堂已完成的課、寫紀錄。
 */

import { PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Input, Space, Table, Tag, Typography } from 'antd'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useClientList, useClinics } from '../api/queries'
import type { Client } from '../api/types'
import NewTherapyRecordModal from '../components/NewTherapyRecordModal'
import { useAppSettings } from '../context/AppSettings'
import dayjs from '../lib/dayjs'
import { SEX_LABEL } from '../lib/labels'

export default function TherapyRecordsPage() {
  const navigate = useNavigate()
  const { clinicId } = useAppSettings()
  const clinics = useClinics()
  const clinicName = clinics.data?.find((c) => c.clinic_id === clinicId)?.clinic_name ?? ''
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)

  // 輸入停 300ms 才查詢
  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])

  const clients = useClientList(q, clinicId)
  const rows = clients.data ?? []

  return (
    <Card
      title={
        <Space>
          治療紀錄
          <Tag>{clinicName}</Tag>
        </Space>
      }
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>
          新增治療紀錄
        </Button>
      }
    >
      <NewTherapyRecordModal open={adding} onClose={() => setAdding(false)} clinicId={clinicId} />
      <Input
        allowClear
        autoFocus
        prefix={<SearchOutlined />}
        placeholder="搜尋客戶姓名、電話、email 或病歷號"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        style={{ maxWidth: 400, marginBottom: 16 }}
      />
      {clients.isError && <Alert type="error" showIcon title={clients.error.message} style={{ marginBottom: 12 }} />}
      <Table<Client>
        rowKey="client_id"
        scroll={{ x: 'max-content' }}
        loading={clients.isFetching}
        dataSource={rows}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        onRow={(c) => ({ onClick: () => navigate(`/therapy-records/${c.client_id}`), style: { cursor: 'pointer' } })}
        locale={{ emptyText: q ? '找不到符合的客戶' : '這間分院還沒有客戶' }}
        columns={[
          { title: '病歷號', dataIndex: 'client_id', width: 100 },
          { title: '姓名', dataIndex: 'client_name', render: (v: string) => <strong>{v}</strong> },
          { title: '電話', dataIndex: 'phone', render: (v: string | null) => v ?? <Typography.Text type="secondary">—</Typography.Text> },
          { title: '性別', dataIndex: 'sex', width: 80, render: (v: Client['sex']) => SEX_LABEL[v] },
          { title: '年齡', dataIndex: 'birth_on', width: 80, render: (v: string) => dayjs().diff(v, 'year') },
          { title: '初診日', dataIndex: 'first_visit_on', width: 120, render: (v: string) => dayjs(v).format('YYYY/MM/DD') },
        ]}
      />
      {rows.length === 100 && (
        <Typography.Text type="secondary">只顯示前 100 位，請用搜尋縮小範圍。</Typography.Text>
      )}
    </Card>
  )
}
