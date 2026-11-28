"use client"

import React from 'react'
import { Button } from '@/components/ui/Button'
import {
  ArrowUpDown,
  RefreshCw,
  Layers,
  LayoutGrid,
  Filter,
  Calendar,
  Camera,
  User,
} from 'lucide-react'

export type PriorityTier = 'High' | 'Medium' | 'Low'
export type PriorityFilter = 'ALL' | PriorityTier
export type StatusFilter = 'ALL' | 'Pending' | 'Verified' | 'Acknowledged' | 'Rejected'
export type ViewMode = 'flat' | 'grouped'
export type SortMode = 'priority' | 'newest' | 'oldest'

export interface TriageAlert {
  id: string
  personId: string | null
  personName: string
  caseNumber: string
  confidence: string
  confidenceNum: number
  compositeScore: number | null
  status: string
  priorityTier: PriorityTier
  priorityReason: string
  rawTime: string
  time: string
  cameraId: string | null
  camera: string
  cropImagePath: string | null
  personImagePath: string | null
  assignments: any[]
}

interface AlertFilterBarProps {
  priorityFilter: PriorityFilter
  onPriorityChange: (p: PriorityFilter) => void
  statusFilter: StatusFilter
  onStatusChange: (s: StatusFilter) => void
  cameraFilter: string
  onCameraChange: (cam: string) => void
  personFilter: string
  onPersonChange: (person: string) => void
  dateFrom: string
  onDateFromChange: (d: string) => void
  dateTo: string
  onDateToChange: (d: string) => void
  sortMode: SortMode
  onSortModeChange: (m: SortMode) => void
  viewMode: ViewMode
  onViewModeChange: (v: ViewMode) => void
  cameras: Array<{ id: string; name: string }>
  persons: Array<{ id: string; name: string }>
  priorityCounts: Record<PriorityFilter, number>
  onRefresh: () => void
  isRefreshing?: boolean
}

export function AlertFilterBar({
  priorityFilter,
  onPriorityChange,
  statusFilter,
  onStatusChange,
  cameraFilter,
  onCameraChange,
  personFilter,
  onPersonChange,
  dateFrom,
  onDateFromChange,
  dateTo,
  onDateToChange,
  sortMode,
  onSortModeChange,
  viewMode,
  onViewModeChange,
  cameras,
  persons,
  priorityCounts,
  onRefresh,
  isRefreshing = false,
}: AlertFilterBarProps) {
  const priorityStyle = (tier: PriorityFilter, active: boolean) => {
    if (!active) return 'border-border bg-secondary/40 text-muted-foreground hover:text-foreground'
    if (tier === 'High') return 'border-destructive/50 bg-destructive/15 text-destructive font-semibold'
    if (tier === 'Medium') return 'border-warning/50 bg-warning/15 text-warning font-semibold'
    if (tier === 'Low') return 'border-info/50 bg-info/15 text-info font-semibold'
    return 'border-primary/50 bg-primary/15 text-primary font-semibold'
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      {/* Row 1: Priority Chips + Status Chips + View Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1 mr-1">
            <Filter className="w-3.5 h-3.5" />
            Priority:
          </span>
          {(['ALL', 'High', 'Medium', 'Low'] as PriorityFilter[]).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => onPriorityChange(tier)}
              className={`px-2.5 py-1 rounded-md text-xs border transition-colors cursor-pointer ${priorityStyle(
                tier,
                priorityFilter === tier
              )}`}
            >
              {tier} ({priorityCounts[tier] ?? 0})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 bg-secondary/40 p-1 rounded-md border border-border">
            {(['ALL', 'Pending', 'Verified', 'Acknowledged', 'Rejected'] as StatusFilter[]).map(
              (tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onStatusChange(tab)}
                  className={`px-2.5 py-1 text-xs rounded font-medium transition-colors cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-card text-foreground shadow-sm font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab}
                </button>
              )
            )}
          </div>

          <div className="flex items-center gap-1 bg-secondary/40 p-1 rounded-md border border-border">
            <button
              type="button"
              onClick={() => onViewModeChange('flat')}
              className={`px-2.5 py-1 text-xs rounded font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                viewMode === 'flat'
                  ? 'bg-card text-foreground shadow-sm font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Flat
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange('grouped')}
              className={`px-2.5 py-1 text-xs rounded font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
                viewMode === 'grouped'
                  ? 'bg-card text-foreground shadow-sm font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              By Person
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Camera, Missing Person, Date Range, Sort & Refresh */}
      <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border/60">
        <div className="flex items-center gap-1.5">
          <Camera className="w-3.5 h-3.5 text-muted-foreground" />
          <select
            aria-label="Filter by camera"
            value={cameraFilter}
            onChange={(e) => onCameraChange(e.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          >
            <option value="ALL">All Cameras</option>
            {cameras.map((cam) => (
              <option key={cam.id} value={cam.id}>
                {cam.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <User className="w-3.5 h-3.5 text-muted-foreground" />
          <select
            aria-label="Filter by missing person"
            value={personFilter}
            onChange={(e) => onPersonChange(e.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          >
            <option value="ALL">All Missing Persons</option>
            {persons.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
          <input
            type="date"
            aria-label="Filter from date"
            value={dateFrom}
            onChange={(e) => onDateFromChange(e.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <input
            type="date"
            aria-label="Filter to date"
            value={dateTo}
            onChange={(e) => onDateToChange(e.target.value)}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() =>
              onSortModeChange(
                sortMode === 'priority' ? 'newest' : sortMode === 'newest' ? 'oldest' : 'priority'
              )
            }
          >
            <ArrowUpDown className="w-3.5 h-3.5 mr-1.5" />
            {sortMode === 'priority'
              ? 'Priority First'
              : sortMode === 'newest'
              ? 'Newest'
              : 'Oldest'}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 px-2.5"
            onClick={onRefresh}
            aria-label="Refresh alerts"
            disabled={isRefreshing}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>
    </div>
  )
}
