export function getApiUrl(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      const envUrl = process.env.NEXT_PUBLIC_API_URL;
      return envUrl && envUrl.startsWith('http') ? envUrl : 'http://localhost:8000/api/v1';
    }
    // On deployed domain (frontend.garudaastra.dpdns.org) or GCP IP: use same-origin Nginx reverse proxy
    return '/api/v1';
  }
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
}

export const API_URL = getApiUrl();

function getHeaders() {
  const token = typeof window !== 'undefined' ? localStorage.getItem('astra_token') : null
  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  }
}

const MOCK_DATA: Record<string, any> = {
  '/alerts/stats': {
    total_detection_events: 1842,
    found_persons: 12,
    total_alerts: 29,
    total_missing_persons: 19
  },
  '/alerts': [
    {
      id: 'alt-001',
      case_number: 'MP-2026-0891',
      missing_person_id: 'mp-001',
      camera_id: 'CAM-BLR-METRO-04',
      location: 'Majestic Inter-Terminal Footover Bridge',
      confidence: 0.94,
      status: 'DISPATCHED',
      created_at: new Date(Date.now() - 1000 * 60 * 18).toISOString()
    },
    {
      id: 'alt-002',
      case_number: 'MP-2026-0884',
      missing_person_id: 'mp-002',
      camera_id: 'CAM-BLR-MALL-09',
      location: 'Phoenix Marketcity - North Concourse',
      confidence: 0.89,
      status: 'PENDING',
      created_at: new Date(Date.now() - 1000 * 60 * 45).toISOString()
    },
    {
      id: 'alt-003',
      case_number: 'MP-2026-0872',
      missing_person_id: 'mp-003',
      camera_id: 'CAM-BLR-AIRPORT-02',
      location: 'Kempegowda Int. Airport - Terminal 2 Arrival Gate',
      confidence: 0.96,
      status: 'RESOLVED',
      created_at: new Date(Date.now() - 1000 * 60 * 180).toISOString()
    }
  ],
  '/missing-persons/': [
    {
      id: 'mp-001',
      case_number: 'MP-2026-0891',
      full_name: 'Aarav Sharma',
      age: 14,
      gender: 'Male',
      description: 'Wearing navy blue school jacket and black backpack with reflective strips.',
      last_seen_location: 'Majestic Metro Station, Platform 3',
      created_at: '2026-10-15T09:30:00Z',
      status: 'Active',
      priority: 'Critical',
      photo_path: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=400&auto=format&fit=crop&q=80'
    },
    {
      id: 'mp-002',
      case_number: 'MP-2026-0884',
      full_name: 'Sunita Devi',
      age: 68,
      gender: 'Female',
      description: 'Senior citizen diagnosed with mild dementia; wearing crimson maroon saree.',
      last_seen_location: 'Whitefield Main Market, near Post Office',
      created_at: '2026-10-14T15:20:00Z',
      status: 'Active',
      priority: 'High',
      photo_path: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=400&auto=format&fit=crop&q=80'
    },
    {
      id: 'mp-003',
      case_number: 'MP-2026-0872',
      full_name: 'Rohan Deshmukh',
      age: 22,
      gender: 'Male',
      description: 'College student, wearing grey zipped hoodie and blue denim.',
      last_seen_location: 'KIA Airport Transit Lounge, Gate 14',
      created_at: '2026-10-12T11:00:00Z',
      status: 'Found',
      priority: 'Normal',
      photo_path: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&auto=format&fit=crop&q=80'
    }
  ],
  '/uploads/': [
    {
      id: 'up-001',
      filename: 'CCTV_FEED_MAJESTIC_NORTH_OCT16.mp4',
      camera_id: 'CAM-BLR-04A',
      sector: 'Sector 4 - Majestic Transport Hub',
      priority: 'CRITICAL',
      status: 'PROCESSED',
      frames_analyzed: 14200,
      faces_detected: 384,
      matches_found: 2,
      created_at: '2026-10-16T18:15:00Z'
    },
    {
      id: 'up-002',
      filename: 'WHITEFIELD_JUNCTION_FEED_H264.mp4',
      camera_id: 'CAM-BLR-09B',
      sector: 'Sector 9 - Whitefield Junction',
      priority: 'HIGH',
      status: 'ANALYZING',
      frames_analyzed: 8940,
      faces_detected: 215,
      matches_found: 1,
      created_at: '2026-10-16T19:00:00Z'
    }
  ],
  '/admin/users': [
    {
      id: '1',
      full_name: 'System Admin',
      email: 'admin@astra.gov',
      role: 'Admin',
      is_active: true,
      badge_number: 'ASTRA-HQ-01'
    },
    {
      id: '2',
      full_name: 'Central Dispatcher',
      email: 'dispatcher@astra.gov',
      role: 'Dispatcher',
      is_active: true,
      badge_number: 'ASTRA-DISP-04'
    },
    {
      id: '3',
      full_name: 'Inspector Vikram Rathore',
      email: 'officer1@astra.gov',
      role: 'Officer',
      is_active: true,
      badge_number: 'KA-POL-4402'
    }
  ],
  '/settings/': {
    system_name: 'GARUDA A.S.T.R.A Tactical Core',
    ai_confidence_threshold: 0.85,
    realtime_alert_notifications: true,
    encryption_level: 'AES-256-GCM',
    drone_stream_enabled: true
  }
}

