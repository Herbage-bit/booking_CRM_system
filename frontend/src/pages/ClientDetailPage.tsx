/**
 * 客戶頁：基本資料、購買紀錄（購課、退費）、預約紀錄（含客戶自己取消的紀錄）。
 * 點預約紀錄開右側抽屜，和日曆共用同一個 BookingDrawer，可直接完課、取消等。
 */

import { ArrowLeftOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Descriptions, Space, Spin, Table, Tabs, Tag, Tooltip, Typography } from 'antd'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  POSITION_THERAPIST,
  useClient,
  useClientBookings,
  useClientPurchases,
  useEmployees,
  useRefund,
} from '../api/queries'
import type { Booking, Client, ClientCancel, Purchase } from '../api/types'
import BookingDrawer from '../components/BookingDrawer'
import ClientFormModal from '../components/ClientFormModal'
import PurchaseModal from '../components/PurchaseModal'
import ReasonModal from '../components/ReasonModal'
import { STATUS_COLOR, STATUS_LABEL } from '../lib/bookingRules'
import dayjs, { formatRange } from '../lib/dayjs'
import { SEX_LABEL } from '../lib/labels'

const DATETIME = 'YYYY/MM/DD HH:mm'
const muted = <Typography.Text type="secondary">—</Typography.Text>

export default function ClientDetailPage() {
  const navigate = useNavigate()
  const clientId = Number(useParams().clientId)
  const client = useClient(clientId)

  if (client.isLoading) return <Spin style={{ display: 'block', margin: 48 }} />
  if (!client.data) {
    return (
      <Card>
        <Alert type="error" showIcon title={client.error?.message ?? '找不到客戶'} />
        <Button style={{ marginTop: 16 }} icon={<ArrowLeftOutlined />} onClick={() => navigate('/clients')}>
          回客戶列表
        </Button>
      </Card>
    )
  }
  return <ClientDetail key={clientId} client={client.data} />
}

function ClientDetail({ client: c }: { client: Client }) {
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title={
          <Space>
            <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/clients')} aria-label="回客戶列表" />
            {c.client_name}
            <Tag>{c.clinic_name}</Tag>
            {c.is_line_bound && <Tag color="green">LINE 已綁定</Tag>}
          </Space>
        }
        extra={
          <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
            編輯
          </Button>
        }
      >
        <Descriptions column={{ xs: 1, md: 3 }} size="small">
          <Descriptions.Item label="電話">{c.phone ?? muted}</Descriptions.Item>
          <Descriptions.Item label="Email">{c.email ?? muted}</Descriptions.Item>
          <Descriptions.Item label="性別">{SEX_LABEL[c.sex]}</Descriptions.Item>
          <Descriptions.Item label="生日">
            {dayjs(c.birth_on).format('YYYY/MM/DD')}（{dayjs().diff(c.birth_on, 'year')} 歲）
          </Descriptions.Item>
          <Descriptions.Item label="初診日">{dayjs(c.first_visit_on).format('YYYY/MM/DD')}</Descriptions.Item>
          <Descriptions.Item label="客戶編號">{c.client_id}</Descriptions.Item>
        </Descriptions>
      </Card>

      <PurchaseSection client={c} />
      <BookingSection clientId={c.client_id} />

      {editing && (
        <ClientFormModal client={c} clinicId={c.clinic_visit} clinicName={c.clinic_name} onClose={() => setEditing(false)} />
      )}
    </Space>
  )
}

// ---------- 購買紀錄 ----------

function purchaseState(p: Purchase) {
  if (p.refund_at) return <Tag color="red">已退費</Tag>
  if (p.remaining_count <= 0) return <Tag>已用完</Tag>
  return <Tag color="blue">使用中</Tag>
}

