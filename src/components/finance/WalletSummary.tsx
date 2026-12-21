'use client'

import React from 'react'
import Link from 'next/link'
import { Wallet as WalletIcon, SlidersHorizontal, ArrowRight, Landmark } from 'lucide-react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { formatRupiah, type WalletSummary as WalletSummaryData } from '@/lib/finance'

const WALLET_ACCENTS: Record<string, { bg: string; border: string; text: string; badge: string }> = {
  BNI: {
    bg: 'bg-orange-50/70',
    border: 'border-orange-200/80',
    text: 'text-orange-700',
    badge: 'bg-orange-100 text-orange-700',
  },
  BRI: {
    bg: 'bg-blue-50/70',
    border: 'border-blue-200/80',
    text: 'text-blue-700',
    badge: 'bg-blue-100 text-blue-700',
  },
  RDP: {
    bg: 'bg-emerald-50/70',
    border: 'border-emerald-200/80',
    text: 'text-emerald-700',
    badge: 'bg-emerald-100 text-emerald-700',
  },
  CASH: {
    bg: 'bg-amber-50/70',
    border: 'border-amber-200/80',
    text: 'text-amber-700',
    badge: 'bg-amber-100 text-amber-700',
  },
}

const DEFAULT_ACCENT = {
  bg: 'bg-indigo-50/70',
  border: 'border-indigo-200/80',
  text: 'text-indigo-700',
  badge: 'bg-indigo-100 text-indigo-700',
}

interface WalletSummaryProps {
  summary: WalletSummaryData
  schemaReady: boolean
  selectedAccountId?: string
  onSelectAccount?: (accountId: string) => void
  onEditOpeningBalances?: () => void
  detailHref?: string
}

export const WalletSummary: React.FC<WalletSummaryProps> = ({
  summary,
  schemaReady,
  selectedAccountId,
  onSelectAccount,
  onEditOpeningBalances,
  detailHref,
}) => {
  if (!schemaReady) {
    return (
      <Card className="p-5 border-amber-200 bg-amber-50/60 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-amber-900 flex items-center gap-2">
              <Landmark size={16} />
              Dompet Multi-Akun Tidak Tersedia Sementara
            </h3>
            <p className="text-xs text-amber-800/90 mt-1">
              Skema dompet belum dapat dibaca. Periksa koneksi Supabase dan muat ulang halaman; data transaksi lama tetap aman dan tidak diubah.
            </p>
          </div>
          <span className="text-sm font-bold text-amber-900 shrink-0">
            {formatRupiah(summary.totalAssets)}
          </span>
        </div>
      </Card>
    )
  }

  return (
    <Card className="p-5 border-brand-border bg-white flex flex-col gap-4">
      {/* Combined Total Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 text-left">
          <div className="w-10 h-10 rounded-xl bg-brand-primary text-white flex items-center justify-center shrink-0">
            <WalletIcon size={18} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] uppercase font-bold text-brand-muted tracking-wider">
                Total Aset Dompet
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-neutral-100 border border-brand-border text-brand-muted">
                Investasi dilacak terpisah
              </span>
            </div>
            <p className="text-2xl font-bold text-brand-primary tracking-tight mt-0.5">
              {formatRupiah(summary.totalAssets)}
            </p>
            <p className="text-[11px] text-brand-muted mt-0.5">
              Gabungan {summary.accounts.map((a) => a.wallet.name).join(' + ')} · Saldo awal:{' '}
              {formatRupiah(summary.totalOpeningBalance)}
              {summary.unassignedCount > 0 && (
                <>
                  {' '}· Termasuk {summary.unassignedCount} transaksi lama tanpa akun (
                  {formatRupiah(summary.unassignedNet)})
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
          {onEditOpeningBalances && (
            <Button
              size="sm"
              variant="outline"
              onClick={onEditOpeningBalances}
              className="cursor-pointer"
            >
              <SlidersHorizontal size={13} className="mr-1.5" />
              Saldo Awal
            </Button>
          )}
          {detailHref && (
            <Link
              href={detailHref}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-secondary hover:underline px-2 py-1"
            >
              Kelola <ArrowRight size={13} />
            </Link>
          )}
        </div>
      </div>

      {/* Per-account cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {summary.accounts.map((acc) => {
          const accent = WALLET_ACCENTS[acc.wallet.code.toUpperCase()] ?? DEFAULT_ACCENT
          const isSelected = selectedAccountId === acc.wallet.id
          const interactive = Boolean(onSelectAccount)

          return (
            <button
              key={acc.wallet.id}
              type="button"
              disabled={!interactive}
              onClick={() => {
                if (!onSelectAccount) return
                onSelectAccount(isSelected ? 'all' : acc.wallet.id)
              }}
              className={`rounded-xl border p-4 text-left transition-all flex flex-col gap-1.5
                ${accent.bg} ${accent.border}
                ${interactive ? 'cursor-pointer hover:shadow-xs' : 'cursor-default'}
                ${isSelected ? 'ring-2 ring-brand-primary ring-offset-1' : ''}
              `}
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${accent.badge}`}>
                  {acc.wallet.name}{acc.wallet.code.toUpperCase() === 'RDP' ? ' · Investasi' : ''}
                </span>
                {isSelected && (
                  <span className="text-[10px] font-semibold text-brand-primary">Filter aktif</span>
                )}
              </div>
              <span className={`text-lg font-bold tracking-tight mt-0.5 ${acc.balance < 0 ? 'text-brand-danger' : 'text-brand-primary'}`}>
                {formatRupiah(acc.balance)}
              </span>
              <div className="flex flex-wrap items-center justify-between gap-x-2 text-[10px] text-brand-muted">
                <span>Awal: {formatRupiah(acc.openingBalance)}</span>
                {(acc.transferIn > 0 || acc.transferOut > 0) && (
                  <span className={accent.text}>
                    Transfer: {acc.transferIn - acc.transferOut >= 0 ? '+' : ''}
                    {formatRupiah(acc.transferIn - acc.transferOut)}
                  </span>
                )}
                {acc.wallet.code.toUpperCase() === 'RDP' && (
                  <span className={accent.text}>Terpisah dari arus kas</span>
                )}
              </div>
            </button>
          )
        })}
      </div>
    </Card>
  )
}

