/**
 * 客戶列表：只列目前分院的客戶（客戶資料依分院隔離），搜尋姓名、電話、email 或病歷號。
 * 病歷號就是 client_id（建檔時由資料庫編號，之後不變）。
 * 點一列進客戶頁；右上角新增客戶。
 */

import { CheckCircleFilled, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Input, Space, Table, Tag, Typography } from 'antd'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useClientList, useClinics } from '../api/queries'
import type { Client } from '../api/types'
import ClientFormModal from '../components/ClientFormModal'
import PersonAvatar from '../components/PersonAvatar'
import { useAppSettings } from '../context/AppSettings'
import { personColor } from '../lib/therapistColors'
import dayjs from '../lib/dayjs'
import { SEX_LABEL } from '../lib/labels'

export default function ClientsPage() {
  const navigate = useNavigate()
  const { clinicId } = useAppSettings()
  const clinics = useClinics()
  const clinicName = clinics.data?.find((c) => c.clinic_id === clinicId)?.clinic_name ?? ''
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)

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
          客戶列表
          <Tag>{clinicName}</Tag>
          {clients.data && (
            <span className="card-subtitle">{rows.length === 100 ? '前 100 位' : `共 ${rows.length} 位`}</span>
          )}
        </Space>
      }
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
          新增客戶
        </Button>
      }
    >
      <Input
        allowClear
        prefix={<SearchOutlined />}
        placeholder="搜尋姓名、電話、email 或病歷號"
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
        onRow={(c) => ({ onClick: () => navigate(`/clients/${c.client_id}`), style: { cursor: 'pointer' } })}
        locale={{ emptyText: q ? '找不到符合的客戶' : '這間分院還沒有客戶' }}
        columns={[
          { title: '病歷號', dataIndex: 'client_id', width: 100 },
          {
            title: '姓名',
            dataIndex: 'client_name',
            render: (v: string, c) => <PersonAvatar name={v} color={personColor(c.client_id)} />,
          },
          { title: '電話', dataIndex: 'phone', render: (v: string | null) => v ?? <Typography.Text type="secondary">—</Typography.Text> },
          { title: 'Email', dataIndex: 'email', render: (v: string | null) => v ?? <Typography.Text type="secondary">—</Typography.Text> },
          { title: '性別', dataIndex: 'sex', width: 80, render: (v: Client['sex']) => SEX_LABEL[v] },
          { title: '年齡', dataIndex: 'birth_on', width: 80, render: (v: string) => dayjs().diff(v, 'year') },
          { title: '初診日', dataIndex: 'first_visit_on', width: 120, render: (v: string) => dayjs(v).format('YYYY/MM/DD') },
          {
            title: 'LINE',
            dataIndex: 'is_line_bound',
            width: 90,
            render: (v: boolean) =>
              v ? (
                <Tag color="green" icon={<CheckCircleFilled />}>
                  已綁定
                </Tag>
              ) : (
                <Typography.Text type="secondary">未綁定</Typography.Text>
              ),
          },
        ]}
      />
      {rows.length === 100 && (
        <Typography.Text type="secondary">只顯示前 100 位，請用搜尋縮小範圍。</Typography.Text>
      )}

      {creating && (
        <ClientFormModal
          clinicId={clinicId}
          clinicName={clinicName}
          onClose={() => setCreating(false)}
          onSaved={(c) => navigate(`/clients/${c.client_id}`)}
        />
      )}
    </Card>
  )
}
