"use client"

import React, { useState, useId, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ScoreBreakdown } from '@/lib/api'
import { Info } from 'lucide-react'

interface ScoreBreakdownTooltipProps {
  compositeScore: number
  ageHours: number
  breakdown: ScoreBreakdown
}

export function ScoreBreakdownTooltip({
  compositeScore,
  ageHours,
  breakdown,
}: ScoreBreakdownTooltipProps) {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; right: number } | null>(null)
  const triggerRef = useRef<HTMLDivElement>(null)
  const tooltipId = useId()

  const updatePosition = () => {
    if (!triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const right = Math.max(12, window.innerWidth - rect.right)
    if (rect.top > 220) {
      setCoords({ bottom: window.innerHeight - rect.top + 8, right })
    } else {
      setCoords({ top: rect.bottom + 8, right })
    }
  }

  useEffect(() => {
    if (!open) return
    updatePosition()
    const onScrollOrResize = () => updatePosition()
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }, [open])

  const scoreColor =
    compositeScore >= 80
      ? 'text-success'
      : compositeScore >= 60
      ? 'text-warning'
      : 'text-muted-foreground'

  const barColor =
    compositeScore >= 80
      ? 'bg-success'
      : compositeScore >= 60
      ? 'bg-warning'
      : 'bg-muted-foreground'

  const formatAge = (hours: number) => {
    if (hours < 1) return `${Math.round(hours * 60)}m ago`
    if (hours < 24) return `${hours.toFixed(1)}h ago`
    return `${(hours / 24).toFixed(1)}d ago`
  }

  return (
    <div
      ref={triggerRef}
      className="relative inline-flex items-center gap-2"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div className="min-w-[92px]">
        <div className="flex items-center justify-between gap-1.5 mb-1">
          <span className={`font-mono text-xs font-bold ${scoreColor}`}>
            {compositeScore.toFixed(1)}%
          </span>
        </div>
        <div className="w-full h-1.5 bg-secondary rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${barColor}`}
            style={{ width: `${Math.min(100, Math.max(0, compositeScore))}%` }}
          />
        </div>
      </div>

      <button
        type="button"
        aria-label="Show composite score breakdown"
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-secondary/80 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-colors cursor-pointer"
      >
        <Info className="w-3.5 h-3.5" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              right: coords.right,
            }}
            className="z-[100] w-72 rounded-lg border border-border bg-card p-3 shadow-2xl text-left pointer-events-none"
          >
            <div className="flex items-center justify-between border-b border-border pb-1.5 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Composite Breakdown
              </span>
              <span className={`font-mono text-xs font-bold ${scoreColor}`}>
                {compositeScore.toFixed(2)}%
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-medium text-foreground">Similarity</span>
                  <span className="ml-1.5 text-[10px] font-mono text-muted-foreground">
                    ({Math.round(breakdown.similarity.weight * 100)}% wt · {(breakdown.similarity.normalized * 100).toFixed(1)}%)
                  </span>
                </div>
                <span className="font-mono font-semibold text-primary">
                  +{breakdown.similarity.weighted_contribution.toFixed(2)}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <span className="font-medium text-foreground">Face Quality</span>
                  <span className="ml-1.5 text-[10px] font-mono text-muted-foreground">
                    ({Math.round(breakdown.quality.weight * 100)}% wt · {(breakdown.quality.normalized * 100).toFixed(1)}%)
                  </span>
                </div>
                <span className="font-mono font-semibold text-info">
                  +{breakdown.quality.weighted_contribution.toFixed(2)}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <span className="font-medium text-foreground">Recency</span>
                  <span className="ml-1.5 text-[10px] font-mono text-muted-foreground">
                    ({Math.round(breakdown.recency.weight * 100)}% wt · {formatAge(ageHours)})
                  </span>
                </div>
                <span className="font-mono font-semibold text-success">
                  +{breakdown.recency.weighted_contribution.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="mt-2 pt-1.5 border-t border-border/60 text-[10px] font-mono text-muted-foreground">
              Formula: w₁·Sim + w₂·Qual + w₃·Rec
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
