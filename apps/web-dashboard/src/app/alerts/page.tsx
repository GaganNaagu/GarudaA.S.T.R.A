"use client"

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import {
  Clock,
  ShieldAlert,
  CheckCircle,
  XCircle,
  Eye,
  User,
  Camera,
} from 'lucide-react'
import { useToast } from '@/components/ui/Toast'
import {
  getAlerts,
  updateAlertStatus,
  batchAlertAction,
  getPatrolOfficers,
  getSafeEvidenceUrl,
} from '@/lib/api'
import { useWebSocket } from '@/lib/websocket'
import {
  AlertFilterBar,
  TriageAlert,
  PriorityTier,
  PriorityFilter,
  StatusFilter,
  ViewMode,
  SortMode,
} from '@/components/alerts/AlertFilterBar'
import { AlertGroupView } from '@/components/alerts/AlertGroupView'
import { BatchActionBar } from '@/components/alerts/BatchActionBar'

function fallbackPriorityTier(confNum: number, status: string): PriorityTier {
  if (status === 'Rejected') return 'Low'
  if (status === 'Verified' || confNum >= 75) return 'High'
  if (confNum >= 50) return 'Medium'
  return 'Low'
}

function mapAlert(a: any): TriageAlert {
  const rawScore = a.detection_event?.confidence_score
  let confNum = 0
  let confText = '—'
  if (rawScore != null) {
    const num = typeof rawScore === 'number' ? rawScore : parseFloat(rawScore)
    confNum = num > 1 ? num : num * 100
    confText = `${confNum.toFixed(0)}%`
  }

  const normalizedStatus =
    a.status === 'pending' || a.status === 'Pending'
      ? 'Pending'
      : a.status === 'Verified' || a.status === 'Confirmed'
      ? 'Verified'
      : a.status === 'Acknowledged'
      ? 'Acknowledged'
      : a.status === 'Rejected False Positive' || a.status === 'Rejected' || a.status === 'FALSE ALARM'
      ? 'Rejected'
      : a.status

  const priorityTier: PriorityTier =
    a.priority_tier === 'High' || a.priority_tier === 'Medium' || a.priority_tier === 'Low'
      ? a.priority_tier
      : fallbackPriorityTier(confNum, normalizedStatus)

  const cameraId = a.detection_event?.camera_id ? String(a.detection_event.camera_id) : null
  const cameraName =
    a.camera_name || (cameraId ? `CAM-${cameraId.substring(0, 6).toUpperCase()}` : 'CAM-01')

  return {
    id: String(a.id),
    personId: a.missing_person?.id ? String(a.missing_person.id) : a.missing_person_id ? String(a.missing_person_id) : null,
    personName: a.missing_person?.full_name ?? 'Unknown Subject',
    caseNumber: a.missing_person?.case_number ?? '—',
    confidence: confText,
    confidenceNum: confNum,
    compositeScore: typeof a.composite_score === 'number' ? a.composite_score : null,
    status: normalizedStatus,
    priorityTier,
    priorityReason: a.priority_reason || `${priorityTier} triage tier (${confText} match)`,
    rawTime: a.created_at,
    time: new Date(a.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    cameraId,
    camera: cameraName,
    cropImagePath: a.detection_event?.image_path ?? null,
    personImagePath: a.missing_person?.photo_path ?? null,
    assignments: a.assignments || [],
  }
}

const TIER_ORDER: Record<PriorityTier, number> = { High: 0, Medium: 1, Low: 2 }

export default function AlertsPage() {
  const { toast } = useToast()
  const [alerts, setAlerts] = useState<TriageAlert[]>([])
  const [officers, setOfficers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isBatchSubmitting, setIsBatchSubmitting] = useState(false)

  // Multi-attribute filters & view state
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('ALL')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')
  const [cameraFilter, setCameraFilter] = useState<string>('ALL')
  const [personFilter, setPersonFilter] = useState<string>('ALL')
  const [dateFrom, setDateFrom] = useState<string>('')
  const [dateTo, setDateTo] = useState<string>('')
  const [sortMode, setSortMode] = useState<SortMode>('priority')
  const [viewMode, setViewMode] = useState<ViewMode>('flat')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const { lastMessage } = useWebSocket()

  const fetchAlerts = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true)
      else setIsRefreshing(true)
      const data = await getAlerts()
      setAlerts((prev) => {
        const fetched = (Array.isArray(data) ? data : []).map(mapAlert)
        const fetchedIds = new Set(fetched.map((a) => a.id))
        const uncommitted = prev.filter((a) => !fetchedIds.has(a.id))
        return [...uncommitted, ...fetched]
      })
    } catch (err) {
      console.error('Failed to fetch alerts', err)
    } finally {
      setLoading(false)
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchAlerts(false)
    getPatrolOfficers().then((list) => setOfficers(list))
  }, [fetchAlerts])

  useEffect(() => {
    if (!lastMessage) return
    if (lastMessage.event === 'possible_match_detected') {
      const d = lastMessage.data || (lastMessage.alert_id ? lastMessage : null)
      if (!d || !d.alert_id) {
        setTimeout(() => fetchAlerts(true), 300)
        return
      }
      const rawConf = typeof d.confidence === 'number' ? d.confidence : parseFloat(d.confidence || '0')
      const confPercent = rawConf > 1 ? Math.round(rawConf) : Math.round(rawConf * 100)
      const tier = fallbackPriorityTier(confPercent, 'Pending')
      const optimistic: TriageAlert = {
        id: String(d.alert_id),
        personId: d.person_id ? String(d.person_id) : null,
        personName: d.person_name || 'Possible Target Match',
        caseNumber: d.case_number || 'AUTO',
        confidence: `${confPercent}%`,
        confidenceNum: confPercent,
        compositeScore: null,
        status: 'Pending',
        priorityTier: tier,
        priorityReason: `Live detection (${confPercent}% match)`,
        rawTime: new Date().toISOString(),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        cameraId: d.camera_id ? String(d.camera_id) : null,
        camera: d.camera_id ? String(d.camera_id).substring(0, 16) : 'CAM-LIVE-SECTOR',
        cropImagePath: d.crop_image_path ?? null,
        personImagePath: d.image_path ?? null,
        assignments: [],
      }
      setAlerts((prev) => [optimistic, ...prev.filter((a) => a.id !== optimistic.id)])
      setTimeout(() => fetchAlerts(true), 1500)
    } else if (lastMessage.event === 'alert_status_updated') {
      const updatedAlert = mapAlert(lastMessage.data)
      setAlerts((prev) => prev.map((a) => (a.id === updatedAlert.id ? updatedAlert : a)))
    } else if (lastMessage.event === 'alerts_batch_updated') {
      fetchAlerts(true)
    }
  }, [lastMessage, fetchAlerts])

  const handleConfirm = async (id: string) => {
    try {
      await updateAlertStatus(id, 'Verified')
      setAlerts((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: 'Verified', priorityTier: 'High' } : a))
      )
      toast('Alert confirmed as verified sighting lead', 'success')
    } catch {
      toast('Failed to confirm alert status', 'error')
    }
  }

  const handleDismiss = async (id: string) => {
    try {
      await updateAlertStatus(id, 'Rejected False Positive')
      setAlerts((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: 'Rejected', priorityTier: 'Low' } : a))
      )
      toast('Alert flagged as false positive', 'warning')
    } catch {
      toast('Failed to dismiss alert', 'error')
    }
  }

  const cameras = useMemo(() => {
    const map = new Map<string, string>()
    for (const a of alerts) {
      const key = a.cameraId || a.camera
      if (!map.has(key)) map.set(key, a.camera)
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }))
  }, [alerts])

  const persons = useMemo(() => {
    const map = new Map<string, string>()
    for (const a of alerts) {
      const key = a.personId || a.personName
      if (!map.has(key)) map.set(key, a.personName)
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }))
  }, [alerts])

  const priorityCounts = useMemo(() => {
    const counts: Record<PriorityFilter, number> = {
      ALL: alerts.length,
      High: 0,
      Medium: 0,
      Low: 0,
    }
    for (const a of alerts) {
      counts[a.priorityTier] = (counts[a.priorityTier] || 0) + 1
    }
    return counts
  }, [alerts])

  const filteredAlerts = useMemo(() => {
    let result = alerts
    if (priorityFilter !== 'ALL') {
      result = result.filter((a) => a.priorityTier === priorityFilter)
    }
    if (statusFilter !== 'ALL') {
      result = result.filter((a) => a.status === statusFilter)
    }
    if (cameraFilter !== 'ALL') {
      result = result.filter((a) => (a.cameraId || a.camera) === cameraFilter)
    }
    if (personFilter !== 'ALL') {
      result = result.filter((a) => (a.personId || a.personName) === personFilter)
    }
    if (dateFrom) {
      const fromTs = new Date(`${dateFrom}T00:00:00`).getTime()
      result = result.filter((a) => new Date(a.rawTime).getTime() >= fromTs)
    }
    if (dateTo) {
      const toTs = new Date(`${dateTo}T23:59:59`).getTime()
      result = result.filter((a) => new Date(a.rawTime).getTime() <= toTs)
    }

    return [...result].sort((a, b) => {
      if (sortMode === 'priority') {
        const tierDiff = TIER_ORDER[a.priorityTier] - TIER_ORDER[b.priorityTier]
        if (tierDiff !== 0) return tierDiff
      }
      const ta = new Date(a.rawTime).getTime()
      const tb = new Date(b.rawTime).getTime()
      return sortMode === 'oldest' ? ta - tb : tb - ta
    })
  }, [alerts, priorityFilter, statusFilter, cameraFilter, personFilter, dateFrom, dateTo, sortMode])

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleGroupSelection = (ids: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      const allSelected = ids.every((id) => next.has(id))
      if (allSelected) {
        ids.forEach((id) => next.delete(id))
      } else {
        ids.forEach((id) => next.add(id))
      }
      return next
    })
  }

  const handleBatchAction = async (
    action: 'acknowledge' | 'verify' | 'dismiss' | 'assign',
    officerId?: string
  ) => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    setIsBatchSubmitting(true)
    try {
      const res = await batchAlertAction({
        alert_ids: ids,
        action,
        officer_id: officerId,
      })
      toast(`Batch ${action} applied to ${res.updated_count} alert(s)`, 'success')
      setSelectedIds(new Set())
      await fetchAlerts(true)
    } catch (err: any) {
      toast(err.message || `Batch ${action} failed`, 'error')
    } finally {
      setIsBatchSubmitting(false)
    }
  }

  const renderAlertCard = (alert: TriageAlert) => {
    const isSelected = selectedIds.has(alert.id)
    const priorityVariant =
      alert.priorityTier === 'High'
        ? 'destructive'
        : alert.priorityTier === 'Medium'
        ? 'warning'
        : 'info'

    const cropUrl = getSafeEvidenceUrl(alert.cropImagePath)
    const personUrl = getSafeEvidenceUrl(alert.personImagePath)

    return (
      <Card
        key={alert.id}
        className={`flex flex-col justify-between transition-all ${
          isSelected ? 'ring-2 ring-primary border-primary/60' : ''
        }`}
      >
        <div>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  aria-label={`Select alert ${alert.id}`}
                  checked={isSelected}
                  onChange={() => toggleSelection(alert.id)}
                  className="w-4 h-4 rounded border-border accent-primary cursor-pointer"
                />
                <Badge variant={priorityVariant}>{alert.priorityTier}</Badge>
                <Badge
                  variant={
                    alert.status === 'Verified'
                      ? 'success'
                      : alert.status === 'Pending'
                      ? 'warning'
                      : 'secondary'
                  }
                >
                  {alert.status}
                </Badge>
              </div>
              <span className="text-[11px] font-mono text-muted-foreground">
                #{alert.id.substring(0, 8)}
              </span>
            </div>

            <CardTitle className="text-base text-foreground font-semibold">
              {alert.personName}
            </CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-1.5 mt-0.5 font-mono text-[11px]">
              <Clock className="w-3 h-3 text-muted-foreground" />
              <span>{alert.time}</span>
              <span>·</span>
              <span>{alert.camera}</span>
              <span>·</span>
              <span>{alert.caseNumber}</span>
            </CardDescription>
            <p className="text-[11px] text-muted-foreground mt-1 truncate" title={alert.priorityReason}>
              {alert.priorityReason}
            </p>
          </CardHeader>

          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2 aspect-[16/9] rounded-lg overflow-hidden bg-secondary/40 border border-border">
              <div className="relative bg-black/40 flex items-center justify-center overflow-hidden">
                {cropUrl ? (
                  <img src={cropUrl} alt="CCTV Crop" className="w-full h-full object-cover" />
                ) : (
                  <Camera className="w-6 h-6 text-muted-foreground opacity-40" />
                )}
                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-background/80 text-[9px] font-mono font-bold text-muted-foreground uppercase border border-border">
                  Live Sighting
                </span>
              </div>

              <div className="relative bg-black/40 flex items-center justify-center overflow-hidden">
                {personUrl ? (
                  <img
                    src={personUrl}
                    alt="Dossier Reference"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-6 h-6 text-muted-foreground opacity-40" />
                )}
                <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-background/80 text-[9px] font-mono font-bold text-primary uppercase border border-border">
                  {alert.compositeScore != null
                    ? `${alert.compositeScore.toFixed(0)}% Comp`
                    : `${alert.confidence} Match`}
                </span>
              </div>
            </div>
          </CardContent>
        </div>

        <CardFooter className="pt-3">
          {alert.status === 'Pending' || alert.status === 'Acknowledged' ? (
            <div className="flex items-center gap-2 w-full">
              <Button size="sm" className="flex-1 text-xs" onClick={() => handleConfirm(alert.id)}>
                <CheckCircle className="w-3.5 h-3.5 mr-1.5" />
                Confirm Lead
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-xs"
                onClick={() => handleDismiss(alert.id)}
              >
                <XCircle className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
                Dismiss
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full text-xs text-muted-foreground font-mono">
              <span className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" />
                {alert.status === 'Verified' ? 'Lead Confirmed & Dispatched' : 'Flagged False Positive'}
              </span>
              <Badge variant="outline" className="text-[10px]">
                RESOLVED
              </Badge>
            </div>
          )}
        </CardFooter>
      </Card>
    )
  }

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-12">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Intelligent Alert Center
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Automated priority triage, multi-attribute filtering, subject grouping, and batch dispatch actions.
        </p>
      </div>

      <AlertFilterBar
        priorityFilter={priorityFilter}
        onPriorityChange={setPriorityFilter}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        cameraFilter={cameraFilter}
        onCameraChange={setCameraFilter}
        personFilter={personFilter}
        onPersonChange={setPersonFilter}
        dateFrom={dateFrom}
        onDateFromChange={setDateFrom}
        dateTo={dateTo}
        onDateToChange={setDateTo}
        sortMode={sortMode}
        onSortModeChange={setSortMode}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        cameras={cameras}
        persons={persons}
        priorityCounts={priorityCounts}
        onRefresh={() => fetchAlerts(true)}
        isRefreshing={isRefreshing}
      />

      <BatchActionBar
        selectedCount={selectedIds.size}
        totalVisibleCount={filteredAlerts.length}
        officers={officers}
        isSubmitting={isBatchSubmitting}
        onSelectAllVisible={() => setSelectedIds(new Set(filteredAlerts.map((a) => a.id)))}
        onClearSelection={() => setSelectedIds(new Set())}
        onBatchAction={handleBatchAction}
      />

      {loading ? (
        <div className="flex justify-center py-20 text-muted-foreground">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredAlerts.length === 0 ? (
        <div className="py-20 text-center border border-border rounded-xl bg-card">
          <ShieldAlert className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-sm font-semibold text-foreground">
            No alerts match the selected criteria
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Adjust priority, status, camera, or date filters to view additional detections.
          </p>
        </div>
      ) : viewMode === 'grouped' ? (
        <AlertGroupView
          alerts={filteredAlerts}
          selectedIds={selectedIds}
          onToggleGroup={toggleGroupSelection}
          renderCard={renderAlertCard}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredAlerts.map(renderAlertCard)}
        </div>
      )}
    </div>
  )
}