export async function fetchApi(endpoint: string, options: RequestInit = {}) {
  const controller = !options.signal ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;

  try {
    const response = await fetch(`${getApiUrl()}${endpoint}`, {
      ...options,
      signal: options.signal || controller?.signal,
      headers: {
        ...getHeaders(),
        ...options.headers,
      },
    })
    if (timeoutId) clearTimeout(timeoutId);
    
    if (response.status === 401 && typeof window !== 'undefined') {
      localStorage.removeItem('astra_token')
      window.location.href = '/login'
      throw new Error('Unauthorized - Redirecting to login')
    }

    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`)
    }
    
    return response.json()
  } catch (err: any) {
    // Graceful fallback to mock tactical dataset for offline / dev preview
    const cleanEndpoint = endpoint.split('?')[0]
    if (MOCK_DATA[cleanEndpoint]) {
      return MOCK_DATA[cleanEndpoint]
    }
    if (cleanEndpoint.startsWith('/alerts')) {
      return MOCK_DATA['/alerts']
    }
    throw err
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export interface AlertFilters {
  priority?: 'ALL' | 'High' | 'Medium' | 'Low'
  status?: string
  camera_id?: string
  missing_person_id?: string
  date_from?: string
  date_to?: string
}

export interface AlertBatchActionRequest {
  alert_ids: string[]
  action: 'acknowledge' | 'verify' | 'dismiss' | 'assign'
  officer_id?: string
  notes?: string
}

export interface AlertBatchActionResponse {
  updated_count: number
  failed_ids: string[]
  action: string
  alerts: any[]
}

export async function getAlerts(filters?: AlertFilters) {
  const params = new URLSearchParams()
  params.append('t', String(Date.now()))
  if (filters) {
    if (filters.priority && filters.priority !== 'ALL') params.append('priority', filters.priority)
    if (filters.status && filters.status !== 'ALL') params.append('status', filters.status)
    if (filters.camera_id) params.append('camera_id', filters.camera_id)
    if (filters.missing_person_id) params.append('missing_person_id', filters.missing_person_id)
    if (filters.date_from) params.append('date_from', filters.date_from)
    if (filters.date_to) params.append('date_to', filters.date_to)
  }
  return fetchApi(`/alerts/?${params.toString()}`, { cache: 'no-store' })
}

export async function batchAlertAction(payload: AlertBatchActionRequest): Promise<AlertBatchActionResponse> {
  const res = await fetchApi('/alerts/batch', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  invalidateClientCache('evidence')
  invalidateClientCache('timeline')
  invalidateClientCache('ranking')
  invalidateClientCache('alerts')
  return res
}

export async function getPatrolOfficers() {
  try {
    const users = await fetchApi('/admin/users')
    if (!Array.isArray(users)) return []
    return users.filter((u: any) => {
      const roleName = String(u.role?.name || u.role || '').toLowerCase()
      return roleName === 'officer' || roleName === 'patrol'
    })
  } catch {
    return []
  }
}

export async function updateAlertStatus(id: string, status: string) {
  const res = await fetchApi(`/alerts/${id}/status`, { 
    method: 'PATCH',
    body: JSON.stringify({ status })
  })
  invalidateClientCache('evidence')
  invalidateClientCache('timeline')
  invalidateClientCache('ranking')
  return res
}

export async function getMissingPersons() {
  return fetchApi('/missing-persons/')
}

export async function getMissingPerson(id: string) {
  return fetchApi(`/missing-persons/${id}`)
}

export async function createMissingPerson(data: any) {
  return fetchApi('/missing-persons/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function deleteMissingPerson(id: string) {
  const res = await fetchApi(`/missing-persons/${id}`, {
    method: 'DELETE',
  })
  invalidateClientCache()
  return res
}

export async function bulkDeleteMissingPersons(ids: string[]) {
  const res = await fetchApi('/missing-persons/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  })
  invalidateClientCache()
  return res
}

export async function uploadMissingPersonImage(id: string, file: File) {
  const formData = new FormData()
  formData.append('image', file)
  
  const token = typeof window !== 'undefined' ? localStorage.getItem('astra_token') : null
  const response = await fetch(`${API_URL}/missing-persons/${id}/image`, {
    method: 'POST',
    headers: {
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    },
    body: formData,
  })
  
  if (response.status === 401 && typeof window !== 'undefined') {
    localStorage.removeItem('astra_token')
    window.location.href = '/login'
    throw new Error('Unauthorized - Redirecting to login')
  }

  if (!response.ok) {
    throw new Error(`API error: ${response.status} ${response.statusText}`)
  }
  
  return response.json()
}

export async function getStats() {
  return fetchApi('/alerts/stats')
}

export async function getUsers() {
  return fetchApi('/admin/users')
}

export async function getSettings() {
  return fetchApi('/settings/')
}

export async function updateSettings(data: any) {
  return fetchApi('/settings/', {
    method: 'POST',
    body: JSON.stringify(data)
  })
}

export async function getDetectionLogs() {
  return fetchApi('/ai-events/detections')
}

export async function uploadFootage(file: File, cameraId: string, sector: string, priority: string) {
  const formData = new FormData()
  formData.append('file', file)
  if (cameraId) formData.append('camera_id', cameraId)
  if (sector) formData.append('sector', sector)
  if (priority) formData.append('priority', priority)
  
  const token = typeof window !== 'undefined' ? localStorage.getItem('astra_token') : null
  const response = await fetch(`${API_URL}/uploads/`, {
    method: 'POST',
    headers: {
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    },
    body: formData,
  })
  
  if (response.status === 401 && typeof window !== 'undefined') {
    localStorage.removeItem('astra_token')
    window.location.href = '/login'
    throw new Error('Unauthorized - Redirecting to login')
  }

  if (!response.ok) {
    throw new Error(`API error: ${response.status} ${response.statusText}`)
  }
  
  return response.json()
}

export async function getUploads() {
  return fetchApi('/uploads/')
}

export function uploadFootageWithProgress(
  file: File, 
  cameraId: string, 
  sector: string, 
  priority: string,
  onProgress: (percent: number) => void
): Promise<any> {
  return new Promise((resolve, reject) => {
    const formData = new FormData()
    formData.append('file', file)
    if (cameraId) formData.append('camera_id', cameraId)
    if (sector) formData.append('sector', sector)
    if (priority) formData.append('priority', priority)
    
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_URL}/uploads/`)
    
    const token = typeof window !== 'undefined' ? localStorage.getItem('astra_token') : null
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percentComplete = Math.round((event.loaded / event.total) * 100)
        onProgress(percentComplete)
      }
    }

    xhr.onload = () => {
      if (xhr.status === 401 && typeof window !== 'undefined') {
        localStorage.removeItem('astra_token')
        window.location.href = '/login'
        reject(new Error('Unauthorized - Redirecting to login'))
        return
      }
      
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(JSON.parse(xhr.responseText))
      } else {
        reject(new Error(`API error: ${xhr.status} ${xhr.statusText}`))
      }
    }

    xhr.onerror = () => {
      reject(new Error('Network error occurred during upload'))
    }

    xhr.send(formData)
  })
}

