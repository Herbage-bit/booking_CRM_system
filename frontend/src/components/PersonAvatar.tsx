/**
 * 姓名前的圓形頭像（取姓名第一個字）。顏色由呼叫端決定：
 * 治療師用 therapistColor（和預約排程的顏色一致），其他人用 personColor 依編號取色。
 */

import { Avatar } from 'antd'
import type { CSSProperties, ReactNode } from 'react'

interface Props {
  name: string
  color: string
  size?: number
  /** 姓名下面的小字（例如帳號） */
  sub?: ReactNode
  /** 只顯示頭像、不顯示姓名 */
  avatarOnly?: boolean
}

export default function PersonAvatar({ name, color, size = 32, sub, avatarOnly }: Props) {
  const avatar = (
    <Avatar size={size} className="person-avatar" style={{ '--ac': color, fontSize: size * 0.45 } as CSSProperties}>
      {name.slice(0, 1)}
    </Avatar>
  )
  if (avatarOnly) return avatar
  return (
    <span className="person">
      {avatar}
      <span className="person-text">
        <strong>{name}</strong>
        {sub && <span className="person-sub">{sub}</span>}
      </span>
    </span>
  )
}