function PurchaseSection({ client }: { client: Client }) {
  const purchases = useClientPurchases(client.client_id)
  const refund = useRefund()
  const [purchasing, setPurchasing] = useState(false)
  const [refunding, setRefunding] = useState<Purchase | null>(null)

  return (
    <Card
      title="購買紀錄"
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setPurchasing(true)}>
          購買療程
        </Button>
      }
    >
      {purchases.isError && <Alert type="error" showIcon title={purchases.error.message} style={{ marginBottom: 12 }} />}
      <Table<Purchase>
        rowKey="purchased_id"
        size="small"
        scroll={{ x: 'max-content' }}
        loading={purchases.isLoading}
        dataSource={purchases.data ?? []}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        locale={{ emptyText: '還沒有購買紀錄' }}
        columns={[
          { title: '療程', dataIndex: 'list_name' },
          { title: '購買時間', dataIndex: 'purchased_at', render: (v: string) => dayjs(v).format(DATETIME) },
          {
            title: '已用 / 總堂數',
            key: 'usage',
            align: 'right',
            render: (_, p) => `${p.used_count} / ${p.session_count}`,
          },
          {
            title: '剩餘',
            dataIndex: 'remaining_count',
            align: 'right',
            // 退費後不能再約課，剩餘堂數沒有意義
            render: (v: number, p) => (p.refund_at ? muted : v),
          },
          {
            title: '狀態',
            key: 'state',
            render: (_, p) =>
              p.refund_at ? (
                <Tooltip title={`${dayjs(p.refund_at).format(DATETIME)}${p.refund_reason ? `：${p.refund_reason}` : ''}`}>
                  {purchaseState(p)}
                </Tooltip>
              ) : (
                purchaseState(p)
              ),
          },
          {
            title: '',
            key: 'actions',
            align: 'right',
            render: (_, p) =>
              !p.refund_at && (
                <Button size="small" danger onClick={() => setRefunding(p)}>
                  退費
                </Button>
              ),
          },
        ]}
      />

      {purchasing && <PurchaseModal client={client} onClose={() => setPurchasing(false)} />}
      <ReasonModal
        open={refunding !== null}
        title={`退費：${refunding?.list_name ?? ''}`}
        description="退費後不能恢復，這筆購買也不能再約課。還有「已預約」的時段要先取消；已完課的堂數照樣算治療師業績。"
        okText="確認退費"
        danger
        placeholder="退費原因（選填）"
        maxLength={100}
        onSubmit={(reason) => refund.mutateAsync({ purchasedId: refunding!.purchased_id, reason })}
        onClose={() => setRefunding(null)}
      />
    </Card>
  )
}

// ---------- 預約紀錄 ----------

function BookingSection({ clientId }: { clientId: number }) {
  const data = useClientBookings(clientId)
  const employees = useEmployees()
  const therapists = (employees.data ?? []).filter((e) => e.position_id === POSITION_THERAPIST && !e.resigned_on)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const bookings = data.data?.bookings ?? []
  const cancels = data.data?.client_cancels ?? []

  return (
    <Card title="預約紀錄">
      {data.isError && <Alert type="error" showIcon title={data.error.message} style={{ marginBottom: 12 }} />}
      <Tabs
        items={[
          {
            key: 'bookings',
            label: `預約（${bookings.length}）`,
            children: (
              <Table<Booking>
                rowKey="booking_id"
                size="small"
                scroll={{ x: 'max-content' }}
                loading={data.isLoading}
                dataSource={bookings}
                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                locale={{ emptyText: '還沒有預約紀錄' }}
                onRow={(b) => ({ onClick: () => setSelectedId(b.booking_id), style: { cursor: 'pointer' } })}
                columns={[
                  { title: '時間', key: 'time', render: (_, b) => formatRange(b.started_at, b.ended_at) },
                  { title: '治療師', dataIndex: 'employee_name' },
                  { title: '分院', dataIndex: 'clinic_name' },
                  { title: '療程', dataIndex: 'list_name', render: (v: string | null) => v ?? muted },
                  {
                    title: '狀態',
                    dataIndex: 'status',
                    render: (v: Booking['status']) => (
                      // 客戶取消會把時段改回 pending 並清掉客戶，留在這裡的 canceled 只會是治療師取消
                      <Tag color={STATUS_COLOR[v]}>{v === 'canceled' ? '治療師取消' : STATUS_LABEL[v]}</Tag>
                    ),
                  },
                ]}
              />
            ),
          },
          {
            key: 'cancels',
            label: `客戶取消（${cancels.length}）`,
            children: (
              <Table<ClientCancel>
                rowKey="log_id"
                size="small"
                scroll={{ x: 'max-content' }}
                loading={data.isLoading}
                dataSource={cancels}
                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                locale={{ emptyText: '沒有客戶取消的紀錄' }}
                columns={[
                  { title: '原時段', key: 'time', render: (_, x) => formatRange(x.started_at, x.ended_at) },
                  { title: '治療師', dataIndex: 'employee_name' },
                  { title: '療程', dataIndex: 'list_name', render: (v: string | null) => v ?? muted },
                  { title: '取消時間', dataIndex: 'acted_at', render: (v: string) => dayjs(v).format(DATETIME) },
                  { title: '操作者', dataIndex: 'operator_name', render: (v: string | null) => v ?? muted },
                  { title: '原因', dataIndex: 'reason', render: (v: string | null) => v ?? muted },
                ]}
              />
            ),
          },
        ]}
      />
      <BookingDrawer bookingId={selectedId} therapists={therapists} onClose={() => setSelectedId(null)} />
    </Card>
  )
}