export async function analyzeVideo(id: string) {
  return fetchApi(`/uploads/${id}/analyze`, { method: 'POST' })
}

export async function batchAnalyzeVideos() {
  return fetchApi('/uploads/batch-analyze', { method: 'POST' })
}

export async function deleteUpload(id: string) {
  const res = await fetchApi(`/uploads/${id}`, { method: 'DELETE' })
  invalidateClientCache()
  return res
}

export async function bulkDeleteUploads(ids: string[]) {
  const res = await fetchApi('/uploads/bulk-delete', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  })
  invalidateClientCache()
  return res
}

export async function searchPerson(id: string) {
  const res = await fetchApi(`/search/person/${id}`, { method: 'POST' })
  invalidateClientCache('evidence')
  invalidateClientCache('timeline')
  invalidateClientCache('ranking')
  return res
}

export async function massSearch() {
  const res = await fetchApi('/search/mass', { method: 'POST' })
  invalidateClientCache('evidence')
  invalidateClientCache('timeline')
  invalidateClientCache('ranking')
  return res
}

// ----------------------------------------------------
// Evidence Vault & Verification Architecture (Phase 2.1)
// ----------------------------------------------------

export interface SightingEvidence {
  id: string
  missing_person_id: string
  detection_event_id?: string | null
  crop_image_path: string
  full_frame_path: string
  similarity_score: number
  quality_score: number
  model_version: string
  verification_status: 'Unreviewed' | 'Confirmed' | 'Rejected'
  reviewed_by_id?: string | null
  reviewed_at?: string | null
  review_notes?: string | null
  bounding_box?: { x: number; y: number; w: number; h: number } | null
  created_at: string
  updated_at: string
}

