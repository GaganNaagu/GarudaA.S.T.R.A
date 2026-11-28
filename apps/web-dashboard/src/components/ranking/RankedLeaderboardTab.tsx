"use client"

import React, { useState, useEffect, useCallback } from 'react'
import {
  RankedCaseResponse,
  RankedCandidateItem,
  getRankedCaseMatches,
  getSafeEvidenceUrl,
} from '@/lib/api'
import { Card, CardContent } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ScoreBreakdownTooltip } from './ScoreBreakdownTooltip'
import {
  Trophy,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Eye,
  Camera,
  SlidersHorizontal,
  User,
} from 'lucide-react'

type WeightPresetKey = 'balanced' | 'biometric' | 'recency'
type SortByKey = 'composite_score' | 'similarity' | 'quality' | 'recency'
type StatusFilterKey = 'ALL' | 'Unreviewed' | 'Confirmed' | 'Rejected'

const WEIGHT_PRESETS: Record<
  WeightPresetKey,
  { label: string; w_similarity: number; w_quality: number; w_recency: number }
> = {
  balanced: { label: 'Balanced (60/25/15)', w_similarity: 0.6, w_quality: 0.25, w_recency: 0.15 },
  biometric: { label: 'Biometric Strict (80/15/5)', w_similarity: 0.8, w_quality: 0.15, w_recency: 0.05 },
  recency: { label: 'Recent Sightings (45/20/35)', w_similarity: 0.45, w_quality: 0.2, w_recency: 0.35 },
}

interface RankedLeaderboardTabProps {
  caseId: string
  initialRanking?: RankedCaseResponse | null
  onInspectSighting?: (sightingId: string) => void
}

