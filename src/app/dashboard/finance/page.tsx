'use client'

import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { DateRangeFilter } from '@/components/finance/DateRangeFilter'
import { WalletSummary } from '@/components/finance/WalletSummary'
import { TransactionModal } from '@/components/finance/TransactionModal'
import {
  type DateRange,
  type DateRangePreset,
  type Transaction,
  type TransactionType,
  type Wallet,
  TRANSFER_CATEGORY,
  TX_CATEGORIES,
  buildCashflowChartData,
  computeWalletSummary,
  fetchAllTransactions,
  fetchWallets,
  filterRegularCashflowTransactions,
  filterTransactionsByAccount,
  filterTransactionsByRange,
  formatCompactRupiah,
  formatRupiah,
  getDateRangeLabel,
  resolveDateRange,
  updateWalletOpeningBalance,
} from '@/lib/finance'
import {
  Plus,
  Trash2,
  DollarSign,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  PieChart as PieIcon,
  RotateCcw
} from 'lucide-react'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts'
import { format, parseISO } from 'date-fns'

export default function FinancePage() {
  const supabase = createClient()
  const [user, setUser] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  // Data states
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [wallets, setWallets] = useState<Wallet[]>([])
  const [walletSchemaReady, setWalletSchemaReady] = useState(true)

  // Filter states
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [accountFilter, setAccountFilter] = useState<string>('all')
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('all')
  const [customRange, setCustomRange] = useState<DateRange>({ start: '', end: '' })

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isOpeningModalOpen, setIsOpeningModalOpen] = useState(false)
  const [openingDrafts, setOpeningDrafts] = useState<Record<string, string>>({})
  const [openingSaving, setOpeningSaving] = useState(false)
  const [openingError, setOpeningError] = useState<string | null>(null)
  const [isResetModalOpen, setIsResetModalOpen] = useState(false)
  const [resetConfirmText, setResetConfirmText] = useState('')
  const [resetLoading, setResetLoading] = useState(false)

  // Soft minimalist colors for spending charts
  const COLORS = ['#6c63ff', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899']

  const fetchFinanceData = useCallback(async (userId: string) => {
    try {
      setLoading(true)
      setFetchError(null)
      const [txData, walletRes] = await Promise.all([
        fetchAllTransactions(supabase, userId),
        fetchWallets(supabase, userId),
      ])
      setTransactions(txData)
      setWallets(walletRes.wallets)
      setWalletSchemaReady(walletRes.schemaReady)
    } catch (err) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || ''
      console.warn('Failed to fetch finance data:', msg || err)
      setFetchError('Gagal terhubung ke Supabase. Data historis Anda tetap aman — silakan coba lagi.')
    } finally {
      setLoading(false)
    }
  }, [supabase])

  useEffect(() => {
    const init = async () => {
      try {
        const { data: { user }, error } = await supabase.auth.getUser()
        if (error) throw error
        if (user) {
          setUser(user)
          await fetchFinanceData(user.id)
        } else {
          setLoading(false)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || ''
        console.warn('Failed to initialize finance session:', msg || err)
        setFetchError('Gagal memeriksa sesi Supabase. Periksa koneksi internet Anda lalu coba lagi.')
        setLoading(false)
      }
    }
    init()
  }, [supabase, fetchFinanceData])

  const openOpeningBalanceModal = () => {
    const drafts: Record<string, string> = {}
    wallets.forEach((w) => {
      drafts[w.id] = String(Number(w.opening_balance) || 0)
    })
    setOpeningDrafts(drafts)
    setOpeningError(null)
    setIsOpeningModalOpen(true)
  }

  const handleSaveOpeningBalances = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    setOpeningError(null)

    const parsed: { id: string; value: number }[] = []
    for (const w of wallets) {
      const raw = openingDrafts[w.id] ?? '0'
      const num = Number(raw)
      if (!Number.isFinite(num)) {
        setOpeningError(`Saldo awal untuk ${w.name} harus berupa angka yang valid.`)
        return
      }
      parsed.push({ id: w.id, value: Math.round(num) })
    }

    try {
      setOpeningSaving(true)
      for (const item of parsed) {
        await updateWalletOpeningBalance(supabase, user.id, item.id, item.value)
      }
      setIsOpeningModalOpen(false)
      await fetchFinanceData(user.id)
    } catch (err) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || ''
      setOpeningError(msg || 'Gagal menyimpan saldo awal. Silakan coba lagi.')
    } finally {
      setOpeningSaving(false)
    }
  }

  const handleDeleteTransaction = async (txId: string) => {
    if (!user) return
    if (!confirm('Hapus pencatatan transaksi ini?')) return
    try {
      setTransactions(prev => prev.filter(t => t.id !== txId))
      const { error } = await supabase.from('transactions').delete().eq('id', txId)
      if (error) throw error
      fetchFinanceData(user.id)
    } catch {
      alert('Gagal menghapus transaksi')
    }
  }

  const handleResetAll = async () => {
    if (!user) return
    // Accept "reset" or the user's email as confirmation
    const valid = resetConfirmText === 'reset' || resetConfirmText === user.email
    if (!valid) return
    try {
      setResetLoading(true)
      const { error } = await supabase.from('transactions').delete().eq('user_id', user.id)
      if (error) throw error
      setTransactions([])
      setIsResetModalOpen(false)
      setResetConfirmText('')
    } catch (err) {
      alert('Gagal mereset transaksi. Silakan coba lagi.')
    } finally {
      setResetLoading(false)
    }
  }

  // --- WALLETS, DATE RANGE & STATS CALCULATIONS ---
  const walletMap = useMemo(() => {
    const map = new Map<string, Wallet>()
    wallets.forEach((w) => map.set(w.id, w))
    return map
  }, [wallets])

  const walletSummary = useMemo(
    () => computeWalletSummary(wallets, transactions),
    [wallets, transactions]
  )

  const activeRange = useMemo(
    () => resolveDateRange(rangePreset, customRange),
    [rangePreset, customRange]
  )
  const rangeLabel = useMemo(
    () => getDateRangeLabel(rangePreset, activeRange),
    [rangePreset, activeRange]
  )
  const rangeTransactions = useMemo(
    () => filterTransactionsByRange(transactions, activeRange, rangePreset),
    [transactions, activeRange, rangePreset]
  )
  const scopedTransactions = useMemo(
    () => filterTransactionsByAccount(rangeTransactions, accountFilter),
    [rangeTransactions, accountFilter]
  )
  const regularCashflowTransactions = useMemo(
    () => filterRegularCashflowTransactions(scopedTransactions, wallets),
    [scopedTransactions, wallets]
  )
  const accountAllTransactions = useMemo(
    () => filterTransactionsByAccount(transactions, accountFilter),
    [transactions, accountFilter]
  )
  const selectedWalletName =
    accountFilter === 'all'
      ? null
      : accountFilter === 'unassigned'
      ? 'Tanpa Akun'
      : walletMap.get(accountFilter)?.name ?? null

  // Regular cashflow excludes internal transfers and RDP investment activity.
  const incomeTotal = useMemo(
    () => regularCashflowTransactions.filter(t => t.type === 'income').reduce((acc, curr) => acc + Number(curr.amount), 0),
    [regularCashflowTransactions]
  )
  const expenseTotal = useMemo(
    () => regularCashflowTransactions.filter(t => t.type === 'expense').reduce((acc, curr) => acc + Number(curr.amount), 0),
    [regularCashflowTransactions]
  )
  const periodNet = incomeTotal - expenseTotal

  // Filtered transactions list
  const filteredTransactions = useMemo(() => {
    return scopedTransactions.filter(t => {
      const isMatch = typeFilter === 'all' || t.type === typeFilter
      const isCatMatch = categoryFilter === 'all' || t.category === categoryFilter
      return isMatch && isCatMatch
    })
  }, [scopedTransactions, typeFilter, categoryFilter])

  // Category breakdown for Pie Chart (expenses only — transfers excluded)
  const categoryBreakdown = useMemo(() => {
    const categoryTotals: { [key: string]: number } = {}
    regularCashflowTransactions.forEach(tx => {
      if (tx.type !== 'expense') return
      categoryTotals[tx.category] = (categoryTotals[tx.category] || 0) + Number(tx.amount)
    })
    return Object.keys(categoryTotals).map(catName => ({
      name: catName,
      value: categoryTotals[catName]
    }))
  }, [regularCashflowTransactions])

  // Cashflow Chart Data (daily / weekly / monthly buckets — transfers excluded)
  const chartData = useMemo(
    () => buildCashflowChartData(filterRegularCashflowTransactions(accountAllTransactions, wallets), activeRange, rangePreset),
    [accountAllTransactions, wallets, activeRange, rangePreset]
  )

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-left">
          <h2 className="text-xl font-bold text-brand-primary tracking-tight">Manajemen Finansial</h2>
          <p className="text-sm text-brand-muted mt-1">Pantau arus kas harian Anda, kelola pengeluaran, dan catat pemasukan Anda secara praktis.</p>
        </div>
        <div className="flex items-center gap-2 self-end sm:self-start">
          {transactions.length > 0 && (
            <Button
              onClick={() => setIsResetModalOpen(true)}
              variant="outline"
              size="sm"
              className="cursor-pointer text-brand-danger border-red-200 hover:bg-red-50"
            >
              <RotateCcw size={14} className="mr-1.5" /> Reset
            </Button>
          )}
          <Button onClick={() => setIsModalOpen(true)} size="sm" className="cursor-pointer">
            <Plus size={16} className="mr-1.5" /> Catat Transaksi
          </Button>
        </div>
      </div>

      {fetchError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
          <p className="text-xs text-brand-danger font-medium">{fetchError}</p>
          <Button
            size="sm"
            variant="outline"
            className="cursor-pointer border-red-200 text-brand-danger hover:bg-red-100/60 shrink-0 self-start sm:self-auto"
            onClick={() => {
              if (user) {
                fetchFinanceData(user.id)
              } else {
                window.location.reload()
              }
            }}
          >
            Coba Lagi
          </Button>
        </div>
      )}

      {loading ? (
        <div className="min-h-[50vh] flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-brand-primary" />
        </div>
      ) : (
        <>
          {/* Multi-Account Wallet Summary (BRI, BNI, RDP) */}
          <WalletSummary
            summary={walletSummary}
            schemaReady={walletSchemaReady}
            selectedAccountId={accountFilter}
            onSelectAccount={(next) => setAccountFilter(next)}
            onEditOpeningBalances={openOpeningBalanceModal}
          />

          {/* Date Range Filter Bar */}
          <Card className="p-4 border-brand-border bg-white flex flex-col md:flex-row md:items-center justify-between gap-3">
            <DateRangeFilter
              preset={rangePreset}
              onPresetChange={setRangePreset}
              customRange={customRange}
              onCustomRangeChange={setCustomRange}
            />
            <span className="text-[11px] text-brand-muted text-left md:text-right shrink-0">
              Menampilkan <strong className="text-brand-primary">{scopedTransactions.length}</strong> dari{' '}
              <strong className="text-brand-primary">{transactions.length}</strong> transaksi tersimpan
              {selectedWalletName ? ` · Akun: ${selectedWalletName}` : ''}
            </span>
          </Card>

          {/* Summary Cards (Income & Expense exclude internal transfers) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Period Net Cashflow */}
            <Card className="p-6 border-brand-border bg-white flex items-center justify-between hover:shadow-xs transition-shadow">
              <div className="flex flex-col text-left">
                <span className="text-[10px] uppercase font-bold text-brand-muted tracking-wider">Arus Kas Bersih</span>
                <span className={`text-2xl font-bold mt-1 ${periodNet < 0 ? 'text-brand-danger' : 'text-brand-primary'}`}>
                  {formatRupiah(periodNet)}
                </span>
                <span className="text-[10px] text-brand-muted mt-1">{rangeLabel} · Tanpa transfer & investasi RDP</span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-500">
                <DollarSign size={18} />
              </div>
            </Card>

            {/* Income */}
            <Card className="p-6 border-brand-border bg-white flex items-center justify-between hover:shadow-xs transition-shadow">
              <div className="flex flex-col text-left">
                <span className="text-[10px] uppercase font-bold text-brand-muted tracking-wider">Total Pemasukan</span>
                <span className="text-xl font-bold text-brand-success mt-1">{formatRupiah(incomeTotal)}</span>
                <span className="text-[10px] text-brand-muted mt-1">{rangeLabel} · Tanpa transfer & investasi RDP</span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-brand-success">
                <ArrowDownLeft size={18} />
              </div>
            </Card>

            {/* Expense */}
            <Card className="p-6 border-brand-border bg-white flex items-center justify-between hover:shadow-xs transition-shadow">
              <div className="flex flex-col text-left">
                <span className="text-[10px] uppercase font-bold text-brand-muted tracking-wider">Total Pengeluaran</span>
                <span className="text-xl font-bold text-brand-danger mt-1">{formatRupiah(expenseTotal)}</span>
                <span className="text-[10px] text-brand-muted mt-1">{rangeLabel} · Tanpa transfer & investasi RDP</span>
              </div>
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-100 flex items-center justify-center text-brand-danger">
                <ArrowUpRight size={18} />
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Column: Transaction logs history (2 cols) */}
            <div className="lg:col-span-2 flex flex-col gap-4">
              <Card className="p-6 flex flex-col h-full">
                {/* Header list of transactions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-brand-border mb-4">
                  <h3 className="font-bold text-base text-brand-primary flex items-center gap-2">
                    <DollarSign size={18} className="text-brand-secondary" />
                    Riwayat Transaksi
                  </h3>

                  {/* Filter tools bar */}
                  <div className="flex flex-wrap items-center gap-2 self-start">
                    {walletSchemaReady && wallets.length > 0 && (
                      <Select
                        value={accountFilter}
                        onChange={(e) => setAccountFilter(e.target.value)}
                        options={[
                          { value: 'all', label: 'Semua Akun' },
                          ...wallets.map(w => ({ value: w.id, label: w.name })),
                          ...(walletSummary.unassignedCount > 0
                            ? [{ value: 'unassigned', label: 'Tanpa Akun' }]
                            : [])
                        ]}
                        className="py-1 px-3 text-xs w-[125px]"
                      />
                    )}
                    <Select
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value as 'all' | TransactionType)}
                      options={[
                        { value: 'all', label: 'Semua Transaksi' },
                        { value: 'income', label: 'Pemasukan' },
                        { value: 'expense', label: 'Pengeluaran' },
                        { value: 'transfer', label: 'Transfer Internal' }
                      ]}
                      className="py-1 px-3 text-xs w-[145px]"
                    />
                    <Select
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      options={[
                        { value: 'all', label: 'Semua Kategori' },
                        ...TX_CATEGORIES.income.map(i => ({ value: i.value, label: i.label })),
                        ...TX_CATEGORIES.expense.map(e => ({ value: e.value, label: e.label })),
                        { value: TRANSFER_CATEGORY, label: TRANSFER_CATEGORY }
                      ]}
                      className="py-1 px-3 text-xs w-[145px]"
                    />
                  </div>
                </div>

                {/* Table or logs list — grouped by date */}
                {filteredTransactions.length === 0 ? (
                  <div className="py-16 flex flex-col items-center justify-center text-center">
                    <span className="text-3xl mb-2">💸</span>
                    <p className="text-sm text-brand-muted">
                      {rangePreset === 'custom' && !activeRange
                        ? 'Pilih rentang tanggal yang valid untuk melihat riwayat transaksi.'
                        : 'Belum ada catatan keuangan yang cocok pada rentang waktu ini.'}
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col overflow-y-auto max-h-[520px]">
                    {(() => {
                      // Group transactions by date
                      const grouped: { [key: string]: Transaction[] } = {}
                      filteredTransactions.forEach((t) => {
                        const dateKey = t.date.slice(0, 10)
                        if (!grouped[dateKey]) grouped[dateKey] = []
                        grouped[dateKey].push(t)
                      })
                      const dateKeys = Object.keys(grouped)

                      return dateKeys.map((dateKey, groupIdx) => {
                        const dayItems = grouped[dateKey]
                        const dayIncome = dayItems.filter((t) => t.type === 'income').reduce((a, c) => a + Number(c.amount), 0)
                        const dayExpense = dayItems.filter((t) => t.type === 'expense').reduce((a, c) => a + Number(c.amount), 0)
                        return (
                          <div key={dateKey}>
                            {/* Date separator */}
                            {groupIdx > 0 && (
                              <div className="border-t border-brand-border my-3" />
                            )}
                            {/* Date header with daily totals */}
                            <div className="flex items-center gap-2 mb-2 mt-1 flex-wrap">
                              <span className="text-[11px] font-semibold text-brand-muted uppercase tracking-wider">
                                {format(parseISO(dateKey), 'EEEE, dd MMMM yyyy')}
                              </span>
                              <div className="flex-1 h-px bg-brand-border/60" />
                              <div className="flex items-center gap-2">
                                {dayIncome > 0 && (
                                  <span className="text-[10px] font-bold text-brand-success bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full">
                                    +{formatRupiah(dayIncome)}
                                  </span>
                                )}
                                {dayExpense > 0 && (
                                  <span className="text-[10px] font-bold text-brand-danger bg-red-50 border border-red-100 px-2 py-0.5 rounded-full">
                                    -{formatRupiah(dayExpense)}
                                  </span>
                                )}
                              </div>
                            </div>
                            {/* Transaction items for this date */}
                            <div className="flex flex-col gap-2">
                              {dayItems.map((t) => {
                                const isTransfer = t.type === 'transfer'
                                const isIncome = t.type === 'income'
                                const fromName = t.account_id ? walletMap.get(t.account_id)?.name : undefined
                                const toName = t.to_account_id ? walletMap.get(t.to_account_id)?.name : undefined
                                const accountBadge = isTransfer
                                  ? `${fromName ?? '?'} → ${toName ?? '?'}`
                                  : walletSchemaReady
                                  ? fromName ?? 'Tanpa Akun'
                                  : null

                                const amountPrefix = isTransfer
                                  ? accountFilter === t.to_account_id
                                    ? '+'
                                    : accountFilter === t.account_id
                                    ? '-'
                                    : '⇄'
                                  : isIncome
                                  ? '+'
                                  : '-'

                                const amountClass = isTransfer
                                  ? accountFilter === t.to_account_id
                                    ? 'text-brand-success'
                                    : accountFilter === t.account_id
                                    ? 'text-brand-danger'
                                    : 'text-indigo-600'
                                  : isIncome
                                  ? 'text-brand-success'
                                  : 'text-brand-danger'

                                return (
                                  <div
                                    key={t.id}
                                    className="flex items-center justify-between p-4 rounded-xl border border-brand-border hover:bg-neutral-50/40 transition-colors text-left"
                                  >
                                    <div className="flex items-center gap-3.5 min-w-0">
                                      {/* Indicator badge */}
                                      <div className={`p-2.5 rounded-xl border shrink-0
                                        ${isTransfer
                                          ? 'bg-indigo-50 border-indigo-100 text-indigo-600'
                                          : isIncome
                                          ? 'bg-emerald-50 border-emerald-100 text-brand-success'
                                          : 'bg-red-50 border-red-100 text-brand-danger'}
                                      `}>
                                        {isTransfer ? (
                                          <ArrowLeftRight size={16} />
                                        ) : isIncome ? (
                                          <ArrowDownLeft size={16} />
                                        ) : (
                                          <ArrowUpRight size={16} />
                                        )}
                                      </div>

                                      <div className="min-w-0">
                                        <h4 className="text-sm font-semibold text-brand-primary truncate">
                                          {t.description || t.category}
                                        </h4>
                                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                          <span className="text-xs text-brand-muted">
                                            {t.category}
                                          </span>
                                          {accountBadge && (
                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-neutral-100 border border-brand-border text-brand-primary">
                                              {accountBadge}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-4 shrink-0">
                                      <span className={`text-sm font-bold ${amountClass}`}>
                                        {amountPrefix} {formatRupiah(Number(t.amount))}
                                      </span>

                                      <button
                                        onClick={() => handleDeleteTransaction(t.id)}
                                        className="p-1.5 rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-brand-danger transition-colors cursor-pointer"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })
                    })()}
                  </div>
                )}
              </Card>
            </div>

            {/* Right Column: Visual analytics */}
            <div className="flex flex-col gap-6">
              {/* Cashflow Trends */}
              <Card className="p-6">
                <div className="text-left mb-4">
                  <h4 className="font-bold text-sm text-brand-primary">Tren Arus Kas</h4>
                  <p className="text-[11px] text-brand-muted mt-0.5">{rangeLabel}</p>
                </div>
                <div className="h-[190px] w-full">
                  {chartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-brand-muted text-center">
                      {rangePreset === 'custom' && !activeRange
                        ? 'Pilih rentang tanggal yang valid.'
                        : 'Belum ada riwayat cashflow.'}
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                        <XAxis
                          dataKey="date"
                          tick={{ fill: '#94a3b8', fontSize: 9 }}
                          axisLine={false}
                          tickLine={false}
                          minTickGap={16}
                        />
                        <YAxis
                          tick={{ fill: '#94a3b8', fontSize: 9 }}
                          axisLine={false}
                          tickLine={false}
                          width={58}
                          tickFormatter={formatCompactRupiah}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#ffffff',
                            borderRadius: '12px',
                            border: '1px solid #e9ecef',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.05)',
                            fontSize: '11px',
                          }}
                          labelFormatter={(label, payload) => {
                            const first = payload?.[0]?.payload as { rangeLabel?: string } | undefined
                            return first?.rangeLabel ?? String(label ?? '')
                          }}
                          formatter={(val, name) => [
                            formatRupiah(Number(val ?? 0)),
                            name === 'pemasukan' ? 'Pemasukan' : 'Pengeluaran',
                          ]}
                        />
                        <Area type="monotone" dataKey="pemasukan" stroke="#10b981" fill="#10b981" fillOpacity={0.06} strokeWidth={2} />
                        <Area type="monotone" dataKey="pengeluaran" stroke="#ef4444" fill="#ef4444" fillOpacity={0.06} strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Card>

              {/* Pie breakdown of categories */}
              <Card className="p-6 flex flex-col justify-between">
                <div className="text-left mb-4">
                  <h4 className="font-bold text-sm text-brand-primary flex items-center gap-1.5">
                    <PieIcon size={16} className="text-brand-secondary" />
                    Alokasi Pengeluaran
                  </h4>
                  <p className="text-[11px] text-brand-muted mt-0.5">{rangeLabel}</p>
                </div>

                <div className="h-[200px] w-full flex items-center justify-center">
                  {categoryBreakdown.length === 0 ? (
                    <div className="text-xs text-brand-muted text-center">
                      {rangePreset === 'custom' && !activeRange
                        ? 'Pilih rentang tanggal yang valid.'
                        : 'Belum ada data pengeluaran pada rentang ini.'}
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={categoryBreakdown}
                          cx="50%"
                          cy="50%"
                          labelLine={false}
                          outerRadius={70}
                          fill="#8884d8"
                          dataKey="value"
                        >
                          {categoryBreakdown.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(value) => formatRupiah(Number(value ?? 0))} />
                        <Legend wrapperStyle={{ fontSize: '10px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Card>
            </div>
          </div>
        </>
      )}

      {/* --- ADD TRANSACTION / TRANSFER MODAL --- */}
      <TransactionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSaved={() => {
          if (user) fetchFinanceData(user.id)
        }}
        supabase={supabase}
        userId={user?.id ?? null}
        wallets={wallets}
        schemaReady={walletSchemaReady}
        defaultAccountId={
          accountFilter !== 'all' && accountFilter !== 'unassigned'
            ? accountFilter
            : undefined
        }
      />

      {/* --- OPENING BALANCE MODAL --- */}
      <Modal
        isOpen={isOpeningModalOpen}
        onClose={() => setIsOpeningModalOpen(false)}
        title="Atur Saldo Awal Akun"
      >
        <form onSubmit={handleSaveOpeningBalances} className="flex flex-col gap-4 text-left">
          <p className="text-xs text-brand-muted bg-neutral-50 border border-brand-border rounded-xl px-3 py-2">
            Saldo awal digunakan sebagai titik mulai masing-masing dompet dan <strong>tidak</strong> dihitung sebagai pemasukan pada laporan maupun grafik arus kas.
          </p>
          {wallets.map((w) => (
            <Input
              key={w.id}
              label={`Saldo Awal ${w.name} (Rp)`}
              type="number"
              step="1"
              value={openingDrafts[w.id] ?? '0'}
              onChange={(e) =>
                setOpeningDrafts((prev) => ({ ...prev, [w.id]: e.target.value }))
              }
              required
            />
          ))}
          {openingError && (
            <div className="text-xs text-brand-danger bg-red-50 border border-red-100 rounded-xl px-3 py-2">
              {openingError}
            </div>
          )}
          <div className="flex gap-3 mt-1">
            <Button
              type="button"
              variant="outline"
              className="flex-1 cursor-pointer"
              onClick={() => setIsOpeningModalOpen(false)}
            >
              Batal
            </Button>
            <Button type="submit" disabled={openingSaving} className="flex-1 cursor-pointer">
              {openingSaving ? 'Menyimpan...' : 'Simpan Saldo Awal'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* --- RESET CONFIRMATION MODAL --- */}
      <Modal isOpen={isResetModalOpen} onClose={() => { setIsResetModalOpen(false); setResetConfirmText('') }} title="Reset Semua Transaksi">
        <div className="flex flex-col gap-4 text-left">
          <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-sm text-brand-danger">
            ⚠️ Tindakan ini akan menghapus <strong>semua</strong> riwayat transaksi Anda secara permanen dan tidak dapat dibatalkan.
          </div>
          <p className="text-sm text-brand-muted">
            Untuk mengonfirmasi, ketik <strong className="text-brand-primary">reset</strong> atau <strong className="text-brand-primary">email akun Anda</strong> di bawah ini.
          </p>
          <Input
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder='Ketik "reset" atau email akun Anda'
          />
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1 cursor-pointer"
              onClick={() => { setIsResetModalOpen(false); setResetConfirmText('') }}
            >
              Batal
            </Button>
            <Button
              className="flex-1 cursor-pointer bg-red-600 hover:bg-red-700 text-white border-red-600"
              onClick={handleResetAll}
              disabled={resetLoading || (resetConfirmText !== 'reset' && resetConfirmText !== user?.email)}
            >
              {resetLoading ? 'Menghapus...' : 'Hapus Semua'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
