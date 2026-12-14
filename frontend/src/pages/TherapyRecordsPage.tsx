/**
 * 治療紀錄：這間分院的客戶，一位一張卡片，顯示最新一筆有寫的治療紀錄（最後補充的那一段）、
 * 完課堂數與還沒填寫的堂數。最近完課的客戶排前面。搜尋姓名、電話、email 或病歷號。
 * 點卡片進該客戶的治療紀錄頁；「新增治療紀錄」直接在 Modal 裡選客戶、選一堂已完成的課、寫紀錄。
 */

import { CheckCircleFilled, PlusOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Empty, Input, Segmented, Skeleton, Space, Tag, Typography } from 'antd'
import { useEffect, useState, type CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { useClinics, useTherapyOverview } from '../api/queries'
import type { TherapyOverviewRow } from '../api/types'
import NewTherapyRecordModal from '../components/NewTherapyRecordModal'
import PersonAvatar from '../components/PersonAvatar'
import { useAppSettings } from '../context/AppSettings'
import dayjs, { formatRange } from '../lib/dayjs'
import { SEX_LABEL } from '../lib/labels'
import { personColor, therapistColor } from '../lib/therapistColors'
import { splitRecord } from '../lib/therapyRecord'

type Filter = 'all' | 'missing'

export default function TherapyRecordsPage() {
  const navigate = useNavigate()
  const { clinicId } = useAppSettings()
  const clinics = useClinics()
  const clinicName = clinics.data?.find((c) => c.clinic_id === clinicId)?.clinic_name ?? ''
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [adding, setAdding] = useState(false)

  // 輸入停 300ms 才查詢
  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])

  const overview = useTherapyOverview(q, clinicId)
  const rows = overview.data ?? []
  const missingClients = rows.filter((r) => r.missing_count > 0).length
  const shown = filter === 'missing' ? rows.filter((r) => r.missing_count > 0) : rows

  return (
    <Card
      title={
        <Space>
          治療紀錄
          <Tag>{clinicName}</Tag>
          {overview.data && (
            <span className="card-subtitle">
              {rows.length === 100 ? '前 100 位' : `共 ${rows.length} 位`}
              {missingClients > 0 && `，${missingClients} 位有未填寫`}
            </span>
          )}
        </Space>
      }
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setAdding(true)}>
          新增治療紀錄
        </Button>
      }
    >
      <NewTherapyRecordModal open={adding} onClose={() => setAdding(false)} clinicId={clinicId} />
      <Space wrap style={{ marginBottom: 16 }}>
        <Input
          allowClear
          autoFocus
          prefix={<SearchOutlined />}
          placeholder="搜尋客戶姓名、電話、email 或病歷號"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          style={{ width: 400, maxWidth: '100%' }}
        />
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: '全部' },
            { value: 'missing', label: '有未填寫' },
          ]}
        />
      </Space>
      {overview.isError && <Alert type="error" showIcon title={overview.error.message} style={{ marginBottom: 12 }} />}

      {overview.isLoading ? (
        <div className="record-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <Card key={i} className="record-card">
              <Skeleton avatar active paragraph={{ rows: 3 }} />
            </Card>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Empty
          description={q ? '找不到符合的客戶' : filter === 'missing' ? '每一堂都填寫好了' : '這間分院還沒有客戶'}
          style={{ margin: '48px 0' }}
        />
      ) : (
        <div className={`record-grid${overview.isFetching ? ' fetching' : ''}`}>
          {shown.map((r) => (
            <ClientRecordCard key={r.client_id} row={r} onOpen={() => navigate(`/therapy-records/${r.client_id}`)} />
          ))}
        </div>
      )}
      {rows.length === 100 && (
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 16 }}>
          只顯示前 100 位，請用搜尋縮小範圍。
        </Typography.Text>
      )}
    </Card>
  )
}

/** 一位客戶一張卡片：頭像與基本資料、最新一段治療紀錄、完課與未填寫的堂數 */
function ClientRecordCard({ row: r, onOpen }: { row: TherapyOverviewRow; onOpen: () => void }) {
  // 一堂課的紀錄可以補充好幾次，卡片只放最後補充的那一段（最新的內容）
  const segments = r.latest_therapy_record ? splitRecord(r.latest_therapy_record) : []
  const latest = segments[segments.length - 1]

  let status = null
  if (r.missing_count > 0) status = <Tag color="orange">{r.missing_count} 堂未填寫</Tag>
  else if (r.completed_count > 0) {
    status = (
      <Tag color="green" icon={<CheckCircleFilled />}>
        都已填寫
      </Tag>
    )
  }

  return (
    <Card
      hoverable
      className="record-card"
      onClick={onOpen}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
    >
      <div className="record-card-head">
        <PersonAvatar
          name={r.client_name}
          color={personColor(r.client_id)}
          size={40}
          sub={`病歷號 ${r.client_id}・${SEX_LABEL[r.sex]}・${dayjs().diff(r.birth_on, 'year')} 歲`}
        />
        {status}
      </div>

      <div className="record-card-body">
        {latest && r.latest_started_at && r.latest_ended_at ? (
          <>
            <div className="record-card-meta">
              <span
                className="therapist-dot"
                style={{ '--tc': therapistColor(r.latest_employee_id ?? 0) } as CSSProperties}
              />
              <span>
                {formatRange(r.latest_started_at, r.latest_ended_at, 'YYYY/MM/DD (dd)')}・{r.latest_employee_name}
                {r.latest_list_name && `・${r.latest_list_name}`}
              </span>
            </div>
            <div className="record-card-text">{latest.body || '（空白）'}</div>
            <div className="record-card-by">
              {latest.header ?? ''}
              {segments.length > 1 && `（這堂共 ${segments.length} 段，顯示最新一段）`}
            </div>
          </>
        ) : (
          <Typography.Text type="secondary">
            {r.completed_count > 0 ? '還沒有寫過治療紀錄' : '還沒有完課的課程'}
          </Typography.Text>
        )}
      </div>

      <div className="record-card-foot">
        <span>
          完課 {r.completed_count} 堂
          {r.last_completed_at && `・最近 ${dayjs(r.last_completed_at).format('YYYY/MM/DD')}`}
        </span>
        <span className="record-card-more">
          全部紀錄 <RightOutlined />
        </span>
      </div>
    </Card>
  )
}
