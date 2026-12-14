/**
 * 員工管理（只限管理員）：所有分院的員工，含已離職。
 * 篩選分院（預設頂端列目前的分院）、在職狀態，搜尋姓名、帳號、email、電話。
 * 新增員工、編輯（含轉調分院、登記離職）、重設密碼。
 */

import { EditOutlined, KeyOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Input, Result, Segmented, Select, Space, Table, Tag, Tooltip } from 'antd'
import { useState } from 'react'
import { POSITION_ADMIN, POSITION_THERAPIST, useClinics, useEmployeeDetails } from '../api/queries'
import type { EmployeeDetail } from '../api/types'
import EmployeeFormModal from '../components/EmployeeFormModal'
import PersonAvatar from '../components/PersonAvatar'
import ResetPasswordModal from '../components/ResetPasswordModal'
import { useAppSettings } from '../context/AppSettings'
import { useCurrentUser } from '../context/Auth'
import dayjs from '../lib/dayjs'
import { SEX_LABEL } from '../lib/labels'
import { personColor, therapistColor } from '../lib/therapistColors'

type StatusFilter = 'active' | 'resigned' | 'all'

/** 與後端相同：離職日當天起就不能登入、不算在職 */
function isResigned(e: EmployeeDetail): boolean {
  return e.resigned_on !== null && !dayjs(e.resigned_on).isAfter(dayjs(), 'day')
}

function StatusTag({ employee }: { employee: EmployeeDetail }) {
  if (!employee.resigned_on) return <Tag color="green">在職</Tag>
  const date = dayjs(employee.resigned_on).format('YYYY/MM/DD')
  if (isResigned(employee)) return <Tag>已離職（{date}）</Tag>
  return <Tag color="orange">預定 {date} 離職</Tag>
}

/** 治療師用預約排程上的顏色；其他職位依編號取色 */
const avatarColor = (e: EmployeeDetail) => (e.position_id === POSITION_THERAPIST ? therapistColor(e.employee_id) : personColor(e.employee_id))

export default function EmployeesPage() {
  const user = useCurrentUser()
  if (user.position_id !== POSITION_ADMIN) {
    return <Result status="403" title="只有管理員可以管理員工" subTitle="如需修改資料或重設密碼，請聯絡管理員。" />
  }
  return <EmployeeManagement />
}

function EmployeeManagement() {
  const { clinicId } = useAppSettings()
  const clinics = useClinics()
  const employees = useEmployeeDetails()
  const [clinicFilter, setClinicFilter] = useState<number | 'all'>(clinicId)
  const [status, setStatus] = useState<StatusFilter>('active')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<EmployeeDetail | null>(null)
  const [resetting, setResetting] = useState<EmployeeDetail | null>(null)

  const keyword = q.trim().toLowerCase()
  const rows = (employees.data ?? []).filter((e) => {
    if (clinicFilter !== 'all' && e.clinic_id !== clinicFilter) return false
    if (status === 'active' && isResigned(e)) return false
    if (status === 'resigned' && !isResigned(e)) return false
    if (!keyword) return true
    return [e.employee_name, e.username, e.email, e.phone ?? ''].some((v) => v.toLowerCase().includes(keyword))
  })

  return (
    <Card
      title={
        <Space>
          員工管理
          {employees.data && <span className="card-subtitle">共 {rows.length} 位</span>}
        </Space>
      }
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
          新增員工
        </Button>
      }
    >
      <Space wrap style={{ marginBottom: 16 }}>
        <Select<number | 'all'>
          style={{ width: 140 }}
          value={clinicFilter}
          onChange={setClinicFilter}
          loading={clinics.isLoading}
          options={[
            { value: 'all', label: '全部分院' },
            ...(clinics.data ?? []).map((c) => ({ value: c.clinic_id, label: c.clinic_name })),
          ]}
        />
        <Segmented<StatusFilter>
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: '在職' },
            { value: 'resigned', label: '已離職' },
            { value: 'all', label: '全部' },
          ]}
        />
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜尋姓名、帳號、email 或電話"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ width: 320 }}
        />
      </Space>
      {employees.isError && <Alert type="error" showIcon title={employees.error.message} style={{ marginBottom: 12 }} />}
      <Table<EmployeeDetail>
        rowKey="employee_id"
        scroll={{ x: 'max-content' }}
        loading={employees.isFetching}
        dataSource={rows}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        locale={{ emptyText: keyword ? '找不到符合的員工' : '沒有符合條件的員工' }}
        columns={[
          { title: '編號', dataIndex: 'employee_id', width: 72 },
          {
            title: '姓名 / 帳號',
            dataIndex: 'employee_name',
            render: (v: string, e) => <PersonAvatar name={v} color={avatarColor(e)} sub={e.username} />,
          },
          {
            title: '職位',
            dataIndex: 'position_name',
            width: 100,
            render: (v: string, e) => <Tag color={e.position_id === POSITION_ADMIN ? 'blue' : undefined}>{v}</Tag>,
          },
          { title: '分院', dataIndex: 'clinic_name', width: 90 },
          {
            title: '聯絡方式',
            key: 'contact',
            render: (_, e) => (
              <span className="person-text">
                <span>{e.email}</span>
                <span className="person-sub">{e.phone ?? '—'}</span>
              </span>
            ),
          },
          { title: '性別', dataIndex: 'sex', width: 80, render: (v: EmployeeDetail['sex']) => SEX_LABEL[v] },
          { title: '到職日', dataIndex: 'on_board_date', width: 120, render: (v: string) => dayjs(v).format('YYYY/MM/DD') },
          { title: '狀態', key: 'status', render: (_, e) => <StatusTag employee={e} /> },
          {
            title: '操作',
            key: 'actions',
            fixed: 'right',
            // 只放圖示，滑鼠移上去顯示說明，表格才放得下
            render: (_, e) => (
              <Space size={4}>
                <Tooltip title="編輯">
                  <Button type="text" icon={<EditOutlined />} onClick={() => setEditing(e)} aria-label="編輯" />
                </Tooltip>
                <Tooltip title={isResigned(e) ? '已離職，不能重設密碼' : '重設密碼'}>
                  <Button
                    type="text"
                    icon={<KeyOutlined />}
                    onClick={() => setResetting(e)}
                    disabled={isResigned(e)}
                    aria-label="重設密碼"
                  />
                </Tooltip>
              </Space>
            ),
          },
        ]}
      />

      {creating && (
        <EmployeeFormModal defaultClinicId={clinicFilter === 'all' ? clinicId : clinicFilter} onClose={() => setCreating(false)} />
      )}
      {editing && <EmployeeFormModal employee={editing} defaultClinicId={editing.clinic_id} onClose={() => setEditing(null)} />}
      {resetting && <ResetPasswordModal employee={resetting} onClose={() => setResetting(null)} />}
    </Card>
  )
}
