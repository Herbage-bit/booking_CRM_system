/**
 * 每日結帳：核對這間分院某一天的收款（購買 − 退費，不含完課），確認金額無誤或記下短少多少。
 * 一天只能結一次，結過不能改；下方列出過去的結帳紀錄，點一列可以回去看那天的明細。
 * 明細與合計見 GET /settlements/day，結帳寫入 usp_settle_daily（系統金額由 SP 計算）。
 */

import { CheckCircleOutlined, ExclamationCircleOutlined } from '@ant-design/icons'
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd'
import type { Dayjs } from 'dayjs'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { useClinics, useSettle, useSettlementDay, useSettlements } from '../api/queries'
import type { Settlement, SettlementDay, SettlementItem } from '../api/types'
import { useAppSettings } from '../context/AppSettings'
import dayjs from '../lib/dayjs'
import { formatMoney } from '../lib/labels'

const DATE = 'YYYY-MM-DD'

/** 負數顯示成 -$1,000 */
function money(value: number): string {
  return value < 0 ? `-$${formatMoney(-value)}` : `$${formatMoney(value)}`
}

export default function SettlementsPage() {
  const { clinicId } = useAppSettings()
  const clinics = useClinics()
  const clinicName = clinics.data?.find((c) => c.clinic_id === clinicId)?.clinic_name ?? ''
  const [day, setDay] = useState<Dayjs>(() => dayjs().startOf('day'))
  const on = day.format(DATE)
  const data = useSettlementDay(clinicId, on)
  const history = useSettlements(clinicId)

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title={
          <Space>
            每日結帳
            <Tag>{clinicName}</Tag>
          </Space>
        }
        extra={
          <Space>
            <DatePicker
              value={day}
              allowClear={false}
              onChange={(v) => v && setDay(v.startOf('day'))}
              disabledDate={(d) => d.isAfter(dayjs(), 'day')}
            />
            <Button disabled={day.isSame(dayjs(), 'day')} onClick={() => setDay(dayjs().startOf('day'))}>
              今天
            </Button>
          </Space>
        }
      >
        {data.isError && <Alert type="error" showIcon title={data.error.message} />}
        {data.data && <DayDetail key={`${clinicId}-${on}`} day={data.data} loading={data.isFetching} />}
      </Card>

      <Card title="結帳紀錄">
        {history.isError && <Alert type="error" showIcon title={history.error.message} style={{ marginBottom: 12 }} />}
        <Table<Settlement>
          rowKey="settlement_id"
          scroll={{ x: 'max-content' }}
          loading={history.isFetching}
          dataSource={history.data ?? []}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          locale={{ emptyText: '還沒有結帳紀錄' }}
          rowClassName={(s) => (s.settled_on === on ? 'ant-table-row-selected' : '')}
          onRow={(s) => ({ onClick: () => setDay(dayjs(s.settled_on)), style: { cursor: 'pointer' } })}
          columns={[
            { title: '日期', dataIndex: 'settled_on', render: (v: string) => dayjs(v).format('YYYY/MM/DD (dd)') },
            { title: '系統金額', dataIndex: 'expected_amount', align: 'right', render: money },
            {
              title: '短少',
              dataIndex: 'short_amount',
              align: 'right',
              render: (v: number) => (v > 0 ? <Typography.Text type="danger">{money(v)}</Typography.Text> : '—'),
            },
            { title: '實收', dataIndex: 'actual_amount', align: 'right', render: money },
            {
              title: '結果',
              dataIndex: 'short_amount',
              key: 'result',
              render: (v: number) => (v > 0 ? <Tag color="red">金額不符</Tag> : <Tag color="green">金額無誤</Tag>),
            },
            { title: '結帳人', dataIndex: 'settled_operator_name' },
            { title: '結帳時間', dataIndex: 'settled_at', render: (v: string) => dayjs(v).format('YYYY/MM/DD HH:mm') },
          ]}
        />
      </Card>
    </Space>
  )
}

