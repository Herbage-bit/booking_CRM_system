/**
 * 一堂完課的治療紀錄（usp_save_therapy_record），預約詳情抽屜與治療紀錄頁共用。
 * 上方唯讀顯示目前的完整紀錄，下方只寫這次要補的內容；存檔後接在原本的後面，不覆蓋，
 * 每段開頭由 SP 標上 [yyyy-mm-dd hh:mi 操作者]。
 */

import { EditOutlined } from '@ant-design/icons'
import { App, Button, Empty, Input, Space, Typography } from 'antd'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { useAddTherapyRecord } from '../api/queries'
import type { Booking } from '../api/types'

/** SP 加的每段開頭，例如 [2026-12-07 10:30 Mia] */
const HEADER = /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2} .+\]$/

interface Props {
  booking: Booking
  /** 列表裡一次顯示很多堂：輸入框先收起來，按「寫紀錄 / 補充紀錄」才打開 */
  collapsible?: boolean
  /** 存檔成功後呼叫（新增治療紀錄的 Modal 用來關閉自己） */
  onSaved?: () => void
}

export default function TherapyRecord({ booking, collapsible = false, onSaved }: Props) {
  const { message } = App.useApp()
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(!collapsible)
  const add = useAddTherapyRecord(booking.booking_id)
  const record = booking.therapy_record ?? ''

  const close = () => {
    setDraft('')
    if (collapsible) setEditing(false)
  }

  const handleSave = async () => {
    try {
      await add.mutateAsync(draft)
      close()
      message.success('已寫入治療紀錄')
      onSaved?.()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  let content
  if (record) {
    content = <RecordText record={record} />
  } else if (collapsible) {
    content = <Typography.Text type="secondary">尚未填寫治療紀錄</Typography.Text>
  } else {
    content = <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未填寫治療紀錄" style={{ margin: 0 }} />
  }

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      {content}

      {editing ? (
        <>
          <Input.TextArea
            autoFocus={collapsible}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={record ? '要補充的內容，會接在上面的紀錄後面' : '主訴、評估、治療內容、居家運動建議…'}
            autoSize={{ minRows: 3, maxRows: 8 }}
            maxLength={2000}
            showCount
          />
          <Typography.Text type="secondary" style={{ fontSize: '0.85em' }}>
            存檔後不能修改或刪除，只能再補充；每段會自動標上時間與操作者。整份紀錄最多 2000 字。
          </Typography.Text>
          <Space>
            <Button type="primary" disabled={!draft.trim()} loading={add.isPending} onClick={handleSave}>
              {record ? '補充紀錄' : '寫入紀錄'}
            </Button>
            {collapsible && <Button onClick={close}>取消</Button>}
          </Space>
        </>
      ) : (
        <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
          {record ? '補充紀錄' : '寫紀錄'}
        </Button>
      )}
    </Space>
  )
}

/** 完整紀錄：每段開頭用灰色小字 */
function RecordText({ record }: { record: string }) {
  return (
    <div
      style={{
        maxHeight: 320,
        overflowY: 'auto',
        padding: '8px 12px',
        border: '1px solid #f0f0f0',
        borderRadius: 6,
        background: '#fafafa',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      }}
    >
      {record.split('\n').map((line, i) =>
        HEADER.test(line) ? (
          // 相對字級：放大版面（LargeUI）裡也跟著放大
          <Typography.Text key={i} type="secondary" strong style={{ display: 'block', fontSize: '0.85em' }}>
            {line}
          </Typography.Text>
        ) : (
          <div key={i}>{line || ' '}</div>
        ),
      )}
    </div>
  )
}
