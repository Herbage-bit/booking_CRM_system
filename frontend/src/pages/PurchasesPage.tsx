/**
 * 療程管理：查詢這間分院的購買紀錄與退費紀錄，辦理購課、退費。
 * 購買紀錄依購買時間篩選；退費紀錄只列已退費的，依退費時間篩選。最多列 500 筆，新到舊。
 */

import { PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Card, DatePicker, Input, Segmented, Select, Space, Table, Tag, Typography } from 'antd'
import type { Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useClinics, usePurchaseList, useTherapies } from '../api/queries'
import type { Purchase, PurchaseStatus } from '../api/types'
import PurchaseModal from '../components/PurchaseModal'
import PurchaseStatusTag from '../components/PurchaseStatusTag'
import RefundButton from '../components/RefundButton'
import RefundModal from '../components/RefundModal'
import { useAppSettings } from '../context/AppSettings'
import dayjs, { toApi } from '../lib/dayjs'
import { PURCHASE_STATUS, formatMoney } from '../lib/labels'

type View = 'purchases' | 'refunds'

const DATETIME = 'YYYY/MM/DD HH:mm'
const LIMIT = 500
const muted = <Typography.Text type="secondary">—</Typography.Text>

export default function PurchasesPage() {
  const { clinicId } = useAppSettings()
  const clinics = useClinics()
  const clinicName = clinics.data?.find((c) => c.clinic_id === clinicId)?.clinic_name ?? ''
  const therapies = useTherapies()

  const [view, setView] = useState<View>('purchases')
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [listId, setListId] = useState<number>()
  const [status, setStatus] = useState<PurchaseStatus>()
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null)
  const [purchasing, setPurchasing] = useState(false)
  const [refunding, setRefunding] = useState<Purchase | null>(null)

  // 輸入停 300ms 才查詢
  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])

  const isRefunds = view === 'refunds'
  const list = usePurchaseList({
    clinic_id: clinicId,
    q: q || undefined,
    list_id: listId,
    status: isRefunds ? undefined : status,
    date_field: isRefunds ? 'refund_at' : 'purchased_at',
    from: range ? toApi(range[0].startOf('day')) : undefined,
    // 結束日當天也要算，所以送隔天 00:00（不含）
    to: range ? toApi(range[1].add(1, 'day').startOf('day')) : undefined,
  })
  const rows = list.data ?? []

  const client = { title: '客戶', key: 'client', render: (_: unknown, p: Purchase) => <Link to={`/clients/${p.client_id}`}>{p.client_name}</Link> }
  const recordNo = { title: '病歷號', dataIndex: 'client_id' }
  const phone = { title: '電話', dataIndex: 'phone', render: (v: string | null) => v ?? muted }
  const therapy = { title: '療程', dataIndex: 'list_name' }
  const price = { title: '金額', dataIndex: 'price', align: 'right' as const, render: (v: number) => `$${formatMoney(v)}` }
  const usage = {
    title: '已用 / 總堂數',
    key: 'usage',
    align: 'right' as const,
    render: (_: unknown, p: Purchase) => `${p.used_count} / ${p.session_count}`,
  }

  return (
    <Card
      title={
        <Space>
          療程管理
          <Tag>{clinicName}</Tag>
        </Space>
      }
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setPurchasing(true)}>
          購買療程
        </Button>
      }
    >
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        <Segmented<View>
          value={view}
          onChange={setView}
          options={[
            { value: 'purchases', label: '購買紀錄' },
            { value: 'refunds', label: '退費紀錄' },
          ]}
        />
        <Space wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="客戶姓名、電話或病歷號"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            style={{ width: 260 }}
          />
          <Select
            allowClear
            placeholder="全部療程"
            style={{ width: 220 }}
            value={listId}
            onChange={setListId}
            options={(therapies.data ?? []).map((t) => ({
              value: t.list_id,
              label: t.retired_on ? `${t.list_name}（停售）` : t.list_name,
            }))}
          />
          {!isRefunds && (
            <Select
              allowClear
              placeholder="全部狀態"
              style={{ width: 140 }}
              value={status}
              onChange={setStatus}
              options={(Object.keys(PURCHASE_STATUS) as PurchaseStatus[]).map((value) => ({
                value,
                label: PURCHASE_STATUS[value].label,
              }))}
            />
          )}
          <DatePicker.RangePicker
            value={range}
            onChange={(v) => setRange(v?.[0] && v[1] ? [v[0], v[1]] : null)}
            placeholder={isRefunds ? ['退費日起', '退費日迄'] : ['購買日起', '購買日迄']}
            presets={[
              { label: '本月', value: [dayjs().startOf('month'), dayjs()] },
              { label: '上月', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
              { label: '近 3 個月', value: [dayjs().subtract(3, 'month'), dayjs()] },
            ]}
          />
        </Space>

        {list.isError && <Alert type="error" showIcon title={list.error.message} />}

        {isRefunds ? (
          <Table<Purchase>
            rowKey="purchased_id"
            scroll={{ x: 'max-content' }}
            loading={list.isFetching}
            dataSource={rows}
            pagination={{ pageSize: 20, hideOnSinglePage: true }}
            locale={{ emptyText: '沒有符合的退費紀錄' }}
            columns={[
              { title: '退費時間', dataIndex: 'refund_at', render: (v: string) => dayjs(v).format(DATETIME) },
              recordNo,
              client,
              phone,
              therapy,
              price,
              // 退費前要先取消 booked、退費後也不能再約，已用堂數就是完課堂數。
              // 現在有完課就不能退（50805），所以新的退費都是 0；規則改之前的退費可能有完課
              { ...usage, title: '已完課 / 總堂數' },
              { title: '原因', dataIndex: 'refund_reason', render: (v: string | null) => v ?? muted },
              { title: '經手人', dataIndex: 'refund_operator_name' },
              { title: '購買時間', dataIndex: 'purchased_at', render: (v: string) => dayjs(v).format(DATETIME) },
            ]}
          />
        ) : (
          <Table<Purchase>
            rowKey="purchased_id"
            scroll={{ x: 'max-content' }}
            loading={list.isFetching}
            dataSource={rows}
            pagination={{ pageSize: 20, hideOnSinglePage: true }}
            locale={{ emptyText: '沒有符合的購買紀錄' }}
            columns={[
              { title: '購買時間', dataIndex: 'purchased_at', render: (v: string) => dayjs(v).format(DATETIME) },
              recordNo,
              client,
              phone,
              therapy,
              price,
              usage,
              {
                title: '剩餘',
                dataIndex: 'remaining_count',
                align: 'right',
                render: (v: number, p) => (p.refund_at ? muted : v),
              },
              { title: '狀態', key: 'status', render: (_, p) => <PurchaseStatusTag purchase={p} /> },
              { title: '經手人', dataIndex: 'purchased_operator_name' },
              {
                title: '',
                key: 'actions',
                align: 'right',
                render: (_, p) => <RefundButton purchase={p} onClick={() => setRefunding(p)} />,
              },
            ]}
          />
        )}
        {rows.length === LIMIT && (
          <Typography.Text type="secondary">只顯示最新 {LIMIT} 筆，請用篩選縮小範圍。</Typography.Text>
        )}
      </Space>

      {purchasing && <PurchaseModal clinicId={clinicId} onClose={() => setPurchasing(false)} />}
      <RefundModal purchase={refunding} onClose={() => setRefunding(null)} />
    </Card>
  )
}