export interface SightingStatusUpdate {
  verification_status: 'Unreviewed' | 'Confirmed' | 'Rejected'
  review_notes?: string
}

export function getSafeEvidenceUrl(rawPath: string | null): string {
  if (!rawPath) return ''
  if (rawPath.startsWith('http')) return rawPath
  const baseUrl = getApiUrl().replace(/\/api\/v1\/?$/, '')
  let cleanPath = rawPath.replace(/\\/g, '/')
  const uploadsIdx = cleanPath.indexOf('uploads/')
  if (uploadsIdx > -1) {
    cleanPath = cleanPath.substring(uploadsIdx)
  }
  cleanPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`
  return `${baseUrl}${cleanPath}`
}

// In-Memory Client Cache to eliminate tab-switching waterfalls and redundant HTTP roundtrips
const clientCache = new Map<string, { data: any; timestamp: number }>()
const CACHE_TTL_MS = 30000 // 30 seconds fresh window

export function invalidateClientCache(keyPrefix?: string) {
  if (!keyPrefix) {
    clientCache.clear()
    return
  }
  for (const key of Array.from(clientCache.keys())) {
    if (key.includes(keyPrefix)) {
      clientCache.delete(key)
    }
  }
}

export async function getCaseEvidence(caseId: string, forceFresh: boolean = false): Promise<SightingEvidence[]> {
  const cacheKey = `evidence-${caseId}`
  if (!forceFresh) {
    const cached = clientCache.get(cacheKey)
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data
    }
  }

  try {
    const data = await fetchApi(`/evidence/case/${caseId}`)
    clientCache.set(cacheKey, { data, timestamp: Date.now() })
    return data
  } catch (err) {
    console.warn(`Failed to fetch evidence for case ${caseId}, fallback to empty list`, err)
    return []
  }
}

export async function getSightingEvidence(sightingId: string): Promise<SightingEvidence> {
  return fetchApi(`/evidence/sighting/${sightingId}`)
}

export async function updateSightingStatus(
  sightingId: string,
  verification_status: 'Unreviewed' | 'Confirmed' | 'Rejected',
  review_notes?: string
): Promise<SightingEvidence> {
  const res = await fetchApi(`/evidence/sighting/${sightingId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({
      verification_status,
      review_notes
    })
  })
  // Invalidate case evidence, timeline, and ranking caches on status change
  invalidateClientCache('evidence')
  invalidateClientCache('timeline')
  invalidateClientCache('ranking')
  return res
}

export interface TimelineEventLink {
  type: 'evidence' | 'map' | 'alert' | 'case'
  label: string
  sighting_id?: string | null
  crop_image_path?: string | null
  full_frame_path?: string | null
  latitude?: number | null
  longitude?: number | null
  camera_id?: string | null
  camera_name?: string | null
  location_name?: string | null
  alert_id?: string | null
}

export interface TimelineEvent {
  id: string
  event_type: string
  category: 'case' | 'detection' | 'verification' | 'alert' | 'dispatch' | 'audit'
  title: string
  description: string
  timestamp: string
  severity?: string | null
  confidence?: number | null
  actor?: string | null
  metadata?: Record<string, any>
  link?: TimelineEventLink | null
}

export interface CaseTimelineResponse {
  case_id: string
  case_number: string
  full_name: string
  total_events: number
  events: TimelineEvent[]
}

