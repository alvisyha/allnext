import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarDays,
  endOfWeek,
  format,
  isValid,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subYears,
} from 'date-fns'
import type { SupabaseClient } from '@supabase/supabase-js'

export interface Transaction {
  id: string
  user_id?: string
  type: 'income' | 'expense'
  amount: number | string
  category: string
  description?: string | null
  date: string
  created_at?: string
}

export type DateRangePreset = '7d' | '30d' | '3m' | '6m' | '1y' | 'all' | 'custom'

export interface DateRange {
  start: string // yyyy-MM-dd
  end: string // yyyy-MM-dd
}

export interface ChartBucket {
  date: string // X-axis label
  rangeLabel: string // Tooltip header label
  pemasukan: number
  pengeluaran: number
}

export const DATE_RANGE_PRESETS: { value: DateRangePreset; label: string; shortLabel: string }[] = [
  { value: '7d', label: '7 Hari Terakhir', shortLabel: '7 Hari' },
  { value: '30d', label: '30 Hari Terakhir', shortLabel: '30 Hari' },
  { value: '3m', label: '3 Bulan Terakhir', shortLabel: '3 Bulan' },
  { value: '6m', label: '6 Bulan Terakhir', shortLabel: '6 Bulan' },
  { value: '1y', label: '1 Tahun Terakhir', shortLabel: '1 Tahun' },
  { value: 'all', label: 'Semua Waktu', shortLabel: 'Semua' },
  { value: 'custom', label: 'Rentang Kustom', shortLabel: 'Kustom' },
]

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TX_PAGE_SIZE = 1000
const TX_RETRY_DELAYS_MS = [400, 1000]

export function isTransientFetchError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { message?: unknown; code?: unknown; details?: unknown }
  // Do not retry explicit PostgREST / Postgres errors (e.g. RLS, syntax, missing column)
  if (typeof e.code === 'string' && e.code.length > 0) return false
  const text = `${String(e.message ?? '')} ${String(e.details ?? '')}`.toLowerCase()
  return (
    text.includes('failed to fetch') ||
    text.includes('fetch failed') ||
    text.includes('networkerror') ||
    text.includes('load failed') ||
    text.includes('network request failed')
  )
}

/** Extract local YYYY-MM-DD from a DATE or ISO timestamp string without UTC shift. */
export function normalizeTxDate(raw?: string | null): string {
  if (!raw) return ''
  const head = raw.slice(0, 10)
  return ISO_DATE_RE.test(head) ? head : ''
}

export function validateCustomRange(range: DateRange): string | null {
  if (!range.start || !range.end) {
    return 'Pilih tanggal mulai dan tanggal akhir.'
  }
  const start = parseISO(range.start)
  const end = parseISO(range.end)
  if (!ISO_DATE_RE.test(range.start) || !ISO_DATE_RE.test(range.end) || !isValid(start) || !isValid(end)) {
    return 'Format tanggal tidak valid.'
  }
  if (range.start > range.end) {
    return 'Tanggal mulai tidak boleh setelah tanggal akhir.'
  }
  return null
}

/**
 * Resolve a preset into inclusive [start, end] YYYY-MM-DD bounds.
 * Returns null for unbounded 'all' or when a custom range is invalid.
 */
export function resolveDateRange(
  preset: DateRangePreset,
  customRange: DateRange,
  today: Date = new Date()
): DateRange | null {
  const endStr = format(today, 'yyyy-MM-dd')
  switch (preset) {
    case '7d':
      return { start: format(subDays(today, 6), 'yyyy-MM-dd'), end: endStr }
    case '30d':
      return { start: format(subDays(today, 29), 'yyyy-MM-dd'), end: endStr }
    case '3m':
      return { start: format(subMonths(today, 3), 'yyyy-MM-dd'), end: endStr }
    case '6m':
      return { start: format(subMonths(today, 6), 'yyyy-MM-dd'), end: endStr }
    case '1y':
      return { start: format(subYears(today, 1), 'yyyy-MM-dd'), end: endStr }
    case 'custom':
      return validateCustomRange(customRange) ? null : customRange
    case 'all':
    default:
      return null
  }
}

export function getDateRangeLabel(preset: DateRangePreset, range: DateRange | null): string {
  if (preset === 'all') return 'Semua Waktu'
  if (preset === 'custom') {
    if (!range) return 'Rentang Kustom'
    return `${format(parseISO(range.start), 'dd MMM yyyy')} – ${format(parseISO(range.end), 'dd MMM yyyy')}`
  }
  return DATE_RANGE_PRESETS.find((p) => p.value === preset)?.label ?? 'Semua Waktu'
}

export function filterTransactionsByRange<T extends { date?: string | null }>(
  transactions: T[],
  range: DateRange | null,
  preset: DateRangePreset = 'all'
): T[] {
  if (preset === 'all') return transactions
  if (!range) return []
  return transactions.filter((t) => {
    const d = normalizeTxDate(t.date)
    return d !== '' && d >= range.start && d <= range.end
  })
}

export function getChartGranularity(totalDays: number): 'day' | 'week' | 'month' {
  if (totalDays <= 31) return 'day'
  if (totalDays <= 180) return 'week'
  return 'month'
}

