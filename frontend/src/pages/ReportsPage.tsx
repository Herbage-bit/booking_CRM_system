/**
 * 報表：治療師業績（vw_employee_performance_detail，只算完課）、分院營收（vw_revenue_detail，實收）與續課率（fn_rebuy_rate）。
 * 圖表一次只畫一個指標（單一 y 軸），切換指標不重新查詢；下方表格列出全部數字。
 */

import {
  BarChartOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  RetweetOutlined,
  RiseOutlined,
  RollbackOutlined,
  ShoppingCartOutlined,
  TeamOutlined,
  UserOutlined,
  WalletOutlined,
} from '@ant-design/icons'
import { Alert, Card, DatePicker, Empty, Segmented, Select, Space, Table, Tabs, Tag, Typography } from 'antd'
import type { Dayjs } from 'dayjs'
import { useMemo, useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { POSITION_THERAPIST, useClinics, useEmployees, usePerformance, useRebuyRate, useRevenue, useTherapies } from '../api/queries'
import type { PerformanceGroup, PerformanceRow, RebuyReport, RevenueGroup, RevenueRow } from '../api/types'
import dayjs, { toApi } from '../lib/dayjs'
import { useCurrentUser } from '../context/Auth'
import { useAppSettings } from '../context/AppSettings'
import { formatMoney } from '../lib/labels'
import StatTile from '../components/StatTile'

// 圖表顏色：單一系列用一個藍色；格線、軸線退到背景
const SERIES = '#257de0'
const GRID = '#f0f0f0'
const AXIS_TEXT = '#666666'
const TEXT = '#191919'
const TICK = { fill: AXIS_TEXT, fontSize: 14 }
const MAX_DAYS = 366

// 數字卡的顏色（只用在圖示與淡底，不用在圖表）
const TILE = { blue: '#1677ff', green: '#389e0d', purple: '#722ed1', orange: '#d46b08', red: '#cf1322', cyan: '#08979c' }

export default function ReportsPage() {
  return (
    <Card title="報表">
      <Tabs
        items={[
          { key: 'performance', label: '治療師業績', icon: <BarChartOutlined />, children: <PerformanceTab /> },
          { key: 'revenue', label: '分院營收', icon: <WalletOutlined />, children: <RevenueTab /> },
          { key: 'rebuy', label: '續課率', icon: <RetweetOutlined />, children: <RebuyTab /> },
        ]}
      />
    </Card>
  )
}

/** 報表的分院篩選：管理員可選全部或任一分院；其他員工固定是自己的分院（後端也只給自己分院的數字，傳別的分院回 403） */
function useReportClinic() {
  const { canSwitchClinic } = useAppSettings()
  const user = useCurrentUser()
  const [selected, setSelected] = useState<number>()
  return { clinicId: canSwitchClinic ? selected : user.clinic_id, setClinicId: setSelected, clinicLocked: !canSwitchClinic }
}

/** 分院、治療師篩選共用：治療師含已離職（查過去的業績要看得到） */
function useFilterOptions(clinicId: number | undefined) {
  const clinics = useClinics()
  const employees = useEmployees()
  const clinicOptions = (clinics.data ?? []).map((c) => ({ value: c.clinic_id, label: c.clinic_name }))
  const therapistOptions = (employees.data ?? [])
    .filter((e) => e.position_id === POSITION_THERAPIST && (clinicId === undefined || e.clinic_id === clinicId))
    .map((e) => ({ value: e.employee_id, label: e.resigned_on ? `${e.employee_name}（已離職）` : e.employee_name }))
  return { clinicOptions, therapistOptions }
}

// ---------- 業績 ----------

type Metric = 'commission' | 'revenue' | 'session_count'

const METRICS: Record<Metric, { label: string; format: (v: number) => string; icon: ReactNode; color: string }> = {
  commission: { label: '治療師抽成', format: (v) => `$${formatMoney(v)}`, icon: <DollarOutlined />, color: TILE.blue },
  revenue: { label: '認列營收', format: (v) => `$${formatMoney(v)}`, icon: <RiseOutlined />, color: TILE.green },
  session_count: { label: '完課堂數', format: (v) => `${v} 堂`, icon: <CheckCircleOutlined />, color: TILE.purple },
}

const GROUP_LABEL: Record<PerformanceGroup, string> = {
  employee: '治療師',
  clinic: '分院',
  therapy: '療程',
  day: '日期',
}

function PerformanceTab() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => [dayjs().startOf('month'), dayjs()])
  const { clinicId, setClinicId, clinicLocked } = useReportClinic()
  const [employeeId, setEmployeeId] = useState<number>()
  const [groupBy, setGroupBy] = useState<PerformanceGroup>('employee')
  const [metric, setMetric] = useState<Metric>('commission')
  const { clinicOptions, therapistOptions } = useFilterOptions(clinicId)

  const report = usePerformance({
    from: toApi(range[0].startOf('day')),
    // 結束日當天也要算，所以送隔天 00:00（不含）
    to: toApi(range[1].add(1, 'day').startOf('day')),
    group_by: groupBy,
    clinic_id: clinicId,
    employee_id: employeeId,
  })
  const rows = useMemo(() => report.data?.rows ?? [], [report.data])
  const total = report.data?.total

  // 依日期分組時補上沒有完課的日子（0），時間軸才是連續的
  const chartRows = useMemo(() => {
    if (report.data?.group_by !== 'day') return rows
    const byDay = new Map(rows.map((r) => [r.group_label, r]))
    const filled: PerformanceRow[] = []
    for (let d = range[0].startOf('day'); !d.isAfter(range[1], 'day'); d = d.add(1, 'day')) {
      const key = d.format('YYYY-MM-DD')
      filled.push(byDay.get(key) ?? { group_key: key, group_label: key, session_count: 0, revenue: 0, commission: 0 })
    }
    return filled
  }, [rows, range, report.data?.group_by])

  const isDay = report.data?.group_by === 'day'
  const { format } = METRICS[metric]

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <DatePicker.RangePicker
          value={range}
          allowClear={false}
          onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]])}
          disabledDate={(d, info) => !!info.from && Math.abs(d.diff(info.from, 'day')) >= MAX_DAYS}
          presets={[
            { label: '本月', value: [dayjs().startOf('month'), dayjs()] },
            { label: '上月', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
            { label: '近 30 天', value: [dayjs().subtract(29, 'day'), dayjs()] },
            { label: '今年', value: [dayjs().startOf('year'), dayjs()] },
          ]}
        />
        <Select
          allowClear
          placeholder="全部分院"
          style={{ width: 130 }}
          disabled={clinicLocked}
          value={clinicId}
          onChange={(v) => {
            setClinicId(v)
            setEmployeeId(undefined)
          }}
          options={clinicOptions}
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="全部治療師"
          style={{ width: 160 }}
          value={employeeId}
          onChange={setEmployeeId}
          options={therapistOptions}
        />
        <Typography.Text type="secondary">分組</Typography.Text>
        <Segmented<PerformanceGroup>
          value={groupBy}
          onChange={setGroupBy}
          options={(Object.keys(GROUP_LABEL) as PerformanceGroup[]).map((value) => ({ value, label: GROUP_LABEL[value] }))}
        />
      </Space>

      {report.isError && <Alert type="error" showIcon title={report.error.message} />}

      <div className="stat-grid">
        {(Object.keys(METRICS) as Metric[]).map((m) => (
          <StatTile
            key={m}
            title={METRICS[m].label}
            icon={METRICS[m].icon}
            color={METRICS[m].color}
            loading={report.isLoading}
            value={total ? METRICS[m].format(total[m]) : '—'}
          />
        ))}
      </div>

      <Card
        title={`${METRICS[metric].label}・依${GROUP_LABEL[report.data?.group_by ?? groupBy]}`}
        extra={
          <Segmented<Metric>
            value={metric}
            onChange={setMetric}
            options={(Object.keys(METRICS) as Metric[]).map((value) => ({ value, label: METRICS[value].label }))}
          />
        }
      >
        {rows.length === 0 ? (
          <Empty description="這段期間沒有完課紀錄" />
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={chartRows} margin={{ top: 24, right: 16, bottom: 8, left: 8 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="group_label"
                tick={TICK}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                interval={isDay ? 'preserveStartEnd' : 0}
                tickFormatter={(v: string) => (isDay ? dayjs(v).format('MM/DD') : v)}
              />
              <YAxis
                tick={TICK}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
                width={72}
                tickFormatter={(v: number) => (metric === 'session_count' ? String(v) : formatMoney(v))}
              />
              <Tooltip
                cursor={{ fill: 'rgba(0, 0, 0, 0.04)' }}
                itemStyle={{ color: TEXT }}
                labelFormatter={(v) => (isDay ? dayjs(String(v)).format('YYYY/MM/DD (dd)') : String(v))}
                formatter={(v) => [format(Number(v)), METRICS[metric].label]}
              />
              <Bar dataKey={metric} fill={SERIES} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                {/* 分組少時在柱頂標數字；日期分組柱子多，只靠滑過提示 */}
                {!isDay && chartRows.length <= 12 && (
                  <LabelList dataKey={metric} position="top" fill={AXIS_TEXT} fontSize={14} formatter={(v) => format(Number(v))} />
                )}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>

      <Table<PerformanceRow>
        rowKey={(r) => String(r.group_key)}
        scroll={{ x: 'max-content' }}
        loading={report.isFetching}
        dataSource={rows}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        columns={[
          {
            title: GROUP_LABEL[report.data?.group_by ?? groupBy],
            dataIndex: 'group_label',
            render: (v: string) => (isDay ? dayjs(v).format('YYYY/MM/DD (dd)') : v),
          },
          { title: '完課堂數', dataIndex: 'session_count', align: 'right' },
          { title: '認列營收', dataIndex: 'revenue', align: 'right', render: (v: number) => `$${formatMoney(v)}` },
          { title: '治療師抽成', dataIndex: 'commission', align: 'right', render: (v: number) => `$${formatMoney(v)}` },
          {
            title: '抽成占比',
            key: 'share',
            align: 'right',
            render: (_, r) => (total?.commission ? `${((r.commission / total.commission) * 100).toFixed(1)}%` : '—'),
          },
        ]}
      />
      <Typography.Text type="secondary">
        只計入「完課」的堂數，依時段開始時間歸入期間、依時段所在分院歸屬；營收為單堂價（療程價格 ÷ 堂數），抽成為單堂價 × 療程抽成比例。之後退費不影響已完課的業績。
      </Typography.Text>
    </Space>
  )
}

// ---------- 分院營收 ----------

type RevenueMetric = 'net' | 'sales' | 'refund_amount'
/** 圖表與表格用：退費改成正的金額（refund_amount），長條才會朝上 */
type RevenueChartRow = RevenueRow & { refund_amount: number }

const REVENUE_METRICS: Record<RevenueMetric, string> = {
  net: '淨營收',
  sales: '銷售額',
  refund_amount: '退費',
}

const REVENUE_GROUP_LABEL: Record<RevenueGroup, string> = {
  clinic: '分院',
  therapy: '療程',
  month: '月份',
}

const money = (v: number) => `$${formatMoney(v)}`
const monthLabel = (v: string) => v.replace('-', '/')

function RevenueTab() {
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => [dayjs().startOf('month'), dayjs()])
  const { clinicId, setClinicId, clinicLocked } = useReportClinic()
  const [groupBy, setGroupBy] = useState<RevenueGroup>('clinic')
  const [metric, setMetric] = useState<RevenueMetric>('net')
  const { clinicOptions } = useFilterOptions(clinicId)

  const report = useRevenue({
    from: toApi(range[0].startOf('day')),
    // 結束日當天也要算，所以送隔天 00:00（不含）
    to: toApi(range[1].add(1, 'day').startOf('day')),
    group_by: groupBy,
    clinic_id: clinicId,
  })
  const total = report.data?.total
  const isMonth = report.data?.group_by === 'month'

  const rows = useMemo<RevenueChartRow[]>(
    () => (report.data?.rows ?? []).map((r) => ({ ...r, refund_amount: Math.abs(r.refunds) })),
    [report.data],
  )

  // 依月份分組時補上沒有金額異動的月份（0），時間軸才是連續的
  const chartRows = useMemo(() => {
    if (!isMonth) return rows
    const byMonth = new Map(rows.map((r) => [r.group_label, r]))
    const filled: RevenueChartRow[] = []
    for (let m = range[0].startOf('month'); !m.isAfter(range[1], 'month'); m = m.add(1, 'month')) {
      const key = m.format('YYYY-MM')
      filled.push(
        byMonth.get(key) ?? {
          group_key: key, group_label: key, sales: 0, refunds: 0, net: 0, purchase_count: 0, refund_count: 0, refund_amount: 0,
        },
      )
    }
    return filled
  }, [rows, range, isMonth])

  const groupLabel = REVENUE_GROUP_LABEL[report.data?.group_by ?? groupBy]
  const label = (v: string) => (isMonth ? monthLabel(v) : v)

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <DatePicker.RangePicker
          value={range}
          allowClear={false}
          onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]])}
          disabledDate={(d, info) => !!info.from && Math.abs(d.diff(info.from, 'day')) >= MAX_DAYS}
          presets={[
            { label: '本月', value: [dayjs().startOf('month'), dayjs()] },
            { label: '上月', value: [dayjs().subtract(1, 'month').startOf('month'), dayjs().subtract(1, 'month').endOf('month')] },
            { label: '近 3 個月', value: [dayjs().subtract(2, 'month').startOf('month'), dayjs()] },
            { label: '今年', value: [dayjs().startOf('year'), dayjs()] },
          ]}
        />
        <Select
          allowClear
          placeholder="全部分院"
          style={{ width: 130 }}
          disabled={clinicLocked}
          value={clinicId}
          onChange={setClinicId}
          options={clinicOptions}
        />
        <Typography.Text type="secondary">分組</Typography.Text>
        <Segmented<RevenueGroup>
          value={groupBy}
          onChange={setGroupBy}
          options={(Object.keys(REVENUE_GROUP_LABEL) as RevenueGroup[]).map((value) => ({
            value,
            label: REVENUE_GROUP_LABEL[value],
          }))}
        />
      </Space>

      {report.isError && <Alert type="error" showIcon title={report.error.message} />}

      <div className="stat-grid">
        <StatTile
          title="淨營收"
          icon={<WalletOutlined />}
          color={TILE.blue}
          loading={report.isLoading}
          value={total ? money(total.net) : '—'}
        />
        <StatTile
          title="銷售額"
          icon={<ShoppingCartOutlined />}
          color={TILE.green}
          loading={report.isLoading}
          value={total ? money(total.sales) : '—'}
          suffix={total && <Typography.Text type="secondary" style={{ fontSize: 14 }}>{total.purchase_count} 筆</Typography.Text>}
        />
        <StatTile
          title="退費"
          icon={<RollbackOutlined />}
          color={TILE.red}
          loading={report.isLoading}
          value={total ? money(Math.abs(total.refunds)) : '—'}
          suffix={total && <Typography.Text type="secondary" style={{ fontSize: 14 }}>{total.refund_count} 筆</Typography.Text>}
        />
      </div>

      <Card
        title={`${REVENUE_METRICS[metric]}・依${groupLabel}`}
        extra={
          <Segmented<RevenueMetric>
            value={metric}
            onChange={setMetric}
            options={(Object.keys(REVENUE_METRICS) as RevenueMetric[]).map((value) => ({ value, label: REVENUE_METRICS[value] }))}
          />
        }
      >
        {rows.length === 0 ? (
          <Empty description="這段期間沒有購買或退費" />
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={chartRows} margin={{ top: 24, right: 16, bottom: 8, left: 8 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="group_label"
                tick={TICK}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                interval={0}
                tickFormatter={label}
              />
              <YAxis tick={TICK} tickLine={false} axisLine={false} allowDecimals={false} width={80} tickFormatter={formatMoney} />
              <Tooltip
                cursor={{ fill: 'rgba(0, 0, 0, 0.04)' }}
                itemStyle={{ color: TEXT }}
                labelFormatter={(v) => label(String(v))}
                formatter={(v) => [money(Number(v)), REVENUE_METRICS[metric]]}
              />
              {/* 淨營收可能是負的（退費比銷售多）；minPointSize 讓 0 也留一條線，數字照樣標 */}
              <Bar dataKey={metric} fill={SERIES} radius={[4, 4, 0, 0]} maxBarSize={32} minPointSize={2} isAnimationActive={false}>
                {chartRows.length <= 12 && (
                  <LabelList dataKey={metric} position="top" fill={AXIS_TEXT} fontSize={14} formatter={(v) => money(Number(v))} />
                )}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>

      <Table<RevenueChartRow>
        rowKey={(r) => String(r.group_key)}
        scroll={{ x: 'max-content' }}
        loading={report.isFetching}
        dataSource={rows}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        columns={[
          { title: groupLabel, dataIndex: 'group_label', render: label },
          { title: '購買筆數', dataIndex: 'purchase_count', align: 'right' },
          { title: '銷售額', dataIndex: 'sales', align: 'right', render: money },
          { title: '退費筆數', dataIndex: 'refund_count', align: 'right' },
          { title: '退費', dataIndex: 'refund_amount', align: 'right', render: (v: number) => (v ? `−${money(v)}` : money(0)) },
          { title: '淨營收', dataIndex: 'net', align: 'right', render: (v: number) => <strong>{money(v)}</strong> },
        ]}
      />
      <Typography.Text type="secondary">
        實收營收：購買在購買時間記售價，退費在退費時間記全額（只有一堂都還沒上過的購買能退費），所以某個月的退費可能是更早以前的購買。分院是客戶的所屬分院。和「治療師業績」不同：業績是完課時才以單堂價認列。
      </Typography.Text>
    </Space>
  )
}

// ---------- 續課率 ----------

type RebuyRow = NonNullable<RebuyReport['by_employee']>[number]

const formatRate = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)}%`)

function RebuyTab() {
  const [asOf, setAsOf] = useState<Dayjs>(() => dayjs())
  const { clinicId, setClinicId, clinicLocked } = useReportClinic()
  const [therapyId, setTherapyId] = useState<number>()
  const { clinicOptions } = useFilterOptions(clinicId)
  const therapies = useTherapies()

  const report = useRebuyRate({
    // 截止日當天也算：送隔天 00:00（不含）
    before: toApi(asOf.add(1, 'day').startOf('day')),
    therapy_list_id: therapyId,
    clinic_id: clinicId,
  })
  const overall = report.data?.overall
  const rows = report.data?.by_employee ?? []
  const charted = rows.filter((r) => r.rebuy_rate !== null)

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <Typography.Text type="secondary">截止日</Typography.Text>
        <DatePicker value={asOf} allowClear={false} onChange={(d) => d && setAsOf(d)} disabledDate={(d) => d.isAfter(dayjs(), 'day')} />
        <Select
          allowClear
          placeholder="全部療程"
          style={{ width: 200 }}
          value={therapyId}
          onChange={setTherapyId}
          options={(therapies.data ?? []).map((t) => ({
            value: t.list_id,
            label: t.retired_on ? `${t.list_name}（停售）` : t.list_name,
          }))}
        />
        <Select
          allowClear
          placeholder="全部分院的治療師"
          style={{ width: 170 }}
          disabled={clinicLocked}
          value={clinicId}
          onChange={setClinicId}
          options={clinicOptions}
        />
      </Space>

      {report.isError && <Alert type="error" showIcon title={report.error.message} />}

      <div className="stat-grid">
        <StatTile
          title="整體續課率"
          icon={<RetweetOutlined />}
          color={TILE.blue}
          loading={report.isLoading}
          value={overall ? formatRate(overall.rebuy_rate) : '—'}
        />
        <StatTile
          title="續課客戶"
          icon={<TeamOutlined />}
          color={TILE.cyan}
          loading={report.isLoading}
          value={overall?.client_rebuy_count ?? '—'}
        />
        <StatTile
          title="有效購買的客戶"
          icon={<UserOutlined />}
          color={TILE.orange}
          loading={report.isLoading}
          value={overall?.client_count ?? '—'}
        />
      </div>

      <Card title="各治療師續課率">
        {charted.length === 0 ? (
          <Empty description="沒有治療師有客戶" />
        ) : (
          <ResponsiveContainer width="100%" height={charted.length * 36 + 40}>
            <BarChart data={charted} layout="vertical" margin={{ top: 8, right: 56, bottom: 8, left: 8 }}>
              <CartesianGrid horizontal={false} stroke={GRID} />
              <XAxis
                type="number"
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={TICK}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `${v}%`}
              />
              <YAxis type="category" dataKey="employee_name" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} width={72} />
              <Tooltip
                cursor={{ fill: 'rgba(0, 0, 0, 0.04)' }}
                itemStyle={{ color: TEXT }}
                formatter={(v, _name, item) => {
                  const r = item.payload as RebuyRow
                  return [`${formatRate(Number(v))}（${r.client_rebuy_count} / ${r.client_count} 位客戶）`, '續課率']
                }}
              />
              <Bar
                dataKey="rebuy_rate"
                fill={SERIES}
                radius={[0, 4, 4, 0]}
                maxBarSize={20}
                isAnimationActive={false}
                // 0% 的長條寬度為 0 會被 Recharts 略過、連數字都不畫；留 2px 標出「是 0，不是沒資料」
                minPointSize={2}
              >
                <LabelList dataKey="rebuy_rate" position="right" fill={AXIS_TEXT} fontSize={14} formatter={(v) => formatRate(Number(v))} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>

      <Table<RebuyRow>
        rowKey="employee_id"
        scroll={{ x: 'max-content' }}
        loading={report.isFetching}
        dataSource={rows}
        pagination={false}
        columns={[
          {
            title: '治療師',
            dataIndex: 'employee_name',
            render: (v: string, r) => (
              <Space>
                {v}
                {r.resigned_on && <Tag>已離職</Tag>}
              </Space>
            ),
          },
          { title: '目前分院', dataIndex: 'clinic_name' },
          { title: '有效購買的客戶', dataIndex: 'client_count', align: 'right' },
          { title: '續課客戶', dataIndex: 'client_rebuy_count', align: 'right' },
          { title: '續課率', dataIndex: 'rebuy_rate', align: 'right', render: formatRate },
        ]}
      />
      <Typography.Text type="secondary">
        續課率 = 截止日前有 2 筆以上有效購買的客戶 ÷ 有 1 筆以上的客戶。有效購買：未退費，且截止日前至少完課一堂（算治療師時，要在這位治療師完課過）；選了療程就只算同一療程買 2 次以上。整體續課率不分分院，分院篩選只決定列出哪些治療師（依目前所屬分院）。
      </Typography.Text>
    </Space>
  )
}
