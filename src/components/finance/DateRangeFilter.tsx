'use client'

import React from 'react'
import { Calendar } from 'lucide-react'
import {
  DATE_RANGE_PRESETS,
  type DateRange,
  type DateRangePreset,
  resolveDateRange,
  validateCustomRange,
} from '@/lib/finance'

interface DateRangeFilterProps {
  preset: DateRangePreset
  onPresetChange: (preset: DateRangePreset) => void
  customRange: DateRange
  onCustomRangeChange: (range: DateRange) => void
  includeAll?: boolean
  compact?: boolean
}

export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({
  preset,
  onPresetChange,
  customRange,
  onCustomRangeChange,
  includeAll = true,
  compact = false,
}) => {
  const presets = includeAll
    ? DATE_RANGE_PRESETS
    : DATE_RANGE_PRESETS.filter((p) => p.value !== 'all')

  const customError = preset === 'custom' ? validateCustomRange(customRange) : null

  const handleSelectPreset = (next: DateRangePreset) => {
    if (next === 'custom' && preset !== 'custom' && (!customRange.start || !customRange.end)) {
      const seed =
        resolveDateRange(preset, customRange) ?? resolveDateRange('30d', customRange)
      if (seed) onCustomRangeChange(seed)
    }
    onPresetChange(next)
  }

  return (
    <div className={`flex flex-col gap-2 ${compact ? 'items-start sm:items-end' : 'items-start'}`}>
      <div
        role="group"
        aria-label="Filter rentang waktu"
        className="flex flex-wrap items-center gap-1 bg-neutral-100/80 border border-brand-border rounded-xl p-1"
      >
        {presets.map((item) => {
          const active = preset === item.value
          return (
            <button
              key={item.value}
              type="button"
              aria-pressed={active}
              onClick={() => handleSelectPreset(item.value)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap
                ${
                  active
                    ? 'bg-brand-primary text-white shadow-xs'
                    : 'text-brand-muted hover:text-brand-primary hover:bg-white/70'
                }`}
            >
              {item.shortLabel}
            </button>
          )
        })}
      </div>

      {preset === 'custom' && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-brand-muted">
              <Calendar size={12} className="shrink-0" />
              <span className="text-[11px] font-medium">Dari</span>
              <input
                type="date"
                value={customRange.start}
                max={customRange.end || undefined}
                onChange={(e) =>
                  onCustomRangeChange({ ...customRange, start: e.target.value })
                }
                className="px-2 py-1 text-xs bg-white border border-brand-border rounded-lg text-brand-primary outline-none focus:border-brand-primary/60"
              />
            </label>
            <label className="flex items-center gap-1.5 text-brand-muted">
              <span className="text-[11px] font-medium">Sampai</span>
              <input
                type="date"
                value={customRange.end}
                min={customRange.start || undefined}
                onChange={(e) =>
                  onCustomRangeChange({ ...customRange, end: e.target.value })
                }
                className="px-2 py-1 text-xs bg-white border border-brand-border rounded-lg text-brand-primary outline-none focus:border-brand-primary/60"
              />
            </label>
          </div>
          {customError && (
            <span className="text-[11px] text-brand-danger font-medium text-left">
              {customError}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

