'use client'

import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Card } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { DateRangeFilter } from '@/components/finance/DateRangeFilter'
import {
  type DateRange,
  type DateRangePreset,
  type Transaction,
  buildCashflowChartData,
  fetchAllTransactions,
  filterTransactionsByRange,
  formatCompactRupiah,
  formatRupiah,
  getDateRangeLabel,
  resolveDateRange,
} from '@/lib/finance'
import {
  Plus,
  Trash2,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Filter,
  FolderPlus,
  ArrowUpRight,
  ArrowDownLeft,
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

  // Filter states
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('all')
  const [customRange, setCustomRange] = useState<DateRange>({ start: '', end: '' })

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isResetModalOpen, setIsResetModalOpen] = useState(false)
  const [resetConfirmText, setResetConfirmText] = useState('')
  const [resetLoading, setResetLoading] = useState(false)
  const [form, setForm] = useState({
    type: 'expense',
    amount: '',
    category: 'Makanan',
    description: '',
    date: format(new Date(), 'yyyy-MM-dd')
  })

  // Categories helper lists
  const txCategories = {
    income: [
      { value: 'Gaji', label: 'Gaji' },
      { value: 'Freelance', label: 'Freelance' },
      { value: 'Investasi', label: 'Investasi' },
      { value: 'Lainnya', label: 'Lainnya' }
    ],
    expense: [
      { value: 'Makanan', label: 'Makanan' },
      { value: 'Minuman', label: 'Minuman' },
      { value: 'Bensin', label: 'Bensin' },
      { value: 'Belanja', label: 'Belanja' },
      { value: 'Online', label: 'Online' },
      { value: 'Tagihan', label: 'Tagihan' },
      { value: 'Hiburan', label: 'Hiburan' },
      { value: 'Lainnya', label: 'Lainnya' }
    ]
  }

  // Soft minimalist colors for spending charts
  const COLORS = ['#6c63ff', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899']

  const fetchTransactions = useCallback(async (userId: string) => {
    try {
      setLoading(true)
      setFetchError(null)
      const data = await fetchAllTransactions(supabase, userId)
      setTransactions(data)
    } catch (err) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || ''
      console.warn('Failed to fetch transactions:', msg || err)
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
          await fetchTransactions(user.id)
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
  }, [supabase, fetchTransactions])

  const handleCreateTransaction = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    try {
      const { error } = await supabase.from('transactions').insert({
        user_id: user.id,
        type: form.type,
        amount: Number(form.amount),
        category: form.category,
        description: form.description || null,
        date: form.date
      })
      if (error) throw error
      setIsModalOpen(false)
      setForm({
        type: 'expense',
        amount: '',
        category: 'Makanan',
        description: '',
        date: format(new Date(), 'yyyy-MM-dd')
      })
      fetchTransactions(user.id)
    } catch (err) {
      alert('Gagal mencatat transaksi. Silakan coba lagi.')
    }
  }

  const handleDeleteTransaction = async (txId: string) => {
    if (!user) return
    if (!confirm('Hapus pencatatan transaksi ini?')) return
    try {
      setTransactions(prev => prev.filter(t => t.id !== txId))
      const { error } = await supabase.from('transactions').delete().eq('id', txId)
      if (error) throw error
      fetchTransactions(user.id)
    } catch (err) {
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

  // --- DATE RANGE & STATS CALCULATIONS ---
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

  // Net cash balance always reflects ALL historical transactions stored in Supabase
  const netBalance = useMemo(() => {
    const allIncome = transactions.filter(t => t.type === 'income').reduce((acc, curr) => acc + Number(curr.amount), 0)
    const allExpense = transactions.filter(t => t.type === 'expense').reduce((acc, curr) => acc + Number(curr.amount), 0)
    return allIncome - allExpense
  }, [transactions])

  // Period income & expense follow the active date range
  const incomeTotal = useMemo(
    () => rangeTransactions.filter(t => t.type === 'income').reduce((acc, curr) => acc + Number(curr.amount), 0),
    [rangeTransactions]
  )
  const expenseTotal = useMemo(
    () => rangeTransactions.filter(t => t.type === 'expense').reduce((acc, curr) => acc + Number(curr.amount), 0),
    [rangeTransactions]
  )

  // Filtered transactions list
  const filteredTransactions = useMemo(() => {
    return rangeTransactions.filter(t => {
      const isMatch = typeFilter === 'all' || t.type === typeFilter
      const isCatMatch = categoryFilter === 'all' || t.category === categoryFilter
      return isMatch && isCatMatch
    })
  }, [rangeTransactions, typeFilter, categoryFilter])

  // Category breakdown for Pie Chart
  const categoryBreakdown = useMemo(() => {
    const categoryTotals: { [key: string]: number } = {}
    rangeTransactions.forEach(tx => {
      if (tx.type !== 'expense') return
      categoryTotals[tx.category] = (categoryTotals[tx.category] || 0) + Number(tx.amount)
    })
    return Object.keys(categoryTotals).map(catName => ({
      name: catName,
      value: categoryTotals[catName]
    }))
  }, [rangeTransactions])

  // Cashflow Chart Data (daily / weekly / monthly buckets covering the selected range)
  const chartData = useMemo(
    () => buildCashflowChartData(transactions, activeRange, rangePreset),
    [transactions, activeRange, rangePreset]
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
                fetchTransactions(user.id)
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
          {/* Date Range Filter Bar */}
          <Card className="p-4 border-brand-border bg-white flex flex-col md:flex-row md:items-center justify-between gap-3">
            <DateRangeFilter
              preset={rangePreset}
              onPresetChange={setRangePreset}
              customRange={customRange}
              onCustomRangeChange={setCustomRange}
            />
            <span className="text-[11px] text-brand-muted text-left md:text-right shrink-0">
              Menampilkan <strong className="text-brand-primary">{rangeTransactions.length}</strong> dari{' '}
              <strong className="text-brand-primary">{transactions.length}</strong> transaksi tersimpan
            </span>
          </Card>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Balance Net */}
            <Card className="p-6 border-brand-border bg-white flex items-center justify-between hover:shadow-xs transition-shadow">
              <div className="flex flex-col text-left">
                <span className="text-[10px] uppercase font-bold text-brand-muted tracking-wider">Sisa Saldo Kas</span>
                <span className="text-2xl font-bold text-brand-primary mt-1">{formatRupiah(netBalance)}</span>
                <span className="text-[10px] text-brand-muted mt-1">Saldo keseluruhan</span>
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
                <span className="text-[10px] text-brand-muted mt-1">{rangeLabel}</span>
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
                <span className="text-[10px] text-brand-muted mt-1">{rangeLabel}</span>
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
                  <div className="flex items-center gap-2 self-start">
                    <Select
                      value={typeFilter}
                      onChange={(e: any) => setTypeFilter(e.target.value)}
                      options={[
                        { value: 'all', label: 'Semua Transaksi' },
                        { value: 'income', label: 'Pemasukan' },
                        { value: 'expense', label: 'Pengeluaran' }
                      ]}
                      className="py-1 px-3 text-xs w-[140px]"
                    />
                    <Select
                      value={categoryFilter}
                      onChange={(e: any) => setCategoryFilter(e.target.value)}
                      options={[
                        { value: 'all', label: 'Semua Kategori' },
                        ...txCategories.income.map(i => ({ value: i.value, label: i.label })),
                        ...txCategories.expense.map(e => ({ value: e.value, label: e.label }))
                      ]}
                      className="py-1 px-3 text-xs w-[140px]"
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
                              {dayItems.map((t: any) => (
                                <div
                                  key={t.id}
                                  className="flex items-center justify-between p-4 rounded-xl border border-brand-border hover:bg-neutral-50/40 transition-colors text-left"
                                >
                                  <div className="flex items-center gap-3.5 min-w-0">
                                    {/* Indicator badge */}
                                    <div className={`p-2.5 rounded-xl border shrink-0
                                    ${t.type === 'income' ? 'bg-emerald-50 border-emerald-100 text-brand-success' : 'bg-red-50 border-red-100 text-brand-danger'}
                                  `}>
                                      {t.type === 'income' ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                                    </div>

                                    <div className="min-w-0">
                                      <h4 className="text-sm font-semibold text-brand-primary truncate">
                                        {t.description || t.category}
                                      </h4>
                                      <span className="text-xs text-brand-muted mt-0.5 block">
                                        {t.category}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-4 shrink-0">
                                    <span className={`text-sm font-bold
                                    ${t.type === 'income' ? 'text-brand-success' : 'text-brand-danger'}
                                  `}>
                                      {t.type === 'income' ? '+' : '-'} {formatRupiah(Number(t.amount))}
                                    </span>

                                    <button
                                      onClick={() => handleDeleteTransaction(t.id)}
                                      className="p-1.5 rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-brand-danger transition-colors cursor-pointer"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                </div>
                              ))}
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

      {/* --- ADD TRANSACTION MODAL --- */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Mencatat Transaksi Baru">
        <form onSubmit={handleCreateTransaction} className="flex flex-col gap-4 text-left">
          <Select
            label="Jenis Transaksi"
            options={[
              { value: 'expense', label: 'Pengeluaran (Expense)' },
              { value: 'income', label: 'Pemasukan (Income)' }
            ]}
            value={form.type}
            onChange={(e) => {
              const newType = e.target.value
              setForm({
                ...form,
                type: newType,
                category: newType === 'income' ? 'Gaji' : 'Makanan'
              })
            }}
          />
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Nominal Transaksi (Rp)"
              type="number"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              placeholder="Contoh: 50000"
              required
            />
            <Input
              label="Tanggal"
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              required
            />
          </div>
          <Select
            label="Kategori"
            options={form.type === 'income' ? txCategories.income : txCategories.expense}
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
          />
          <Input
            label="Deskripsi Transaksi"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Keterangan tambahan"
          />
          <Button type="submit" className="w-full mt-2 cursor-pointer">Simpan Catatan</Button>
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