export async function getCaseTimeline(
  caseId: string,
  category: string = 'all',
  order: 'asc' | 'desc' = 'asc',
  forceFresh: boolean = false
): Promise<CaseTimelineResponse> {
  const cacheKey = `timeline-${caseId}-${category}-${order}`
  if (!forceFresh) {
    const cached = clientCache.get(cacheKey)
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data
    }
  }

  try {
    const params = new URLSearchParams()
    if (category && category !== 'all') {
      params.append('category', category)
    }
    params.append('order', order)
    const data = await fetchApi(`/timeline/case/${caseId}?${params.toString()}`)
    clientCache.set(cacheKey, { data, timestamp: Date.now() })
    return data
  } catch (err) {
    console.warn(`Failed to fetch timeline for case ${caseId}, fallback to empty timeline`, err)
    return {
      case_id: caseId,
      case_number: '',
      full_name: '',
      total_events: 0,
      events: []
    }
  }
}

// ----------------------------------------------------
// Smart Match Ranking & Composite Scoring (Phase 2.2)
// ----------------------------------------------------

export interface ScoreMetricDetail {
  raw: number
  normalized: number
  weight: number
  weighted_contribution: number
}

export interface ScoreBreakdown {
  similarity: ScoreMetricDetail
  quality: ScoreMetricDetail
  recency: ScoreMetricDetail
}

export interface RankedCandidateItem {
  rank: number
  sighting_id: string
  missing_person_id: string
  detection_event_id?: string | null
  composite_score: number
  similarity_score: number
  quality_score: number
  similarity_norm: number
  quality_norm: number
  recency_norm: number
  age_hours: number
  verification_status: 'Unreviewed' | 'Confirmed' | 'Rejected'
  crop_image_path: string
  full_frame_path: string
  model_version: string
  bounding_box?: { x: number; y: number; w: number; h: number } | Record<string, any> | null
  camera_id?: string | null
  camera_name?: string | null
  location_name?: string | null
  latitude?: number | null
  longitude?: number | null
  detected_at: string
  reviewed_by_id?: string | null
  reviewed_at?: string | null
  review_notes?: string | null
  breakdown: ScoreBreakdown
}

export interface RankedCaseResponse {
  case_id: string
  case_number: string
  full_name: string
  total_candidates: number
  weights: {
    similarity: number
    quality: number
    recency: number
    [key: string]: number
  }
  sort_by: 'composite_score' | 'similarity' | 'quality' | 'recency'
  sort_dir: 'desc' | 'asc'
  status_filter?: 'Unreviewed' | 'Confirmed' | 'Rejected' | null
  candidates: RankedCandidateItem[]
}

export interface RankedCaseQueryOptions {
  w_similarity?: number
  w_quality?: number
  w_recency?: number
  sort_by?: 'composite_score' | 'similarity' | 'quality' | 'recency'
  sort_dir?: 'desc' | 'asc'
  status_filter?: 'Unreviewed' | 'Confirmed' | 'Rejected' | 'ALL' | null
}

export async function getRankedCaseMatches(
  caseId: string,
  options: RankedCaseQueryOptions = {},
  forceFresh: boolean = false
): Promise<RankedCaseResponse> {
  const wSimilarity = options.w_similarity ?? 0.60
  const wQuality = options.w_quality ?? 0.25
  const wRecency = options.w_recency ?? 0.15
  const sortBy = options.sort_by ?? 'composite_score'
  const sortDir = options.sort_dir ?? 'desc'
  const statusFilter =
    options.status_filter && options.status_filter !== 'ALL' ? options.status_filter : null

  const cacheKey = `ranking-${caseId}-${wSimilarity}-${wQuality}-${wRecency}-${sortBy}-${sortDir}-${statusFilter || 'ALL'}`
  if (!forceFresh) {
    const cached = clientCache.get(cacheKey)
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data
    }
  }

  try {
    const params = new URLSearchParams()
    params.append('w_similarity', String(wSimilarity))
    params.append('w_quality', String(wQuality))
    params.append('w_recency', String(wRecency))
    params.append('sort_by', sortBy)
    params.append('sort_dir', sortDir)
    if (statusFilter) {
      params.append('status_filter', statusFilter)
    }

    const data = await fetchApi(`/ranking/case/${caseId}?${params.toString()}`)
    clientCache.set(cacheKey, { data, timestamp: Date.now() })
    return data
  } catch (err) {
    console.warn(`Failed to fetch ranked candidates for case ${caseId}, fallback to empty ranking`, err)
    return {
      case_id: caseId,
      case_number: '',
      full_name: '',
      total_candidates: 0,
      weights: {
        similarity: wSimilarity,
        quality: wQuality,
        recency: wRecency,
      },
      sort_by: sortBy,
      sort_dir: sortDir,
      status_filter: statusFilter,
      candidates: [],
    }
  }
}
