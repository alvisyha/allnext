'use client'

import React, { useState } from 'react'
import { format } from 'date-fns'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import {
  TRANSFER_CATEGORY,
  RDP_TX_CATEGORIES,
  TX_CATEGORIES,
  isInvestmentWallet,
  type TransactionType,
  type Wallet,
} from '@/lib/finance'

interface TransactionModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void
  supabase: SupabaseClient
  userId: string | null
  wallets: Wallet[]
  schemaReady: boolean
  defaultAccountId?: string
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  supabase,
  userId,
  wallets,
  schemaReady,
  defaultAccountId,
}) => {
  const canUseAccounts = schemaReady && wallets.length > 0
  const canTransfer = schemaReady && wallets.length >= 2

  const [type, setType] = useState<TransactionType>('expense')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('Makanan')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Derive valid defaults without calling setState in an effect
  const effectiveType: TransactionType = !canTransfer && type === 'transfer' ? 'expense' : type
  const fallbackFromId =
    defaultAccountId && wallets.some((w) => w.id === defaultAccountId)
      ? defaultAccountId
      : wallets[0]?.id ?? ''
  const effectiveAccountId =
    accountId && wallets.some((w) => w.id === accountId) ? accountId : fallbackFromId
  const effectiveToAccountId =
    toAccountId && toAccountId !== effectiveAccountId && wallets.some((w) => w.id === toAccountId)
      ? toAccountId
      : wallets.find((w) => w.id !== effectiveAccountId)?.id ?? ''

  const walletOptions = wallets.map((w) => ({ value: w.id, label: w.name }))
  const selectedWallet = wallets.find((wallet) => wallet.id === effectiveAccountId)
  const categoryOptions =
    effectiveType === 'income'
      ? isInvestmentWallet(selectedWallet)
        ? RDP_TX_CATEGORIES.income
        : TX_CATEGORIES.income
      : isInvestmentWallet(selectedWallet)
      ? RDP_TX_CATEGORIES.expense
      : TX_CATEGORIES.expense
  const effectiveCategory = categoryOptions.some((option) => option.value === category)
    ? category
    : categoryOptions[0].value

  const setCategoryForWallet = (nextType: TransactionType, walletId: string) => {
    if (nextType === 'transfer') return
    const wallet = wallets.find((item) => item.id === walletId)
    const options =
      nextType === 'income'
        ? isInvestmentWallet(wallet)
          ? RDP_TX_CATEGORIES.income
          : TX_CATEGORIES.income
        : isInvestmentWallet(wallet)
        ? RDP_TX_CATEGORIES.expense
        : TX_CATEGORIES.expense
    setCategory(options[0].value)
  }

  const handleTypeChange = (next: TransactionType) => {
    setType(next)
    setFormError(null)
    if (next === 'transfer') setCategory(TRANSFER_CATEGORY)
    else setCategoryForWallet(next, effectiveAccountId)
  }

  const resetAndClose = () => {
    setType('expense')
    setAccountId('')
    setToAccountId('')
    setAmount('')
    setCategory('Makanan')
    setDescription('')
    setDate(format(new Date(), 'yyyy-MM-dd'))
    setFormError(null)
    onClose()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!userId) return
    setFormError(null)

    const numericAmount = Number(amount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFormError('Nominal harus lebih dari 0.')
      return
    }

    if (canUseAccounts && !effectiveAccountId) {
      setFormError('Pilih akun dompet terlebih dahulu.')
      return
    }

    if (effectiveType === 'transfer') {
      if (!canTransfer) {
        setFormError('Transfer internal memerlukan skema multi-akun yang tersedia.')
        return
      }
      if (!effectiveToAccountId || effectiveAccountId === effectiveToAccountId) {
        setFormError('Akun asal dan akun tujuan harus berbeda.')
        return
      }
    }

    try {
      setSubmitting(true)
      const payload: Record<string, unknown> = {
        user_id: userId,
        type: effectiveType,
        amount: Math.round(numericAmount),
        category: effectiveType === 'transfer' ? TRANSFER_CATEGORY : effectiveCategory,
        description: description.trim() || null,
        date,
      }

      if (canUseAccounts) {
        payload.account_id = effectiveAccountId
        payload.to_account_id = effectiveType === 'transfer' ? effectiveToAccountId : null
      }

      const { error } = await supabase.from('transactions').insert(payload)
      if (error) throw error

      resetAndClose()
      onSaved()
    } catch (err) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || ''
      setFormError(msg || 'Gagal mencatat transaksi. Silakan coba lagi.')
    } finally {
      setSubmitting(false)
    }
  }

  const typeOptions = [
    { value: 'expense', label: 'Pengeluaran (Expense)' },
    { value: 'income', label: 'Pemasukan (Income)' },
    ...(canTransfer ? [{ value: 'transfer', label: 'Transfer Internal (Antar Akun)' }] : []),
  ]

  return (
    <Modal isOpen={isOpen} onClose={resetAndClose} title="Catat Transaksi Baru">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4 text-left">
        <Select
          label="Jenis Transaksi"
          options={typeOptions}
          value={effectiveType}
          onChange={(e) => handleTypeChange(e.target.value as TransactionType)}
        />

        {effectiveType === 'transfer' ? (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-4">
              <Select
                label="Dari Akun"
                options={walletOptions}
                value={effectiveAccountId}
                onChange={(e) => {
                  const nextFrom = e.target.value
                  setAccountId(nextFrom)
                  if (nextFrom === effectiveToAccountId) {
                    const alt = wallets.find((w) => w.id !== nextFrom)?.id ?? ''
                    setToAccountId(alt)
                  }
                }}
                required
              />
              <Select
                label="Ke Akun"
                options={walletOptions}
                value={effectiveToAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                required
              />
            </div>
            <p className="text-[11px] text-brand-muted bg-neutral-50 border border-brand-border rounded-lg px-3 py-2">
              Transfer internal hanya memindahkan saldo antar akun dan <strong>tidak</strong> dihitung sebagai pemasukan atau pengeluaran.
            </p>
          </div>
        ) : (
          canUseAccounts && (
            <div className="flex flex-col gap-1">
              <Select
                label="Dompet / Kantong"
                options={walletOptions}
                value={effectiveAccountId}
                onChange={(e) => {
                  const nextAccountId = e.target.value
                  setAccountId(nextAccountId)
                  setCategoryForWallet(effectiveType, nextAccountId)
                }}
                required
              />
              <p className="text-[11px] text-brand-muted">
                Pilih dompet yang menerima pemasukan atau digunakan untuk pengeluaran.
              </p>
            </div>
          )
        )}

        <div className="grid grid-cols-2 gap-4">
          <Input
            label="Nominal (Rp)"
            type="number"
            min="1"
            step="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Contoh: 50000"
            required
          />
          <Input
            label="Tanggal"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>

        {effectiveType !== 'transfer' && (
          <Select
            label="Kategori"
            options={categoryOptions}
            value={effectiveCategory}
            onChange={(e) => setCategory(e.target.value)}
          />
        )}

        <Input
          label="Deskripsi / Catatan"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={
            effectiveType === 'transfer'
              ? 'Contoh: Top up RDP dari BRI'
              : 'Keterangan tambahan'
          }
        />

        {formError && (
          <div className="text-xs text-brand-danger bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {formError}
          </div>
        )}

        <Button type="submit" disabled={submitting} className="w-full mt-2 cursor-pointer">
          {submitting
            ? 'Menyimpan...'
            : effectiveType === 'transfer'
            ? 'Simpan Transfer'
            : 'Simpan Catatan'}
        </Button>
      </form>
    </Modal>
  )
}