/**
 * Aggregate transactions into continuous day/week/month buckets covering [start, end].
 * When preset is 'all' (range is null), spans earliest tx date through max(today, latest tx date).
 * Every transaction within the resolved bounds falls into exactly one bucket.
 */
export function buildCashflowChartData(
  transactions: Transaction[],
  range: DateRange | null,
  preset: DateRangePreset,
  today: Date = new Date()
): ChartBucket[] {
  if (preset === 'custom' && !range) return []

  const todayStr = format(today, 'yyyy-MM-dd')
  let startStr: string
  let endStr: string

  if (range) {
    if (range.start > range.end) return []
    startStr = range.start
    endStr = range.end
  } else {
    let minDate = ''
    let maxDate = todayStr
    for (const tx of transactions) {
      const d = normalizeTxDate(tx.date)
      if (!d) continue
      if (!minDate || d < minDate) minDate = d
      if (d > maxDate) maxDate = d
    }
    startStr = minDate || format(subDays(today, 6), 'yyyy-MM-dd')
    endStr = maxDate
  }

  const startDate = parseISO(startStr)
  const endDate = parseISO(endStr)
  if (!isValid(startDate) || !isValid(endDate) || startDate > endDate) return []

  const totalDays = differenceInCalendarDays(endDate, startDate) + 1
  const granularity = getChartGranularity(totalDays)

  const buckets = new Map<string, ChartBucket>()

  if (granularity === 'day') {
    for (let d = startDate; d <= endDate; d = addDays(d, 1)) {
      const key = format(d, 'yyyy-MM-dd')
      buckets.set(key, {
        date: format(d, 'dd MMM'),
        rangeLabel: format(d, 'dd MMM yyyy'),
        pemasukan: 0,
        pengeluaran: 0,
      })
    }
  } else if (granularity === 'week') {
    for (
      let w = startOfWeek(startDate, { weekStartsOn: 1 });
      w <= endDate;
      w = addWeeks(w, 1)
    ) {
      const key = format(w, 'yyyy-MM-dd')
      const clippedStart = w < startDate ? startDate : w
      const wEnd = endOfWeek(w, { weekStartsOn: 1 })
      const clippedEnd = wEnd > endDate ? endDate : wEnd
      buckets.set(key, {
        date: format(clippedStart, 'dd MMM'),
        rangeLabel: `${format(clippedStart, 'dd MMM')} – ${format(clippedEnd, 'dd MMM yyyy')}`,
        pemasukan: 0,
        pengeluaran: 0,
      })
    }
  } else {
    for (let m = startOfMonth(startDate); m <= endDate; m = addMonths(m, 1)) {
      const key = format(m, 'yyyy-MM')
      buckets.set(key, {
        date: format(m, 'MMM yy'),
        rangeLabel: format(m, 'MMMM yyyy'),
        pemasukan: 0,
        pengeluaran: 0,
      })
    }
  }

  for (const tx of transactions) {
    const d = normalizeTxDate(tx.date)
    if (!d || d < startStr || d > endStr) continue

    let key: string
    if (granularity === 'day') {
      key = d
    } else if (granularity === 'week') {
      key = format(startOfWeek(parseISO(d), { weekStartsOn: 1 }), 'yyyy-MM-dd')
    } else {
      key = d.slice(0, 7)
    }

    const bucket = buckets.get(key)
    if (!bucket) continue

    const amount = Number(tx.amount) || 0
    if (tx.type === 'income') {
      bucket.pemasukan += amount
    } else if (tx.type === 'expense') {
      bucket.pengeluaran += amount
    }
  }

  return Array.from(buckets.values())
}

export function formatRupiah(val: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(val)
}

export function formatCompactRupiah(val: number): string {
  const abs = Math.abs(val)
  const sign = val < 0 ? '-' : ''
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}jt`
  if (abs >= 1_000) return `${sign}Rp ${Math.round(abs / 1_000)}rb`
  return `${sign}Rp ${abs}`
}

/**
 * Fetch every historical transaction for a user across PostgREST 1,000-row pages
 * so older records are never silently truncated. Retries transient network/DNS
 * errors per page before failing.
 */
export async function fetchAllTransactions(
  supabase: SupabaseClient,
  userId: string
): Promise<Transaction[]> {
  const allRows: Transaction[] = []
  let from = 0

  while (true) {
    let data: Transaction[] | null = null
    let lastError: unknown = null

    for (let attempt = 0; attempt <= TX_RETRY_DELAYS_MS.length; attempt++) {
      const res = await supabase
        .from('transactions')
        .select('*')
        .eq('user_id', userId)
        .order('date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + TX_PAGE_SIZE - 1)

      if (!res.error) {
        data = (res.data as Transaction[] | null) ?? []
        lastError = null
        break
      }

      lastError = res.error
      if (!isTransientFetchError(res.error) || attempt === TX_RETRY_DELAYS_MS.length) {
        throw res.error
      }

      await new Promise((resolve) => setTimeout(resolve, TX_RETRY_DELAYS_MS[attempt]))
    }

    if (lastError) throw lastError
    if (!data || data.length === 0) break

    allRows.push(...data)
    if (data.length < TX_PAGE_SIZE) break
    from += TX_PAGE_SIZE
  }

  return allRows
}

