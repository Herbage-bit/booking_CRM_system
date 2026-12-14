/**
 * 治療紀錄的格式：usp_save_therapy_record 每次附加一段，開頭一行是 [yyyy-mm-dd hh:mi 操作者]。
 */

/** SP 加的每段開頭，例如 [2026-12-07 10:30 Mia] */
export const RECORD_HEADER = /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2} .+\]$/

export interface RecordSegment {
  /** 開頭那一行（不含中括號）；SP 之前寫入、沒有開頭的內容為 null */
  header: string | null
  body: string
}

/** 拆成一段一段（舊到新） */
export function splitRecord(record: string): RecordSegment[] {
  const segments: RecordSegment[] = []
  for (const line of record.split('\n')) {
    if (RECORD_HEADER.test(line)) {
      segments.push({ header: line.slice(1, -1), body: '' })
    } else if (segments.length === 0) {
      segments.push({ header: null, body: line })
    } else {
      const last = segments[segments.length - 1]
      last.body = last.body ? `${last.body}\n${line}` : line
    }
  }
  return segments.map((s) => ({ ...s, body: s.body.trim() }))
}