export function RankedLeaderboardTab({
  caseId,
  initialRanking,
  onInspectSighting,
}: RankedLeaderboardTabProps) {
  const [data, setData] = useState<RankedCaseResponse | null>(initialRanking ?? null)
  const [isInitialLoading, setIsInitialLoading] = useState(!initialRanking)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const [preset, setPreset] = useState<WeightPresetKey>('balanced')
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('ALL')
  const [sortBy, setSortBy] = useState<SortByKey>('composite_score')
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc')

  const fetchRanking = useCallback(
    async (
      targetPreset: WeightPresetKey,
      targetStatus: StatusFilterKey,
      targetSortBy: SortByKey,
      targetSortDir: 'desc' | 'asc',
      forceFresh: boolean = false
    ) => {
      const hasExistingData = Boolean(data)
      if (!hasExistingData) setIsInitialLoading(true)
      else setIsRefreshing(true)

      try {
        const w = WEIGHT_PRESETS[targetPreset]
        const res = await getRankedCaseMatches(
          caseId,
          {
            w_similarity: w.w_similarity,
            w_quality: w.w_quality,
            w_recency: w.w_recency,
            sort_by: targetSortBy,
            sort_dir: targetSortDir,
            status_filter: targetStatus === 'ALL' ? null : targetStatus,
          },
          forceFresh
        )
        setData(res)
      } catch (err) {
        console.error('Failed to fetch ranked candidates:', err)
      } finally {
        setIsInitialLoading(false)
        setIsRefreshing(false)
      }
    },
    [caseId, data]
  )

  useEffect(() => {
    if (initialRanking) {
      setData(initialRanking)
      setIsInitialLoading(false)
    }
  }, [initialRanking])

  useEffect(() => {
    fetchRanking(preset, statusFilter, sortBy, sortDir, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId, preset, statusFilter, sortBy, sortDir])

  const handleSort = (col: SortByKey) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortBy(col)
      setSortDir('desc')
    }
  }

  const renderSortIcon = (col: SortByKey) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3 h-3 opacity-40" />
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-primary" />
    ) : (
      <ArrowUp className="w-3 h-3 text-primary" />
    )
  }

  const candidates: RankedCandidateItem[] = data?.candidates ?? []
  const topScore = candidates.length > 0 ? Math.max(...candidates.map((c) => c.composite_score)) : 0
  const avgQuality =
    candidates.length > 0
      ? (candidates.reduce((acc, c) => acc + c.quality_norm * 100, 0) / candidates.length)
      : 0
  const confirmedCount = candidates.filter((c) => c.verification_status === 'Confirmed').length

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Top Composite Score
            </p>
            <p className="text-xl font-bold font-mono text-primary mt-1">
              {candidates.length > 0 ? `${topScore.toFixed(1)}%` : '—'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Ranked Candidates
            </p>
            <p className="text-xl font-bold font-mono text-foreground mt-1">
              {data?.total_candidates ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Avg Face Quality
            </p>
            <p className="text-xl font-bold font-mono text-info mt-1">
              {candidates.length > 0 ? `${avgQuality.toFixed(0)}%` : '—'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Confirmed Leads
            </p>
            <p className="text-xl font-bold font-mono text-success mt-1">{confirmedCount}</p>
          </CardContent>
        </Card>
      </div>

      {/* Controls: Weight Presets + Status Filter + Background Refresh */}
      <Card>
        <CardContent className="p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Weights:
            </span>
            {(Object.keys(WEIGHT_PRESETS) as WeightPresetKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  preset === key
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary/70 text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
              >
                {WEIGHT_PRESETS[key].label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['ALL', 'Unreviewed', 'Confirmed', 'Rejected'] as StatusFilterKey[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border bg-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {st}
              </button>
            ))}

            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchRanking(preset, statusFilter, sortBy, sortDir, true)}
              disabled={isRefreshing}
              className="h-7 px-2.5 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1 ${isRefreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Leaderboard Table */}
      <Card>
        <div className="overflow-x-auto">
          {isInitialLoading ? (
            <div className="py-16 text-center text-muted-foreground">
              <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-xs font-mono">Computing composite match leaderboard...</p>
            </div>
          ) : candidates.length === 0 ? (
            <div className="py-16 text-center space-y-2 text-muted-foreground">
              <Trophy className="w-8 h-8 mx-auto opacity-30" />
              <p className="text-sm font-medium text-foreground">No Ranked Candidates Yet</p>
              <p className="text-xs max-w-md mx-auto">
                Run &ldquo;Scan Video Archive&rdquo; or adjust your verification status filter to populate candidate sightings.
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-secondary/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="py-2.5 px-3 w-16">Rank</th>
                  <th className="py-2.5 px-3">Candidate</th>
                  <th className="py-2.5 px-3">Camera &amp; Time</th>
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort('similarity')}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      Similarity {renderSortIcon('similarity')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort('quality')}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      Quality {renderSortIcon('quality')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort('recency')}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      Recency {renderSortIcon('recency')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort('composite_score')}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      Composite {renderSortIcon('composite_score')}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {candidates.map((item) => {
                  const cropUrl = getSafeEvidenceUrl(item.crop_image_path)
                  const statusVariant =
                    item.verification_status === 'Confirmed'
                      ? 'success'
                      : item.verification_status === 'Rejected'
                      ? 'destructive'
                      : 'warning'

                  return (
                    <tr
                      key={item.sighting_id}
                      className="hover:bg-secondary/30 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono font-bold">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-md text-xs ${
                            item.rank === 1
                              ? 'bg-primary/20 text-primary border border-primary/40'
                              : item.rank <= 3
                              ? 'bg-secondary text-foreground border border-border'
                              : 'text-muted-foreground'
                          }`}
                        >
                          #{item.rank}
                        </span>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-md overflow-hidden bg-secondary border border-border shrink-0 flex items-center justify-center">
                            {cropUrl ? (
                              <img
                                src={cropUrl}
                                alt={`Sighting #${item.rank}`}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <User className="w-4 h-4 text-muted-foreground opacity-40" />
                            )}
                          </div>
                          <div>
                            <p className="font-mono text-[11px] font-semibold text-foreground">
                              {item.model_version}
                            </p>
                            <p className="font-mono text-[10px] text-muted-foreground">
                              ID: {item.sighting_id.slice(0, 8)}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <Camera className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          <span>{item.camera_name || 'Surveillance Node'}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {new Date(item.detected_at).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </td>

                      <td className="py-2.5 px-3 font-mono">
                        {(item.similarity_norm * 100).toFixed(1)}%
                      </td>

                      <td className="py-2.5 px-3 font-mono">
                        {(item.quality_norm * 100).toFixed(0)}%
                      </td>

                      <td className="py-2.5 px-3 font-mono text-muted-foreground">
                        {item.age_hours < 1
                          ? `${Math.round(item.age_hours * 60)}m`
                          : item.age_hours < 24
                          ? `${item.age_hours.toFixed(1)}h`
                          : `${(item.age_hours / 24).toFixed(1)}d`}
                      </td>

                      <td className="py-2.5 px-3">
                        <ScoreBreakdownTooltip
                          compositeScore={item.composite_score}
                          ageHours={item.age_hours}
                          breakdown={item.breakdown}
                        />
                      </td>

                      <td className="py-2.5 px-3">
                        <Badge variant={statusVariant}>{item.verification_status}</Badge>
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onInspectSighting?.(item.sighting_id)}
                          className="h-7 px-2.5 text-xs"
                        >
                          <Eye className="w-3.5 h-3.5 mr-1" />
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  )
}
