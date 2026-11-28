"use client"

import React, { useState } from 'react'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { ChevronDown, ChevronRight, User } from 'lucide-react'
import { getSafeEvidenceUrl } from '@/lib/api'
import { TriageAlert, PriorityTier } from './AlertFilterBar'

interface AlertGroupViewProps {
  alerts: TriageAlert[]
  selectedIds: Set<string>
  onToggleGroup: (ids: string[]) => void
  renderCard: (alert: TriageAlert) => React.ReactNode
}

const TIER_RANK: Record<PriorityTier, number> = { High: 0, Medium: 1, Low: 2 }

export function AlertGroupView({
  alerts,
  selectedIds,
  onToggleGroup,
  renderCard,
}: AlertGroupViewProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const groups = React.useMemo(() => {
    const map = new Map<string, TriageAlert[]>()
    for (const a of alerts) {
      const key = a.personId || a.personName
      const list = map.get(key) || []
      list.push(a)
      map.set(key, list)
    }
    return Array.from(map.entries()).map(([key, items]) => {
      const highestTier = items.reduce<PriorityTier>(
        (best, cur) => (TIER_RANK[cur.priorityTier] < TIER_RANK[best] ? cur.priorityTier : best),
        'Low'
      )
      return {
        key,
        personName: items[0].personName,
        caseNumber: items[0].caseNumber,
        personImagePath: items[0].personImagePath,
        highestTier,
        items,
      }
    })
  }, [alerts])

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const isCollapsed = Boolean(collapsed[group.key])
        const groupIds = group.items.map((i) => i.id)
        const allSelected = groupIds.length > 0 && groupIds.every((id) => selectedIds.has(id))
        const imgUrl = getSafeEvidenceUrl(group.personImagePath)

        const tierVariant =
          group.highestTier === 'High'
            ? 'destructive'
            : group.highestTier === 'Medium'
            ? 'warning'
            : 'info'

        return (
          <Card key={group.key} className="overflow-hidden">
            <CardHeader className="py-3 px-4 bg-secondary/25 border-b border-border flex flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <input
                  type="checkbox"
                  aria-label={`Select all alerts for ${group.personName}`}
                  checked={allSelected}
                  onChange={() => onToggleGroup(groupIds)}
                  className="w-4 h-4 rounded border-border accent-primary cursor-pointer"
                />

                <button
                  type="button"
                  onClick={() =>
                    setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                  }
                  className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
                  )}

                  <div className="w-9 h-9 rounded-md overflow-hidden bg-secondary border border-border shrink-0 flex items-center justify-center">
                    {imgUrl ? (
                      <img src={imgUrl} alt={group.personName} className="w-full h-full object-cover" />
                    ) : (
                      <User className="w-4 h-4 text-muted-foreground opacity-40" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-foreground truncate">
                        {group.personName}
                      </span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {group.caseNumber}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground font-mono">
                      {group.items.length} alert{group.items.length === 1 ? '' : 's'} in group
                    </p>
                  </div>
                </button>
              </div>

              <Badge variant={tierVariant}>{group.highestTier} Priority</Badge>
            </CardHeader>

            {!isCollapsed && (
              <CardContent className="p-4">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {group.items.map((item) => renderCard(item))}
                </div>
              </CardContent>
            )}
          </Card>
        )
      })}
    </div>
  )
}
