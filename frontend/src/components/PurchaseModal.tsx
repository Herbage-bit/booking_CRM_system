/** 購買療程（usp_purchase_course）：只列還在販售的療程。打開時才掛載。 */

import { App, Descriptions, Modal, Select } from 'antd'
import { useState } from 'react'
import { errorMessage } from '../api/client'
import { usePurchaseCourse, useTherapies } from '../api/queries'
import type { Client } from '../api/types'
import { formatMoney } from '../lib/labels'

interface Props {
  client: Client
  onClose: () => void
}

export default function PurchaseModal({ client, onClose }: Props) {
  const { message } = App.useApp()
  const therapies = useTherapies(true)
  const purchase = usePurchaseCourse(client.client_id)
  const [listId, setListId] = useState<number>()
  const selected = therapies.data?.find((t) => t.list_id === listId)

  const handleOk = async () => {
    if (listId === undefined) return
    try {
      await purchase.mutateAsync(listId)
      message.success(`已購買「${selected?.list_name}」`)
      onClose()
    } catch (error) {
      message.error(errorMessage(error))
    }
  }

  return (
    <Modal
      open
      title={`購買療程：${client.client_name}`}
      okText="確認購買"
      okButtonProps={{ disabled: listId === undefined }}
      confirmLoading={purchase.isPending}
      onOk={handleOk}
      onCancel={onClose}
      destroyOnHidden
    >
      <Select
        style={{ width: '100%', marginBottom: 16 }}
        placeholder="選擇療程"
        loading={therapies.isLoading}
        value={listId}
        onChange={setListId}
        options={(therapies.data ?? []).map((t) => ({
          value: t.list_id,
          label: `${t.list_name}（${t.session_count} 堂・$${formatMoney(t.price)}）`,
        }))}
      />
      {selected && (
        <Descriptions size="small" column={1} bordered>
          <Descriptions.Item label="堂數">{selected.session_count} 堂</Descriptions.Item>
          <Descriptions.Item label="價格">${formatMoney(selected.price)}</Descriptions.Item>
          <Descriptions.Item label="單堂價">${formatMoney(selected.price / selected.session_count)}</Descriptions.Item>
        </Descriptions>
      )}
    </Modal>
  )
}
