/**
 * 購買療程（usp_purchase_course）：只列還在販售的療程。打開時才掛載。
 * 從客戶頁打開時帶入 client；從療程管理打開時不帶，先在這間分院搜尋客戶。
 */

import { App, Descriptions, Form, Modal, Select } from 'antd'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { usePurchaseCourse, useTherapies } from '../api/queries'
import type { Client, Purchase } from '../api/types'
import { formatMoney } from '../lib/labels'
import ClientSelect from './ClientSelect'

interface Props {
  /** 沒給 = 在對話框裡選客戶 */
  client?: Client
  /** 選客戶時只搜尋這間分院 */
  clinicId: number
  onClose: () => void
  onPurchased?: (purchase: Purchase) => void
}

export default function PurchaseModal({ client, clinicId, onClose, onPurchased }: Props) {
  const { message } = App.useApp()
  const therapies = useTherapies(true)
  const purchase = usePurchaseCourse()
  const [picked, setPicked] = useState<Client | undefined>(client)
  const [listId, setListId] = useState<number>()
  const selected = therapies.data?.find((t) => t.list_id === listId)

  const handleOk = async () => {
    if (!picked || listId === undefined) return
    try {
      const result = await purchase.mutateAsync({ clientId: picked.client_id, purchasedListId: listId })
      message.success(`已為 ${picked.client_name} 購買「${selected?.list_name}」`)
      onPurchased?.(result)
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  return (
    <Modal
      open
      title={client ? `購買療程：${client.client_name}` : '購買療程'}
      okText="確認購買"
      okButtonProps={{ disabled: !picked || listId === undefined }}
      confirmLoading={purchase.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
    >
      <Form layout="vertical" requiredMark={false}>
        {!client && (
          <Form.Item label="客戶">
            <ClientSelect clinicId={clinicId} value={picked?.client_id} onChange={(_, c) => setPicked(c)} />
          </Form.Item>
        )}
        <Form.Item label="療程">
          <Select
            placeholder="選擇療程"
            loading={therapies.isLoading}
            value={listId}
            onChange={setListId}
            options={(therapies.data ?? []).map((t) => ({
              value: t.list_id,
              label: `${t.list_name}（${t.session_count} 堂・$${formatMoney(t.price)}）`,
            }))}
          />
        </Form.Item>
      </Form>
      {selected && (
        <Descriptions column={1} bordered>
          <Descriptions.Item label="堂數">{selected.session_count} 堂</Descriptions.Item>
          <Descriptions.Item label="價格">${formatMoney(selected.price)}</Descriptions.Item>
          <Descriptions.Item label="單堂價">${formatMoney(selected.price / selected.session_count)}</Descriptions.Item>
        </Descriptions>
      )}
    </Modal>
  )
}
