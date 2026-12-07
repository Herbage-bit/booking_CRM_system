/**
 * 客戶的治療紀錄：每一堂完課一張卡片（新的在前），顯示完整紀錄，也可以直接寫或補充。
 * 可以只看還沒填寫的。
 */

import { ArrowLeftOutlined, UserOutlined } from '@ant-design/icons'
import { Alert, Button, Card, Descriptions, Empty, Segmented, Space, Spin, Tag, Typography } from 'antd'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useClient, useClientTherapyRecords } from '../api/queries'
import type { Client } from '../api/types'
import TherapyRecord from '../components/TherapyRecord'
import dayjs, { formatRange } from '../lib/dayjs'
import { SEX_LABEL } from '../lib/labels'

type Filter = 'all' | 'missing'

export default function ClientTherapyRecordsPage() {
  const navigate = useNavigate()
  const clientId = Number(useParams().clientId)
  const client = useClient(clientId)

  if (client.isLoading) return <Spin style={{ display: 'block', margin: 48 }} />
  if (!client.data) {
    return (
      <Card>
        <Alert type="error" showIcon title={client.error?.message ?? '找不到客戶'} />
        <Button style={{ marginTop: 16 }} icon={<ArrowLeftOutlined />} onClick={() => navigate('/therapy-records')}>
          回治療紀錄
        </Button>
      </Card>
    )
  }
  return <ClientRecords key={clientId} client={client.data} />
}

function ClientRecords({ client: c }: { client: Client }) {
  const navigate = useNavigate()
  const records = useClientTherapyRecords(c.client_id)
  const [filter, setFilter] = useState<Filter>('all')
  const rows = records.data ?? []
  const missing = rows.filter((b) => !b.therapy_record).length
  const shown = filter === 'missing' ? rows.filter((b) => !b.therapy_record) : rows

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Card
        title={
          <Space>
            <Button
              type="text"
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate('/therapy-records')}
              aria-label="回治療紀錄"
            />
            {`${c.client_name} 的治療紀錄`}
            <Tag>{c.clinic_name}</Tag>
          </Space>
        }
        extra={
          <Button icon={<UserOutlined />} onClick={() => navigate(`/clients/${c.client_id}`)}>
            客戶資料
          </Button>
        }
      >
        <Descriptions column={{ xs: 1, md: 4 }}>
          <Descriptions.Item label="病歷號">{c.client_id}</Descriptions.Item>
          <Descriptions.Item label="性別">{SEX_LABEL[c.sex]}</Descriptions.Item>
          <Descriptions.Item label="年齡">{dayjs().diff(c.birth_on, 'year')} 歲</Descriptions.Item>
          <Descriptions.Item label="初診日">{dayjs(c.first_visit_on).format('YYYY/MM/DD')}</Descriptions.Item>
        </Descriptions>
      </Card>

      <Card
        title={
          <Space>
            完課紀錄
            {records.data && (
              <Typography.Text type="secondary" style={{ fontWeight: 'normal' }}>
                共 {rows.length} 堂{missing > 0 ? `，${missing} 堂未填寫` : ''}
              </Typography.Text>
            )}
          </Space>
        }
        extra={
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: '全部' },
              { value: 'missing', label: `未填寫（${missing}）` },
            ]}
          />
        }
      >
        {records.isError && <Alert type="error" showIcon title={records.error.message} />}
        {records.isLoading && <Spin />}
        {records.data && shown.length === 0 && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={filter === 'missing' ? '每一堂都已填寫治療紀錄' : '還沒有完課的療程'}
          />
        )}
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          {shown.map((b) => (
            <Card
              key={b.booking_id}
              type="inner"
              title={
                <Space wrap>
                  {formatRange(b.started_at, b.ended_at)}
                  <Typography.Text type="secondary" style={{ fontWeight: 'normal' }}>
                    {b.employee_name}・{b.list_name}
                    {b.clinic_id !== c.clinic_visit ? `（${b.clinic_name}）` : ''}
                  </Typography.Text>
                </Space>
              }
              extra={b.therapy_record ? <Tag color="green">已填寫</Tag> : <Tag color="orange">未填寫</Tag>}
            >
              <TherapyRecord booking={b} collapsible />
            </Card>
          ))}
        </Space>
      </Card>
    </Space>
  )
}
