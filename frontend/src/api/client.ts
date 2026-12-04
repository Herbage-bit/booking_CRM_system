/** 呼叫後端 API。錯誤一律轉成 ApiError，message 是後端給的中文訊息，可以直接顯示。 */

const OPERATOR_KEY = 'crm.operatorId'

export class ApiError extends Error {
  readonly status: number
  readonly code: number

  constructor(status: number, code: number, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function getStoredOperatorId(): number | null {
  const value = localStorage.getItem(OPERATOR_KEY)
  return value ? Number(value) : null
}

export function storeOperatorId(id: number): void {
  localStorage.setItem(OPERATOR_KEY, String(id))
}

type QueryValue = string | number | boolean | null | undefined | (string | number)[]

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT'
  query?: Record<string, QueryValue>
  body?: unknown
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === null || value === undefined) continue
    if (Array.isArray(value)) value.forEach((v) => params.append(key, String(v)))
    else params.append(key, String(value))
  }
  const qs = params.toString()
  return `/api${path}${qs ? `?${qs}` : ''}`
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {}
  // 開發模式：目前操作者（登入功能完成後改成 JWT）
  const operatorId = getStoredOperatorId()
  if (operatorId !== null) headers['X-Dev-Employee-Id'] = String(operatorId)
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  let response: Response
  try {
    response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch {
    throw new ApiError(0, 0, '無法連線到伺服器')
  }

  if (!response.ok) {
    let code = response.status
    let message = `請求失敗（${response.status}）`
    try {
      const data = await response.json()
      code = data.code ?? code
      message = data.message ?? message
    } catch {
      // 回應不是 JSON（例如代理找不到後端），用預設訊息
    }
    throw new ApiError(response.status, code, message)
  }
  return (await response.json()) as T
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '發生未知錯誤'
}
