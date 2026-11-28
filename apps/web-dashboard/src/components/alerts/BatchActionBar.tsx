"use client"

import React, { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { CheckCheck, ShieldCheck, XCircle, UserPlus, X } from 'lucide-react'

interface BatchActionBarProps {
  selectedCount: number
  totalVisibleCount: number
  officers: Array<{ id: string; full_name?: string; email?: string; badge_number?: string }>
  isSubmitting: boolean
  onSelectAllVisible: () => void
  onClearSelection: () => void
  onBatchAction: (
    action: 'acknowledge' | 'verify' | 'dismiss' | 'assign',
    officerId?: string
  ) => void
}

export function BatchActionBar({
  selectedCount,
  totalVisibleCount,
  officers,
  isSubmitting,
  onSelectAllVisible,
  onClearSelection,
  onBatchAction,
}: BatchActionBarProps) {
  const [selectedOfficerId, setSelectedOfficerId] = useState<string>('')

  if (selectedCount === 0) return null

  return (
    <div className="sticky top-3 z-30 rounded-xl border border-primary/40 bg-card/95 backdrop-blur-md p-3 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="px-2.5 py-1 rounded-md bg-primary/15 text-primary font-mono text-xs font-bold">
          {selectedCount} Selected
        </span>
        {selectedCount < totalVisibleCount && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={onSelectAllVisible}
          >
            Select All ({totalVisibleCount})
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs text-muted-foreground"
          onClick={onClearSelection}
        >
          <X className="w-3.5 h-3.5 mr-1" />
          Clear
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs"
          disabled={isSubmitting}
          onClick={() => onBatchAction('acknowledge')}
        >
          <CheckCheck className="w-3.5 h-3.5 mr-1.5" />
          Acknowledge
        </Button>

        <Button
          size="sm"
          className="h-8 text-xs"
          disabled={isSubmitting}
          onClick={() => onBatchAction('verify')}
        >
          <ShieldCheck className="w-3.5 h-3.5 mr-1.5" />
          Verify &amp; Dispatch
        </Button>

        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs text-destructive hover:text-destructive"
          disabled={isSubmitting}
          onClick={() => onBatchAction('dismiss')}
        >
          <XCircle className="w-3.5 h-3.5 mr-1.5" />
          Dismiss
        </Button>

        {officers.length > 0 && (
          <div className="flex items-center gap-1.5 pl-2 border-l border-border">
            <select
              aria-label="Select patrol officer for batch assignment"
              value={selectedOfficerId}
              onChange={(e) => setSelectedOfficerId(e.target.value)}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              <option value="">Select Patrol Unit...</option>
              {officers.map((off) => (
                <option key={off.id} value={off.id}>
                  {off.full_name || off.email || off.id}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="secondary"
              className="h-8 text-xs"
              disabled={isSubmitting || !selectedOfficerId}
              onClick={() => onBatchAction('assign', selectedOfficerId)}
            >
              <UserPlus className="w-3.5 h-3.5 mr-1.5" />
              Assign
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