/** 一天的合計、結帳按鈕（或結帳結果）與收款明細 */
function DayDetail({ day, loading }: { day: SettlementDay; loading: boolean }) {
  const { total, settlement, items } = day
  const purchases = items.filter((i) => i.revenue_type === 'purchase').length
  const refunds = items.length - purchases

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <Row gutter={[16, 16]}>
        <Col xs={24} md={8}>
          <Statistic title={`購買（${purchases} 筆）`} value={money(total.sales)} />
        </Col>
        <Col xs={24} md={8}>
          <Statistic title={`退費（${refunds} 筆）`} value={money(total.refunds)} />
        </Col>
        <Col xs={24} md={8}>
          <Statistic title="應收金額（購買 − 退費）" value={money(total.net)} styles={{ content: { fontWeight: 600 } }} />
        </Col>
      </Row>

      {settlement ? <SettledResult settlement={settlement} currentNet={total.net} /> : <SettleActions day={day} />}

      <Table<SettlementItem>
        rowKey={(i) => `${i.revenue_type}-${i.purchased_id}`}
        size="small"
        scroll={{ x: 'max-content' }}
        loading={loading}
        dataSource={items}
        pagination={false}
        locale={{ emptyText: '這一天沒有購買或退費' }}
        columns={[
          { title: '時間', dataIndex: 'occurred_at', width: 90, render: (v: string) => dayjs(v).format('HH:mm') },
          {
            title: '類型',
            dataIndex: 'revenue_type',
            width: 80,
            render: (v: SettlementItem['revenue_type']) =>
              v === 'purchase' ? <Tag color="blue">購買</Tag> : <Tag color="orange">退費</Tag>,
          },
          { title: '客戶', dataIndex: 'client_name' },
          { title: '療程', dataIndex: 'list_name' },
          { title: '金額', dataIndex: 'amount', align: 'right', render: money },
          { title: '經手人', dataIndex: 'operator_name', render: (v: string | null) => v ?? '—' },
        ]}
      />
    </Space>
  )
}

/** 還沒結帳：確認無誤，或金額不符時輸入短少多少 */
function SettleActions({ day }: { day: SettlementDay }) {
  const { message } = App.useApp()
  const settle = useSettle()
  const [shortOpen, setShortOpen] = useState(false)
  const [shortAmount, setShortAmount] = useState<number | null>(null)

  const submit = async (amount: number) => {
    try {
      await settle.mutateAsync({ clinic_id: day.clinic_id, settled_on: day.on, short_amount: amount })
      setShortOpen(false)
      message.success(amount > 0 ? '已記錄短少金額' : '已確認金額無誤')
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  return (
    <>
      <Space wrap>
        <Popconfirm
          title="確認金額無誤？"
          description={`應收 ${money(day.total.net)}，結帳後不能修改。`}
          okText="確認"
          cancelText="取消"
          onConfirm={() => submit(0)}
        >
          <Button type="primary" size="large" icon={<CheckCircleOutlined />} loading={settle.isPending && !shortOpen}>
            確認金額無誤
          </Button>
        </Popconfirm>
        <Button
          danger
          size="large"
          icon={<ExclamationCircleOutlined />}
          onClick={() => {
            setShortAmount(null)
            setShortOpen(true)
          }}
        >
          金額不符
        </Button>
      </Space>

      <Modal
        title="金額不符"
        open={shortOpen}
        centered
        okText="送出"
        cancelText="取消"
        okButtonProps={{ danger: true, disabled: !shortAmount, loading: settle.isPending }}
        onOk={() => shortAmount && submit(shortAmount)}
        onCancel={() => setShortOpen(false)}
        destroyOnHidden
      >
        <Form layout="vertical">
          <Form.Item label="少了多少錢" extra={`應收 ${money(day.total.net)}，送出後不能修改。`}>
            <InputNumber<number>
              autoFocus
              min={1}
              max={9_999_999_999}
              precision={0}
              prefix="$"
              style={{ width: '100%' }}
              value={shortAmount}
              onChange={setShortAmount}
              onPressEnter={() => shortAmount && submit(shortAmount)}
            />
          </Form.Item>
          {!!shortAmount && (
            <Typography.Text type="secondary">實收 {money(day.total.net - shortAmount)}</Typography.Text>
          )}
        </Form>
      </Modal>
    </>
  )
}

/** 已結帳：顯示結果；結帳後又有購買或退費時提醒（系統金額記的是結帳當下的金額） */
function SettledResult({ settlement: s, currentNet }: { settlement: Settlement; currentNet: number }) {
  const by = `${dayjs(s.settled_at).format('YYYY/MM/DD HH:mm')} 由 ${s.settled_operator_name} 結帳`
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      {s.short_amount > 0 ? (
        <Alert
          type="error"
          showIcon
          title={`金額不符：短少 ${money(s.short_amount)}`}
          description={`系統金額 ${money(s.expected_amount)}，實收 ${money(s.actual_amount)}。${by}。`}
        />
      ) : (
        <Alert
          type="success"
          showIcon
          title={`金額無誤：${money(s.expected_amount)}`}
          description={`${by}。`}
        />
      )}
      {currentNet !== s.expected_amount && (
        <Alert
          type="warning"
          showIcon
          title={`結帳後又有購買或退費：目前應收 ${money(currentNet)}，與結帳時的 ${money(s.expected_amount)} 不同`}
        />
      )}
    </Space>
  )
}
