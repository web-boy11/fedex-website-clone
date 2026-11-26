import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createServerFn } from '@tanstack/react-start'
import {
  shipments as initialShipments,
  type Shipment,
  type ShipmentPayment,
  type TrackingStatus,
  type TrackingEvent,
} from '@/lib/site-data'

const STORAGE_KEY = 'fedex_shipments_store_v1'
const UPDATE_EVENT = 'fedex_shipments_updated'
const DEFAULT_TRADEENERGY_API = 'https://tradeenergyhub.com'

export type CreateShipmentInput = {
  trackingNumber?: string
  senderName: string
  senderCompany?: string
  senderEmail?: string
  senderStreet: string
  senderCity: string
  senderState?: string
  senderZip: string
  recipientName: string
  recipientCompany?: string
  recipientEmail?: string
  recipientPhone?: string
  recipientStreet: string
  recipientCity: string
  recipientState?: string
  recipientZip: string
  weight: string
  service: string
  signatureRequired: boolean
  itemDescription?: string
  sourcePlatform?: 'fedex' | 'tradeenergyhub'
  orderNumber?: string
  payment?: ShipmentPayment
}

export type SyncedManifestPayload = {
  trackingNumber: string
  orderNumber?: string
  itemName?: string
  recipientName?: string
  recipientEmail?: string
  recipientPhone?: string
  addressLine?: string
  city?: string
  state?: string
  postalCode?: string
  country?: string
  amount?: number
  paymentMethod?: string
  orderStatus?: string
  createdAt?: string
  notes?: string
}

// Accurate coordinates for major US & international hubs/regions
const CITY_COORDS: Array<[RegExp, [number, number]]> = [
  [/austin/i, [30.2672, -97.7431]],
  [/dallas|fort worth/i, [32.7767, -96.797]],
  [/houston/i, [29.7604, -95.3698]],
  [/new york|brooklyn|queens|manhattan|bronx|ny\b/i, [40.7128, -74.006]],
  [/los angeles|beverly|santa monica/i, [34.0522, -118.2437]],
  [/san francisco|oakland|san jose|palo alto|fremont/i, [37.7749, -122.4194]],
  [/chicago/i, [41.8781, -87.6298]],
  [/miami|fort lauderdale|orlando/i, [25.7617, -80.1918]],
  [/atlanta/i, [33.749, -84.388]],
  [/seattle|bellevue/i, [47.6062, -122.3321]],
  [/denver/i, [39.7392, -104.9903]],
  [/phoenix|scottsdale/i, [33.4484, -112.074]],
  [/boston/i, [42.3601, -71.0589]],
  [/memphis/i, [35.1495, -90.049]],
  [/las vegas|nevada/i, [36.1699, -115.1398]],
  [/washington|dc\b/i, [38.9072, -77.0369]],
  [/philadelphia/i, [39.9526, -75.1652]],
  [/detroit/i, [42.3314, -83.0458]],
  [/london|uk\b|united kingdom/i, [51.5074, -0.1278]],
  [/toronto|canada/i, [43.6532, -79.3832]],
  [/dubai|uae/i, [25.2048, 55.2708]],
  [/paris|france/i, [48.8566, 2.3522]],
  [/berlin|munich|germany/i, [52.52, 13.405]],
  [/lagos|abuja|nigeria/i, [6.5244, 3.3792]],
  [/sydney|melbourne|australia/i, [-33.8688, 151.2093]],
  [/tokyo|japan/i, [35.6762, 139.6503]],
]

const ZIP_PREFIX_COORDS: Record<string, [number, number]> = {
  '0': [42.3601, -71.0589], // Northeast / Boston
  '1': [40.7128, -74.006],  // NY / PA
  '2': [38.9072, -77.0369], // Mid-Atlantic / DC
  '3': [33.749, -84.388],   // Southeast / Atlanta
  '4': [39.9612, -82.9988], // Midwest / Ohio
  '5': [44.9778, -93.265],  // Upper Midwest / Minneapolis
  '6': [41.8781, -87.6298], // Central / Chicago
  '7': [30.2672, -97.7431], // South Central / Austin TX
  '8': [39.7392, -104.9903], // Mountain / Denver
  '9': [34.0522, -118.2437], // West Coast / LA
}

const defaultOriginCoords: [number, number] = [35.1495, -90.049] // Memphis TN World Hub
const teslaAustinHubCoords: [number, number] = [30.2223, -97.6171] // Austin TX Gigafactory Fulfillment
const defaultDestCoords: [number, number] = [40.7128, -74.006] // New York NY

export function resolveCoords(
  locationText?: string,
  zip?: string,
  fallback: [number, number] = defaultDestCoords,
): [number, number] {
  if (locationText) {
    for (const [pattern, coords] of CITY_COORDS) {
      if (pattern.test(locationText)) return coords
    }
  }
  const firstDigit = zip?.trim()[0]
  if (firstDigit && ZIP_PREFIX_COORDS[firstDigit]) {
    return ZIP_PREFIX_COORDS[firstDigit]
  }
  return fallback
}

export function normalizeTrackingCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase()
}

function loadShipmentsFromStorage(): Array<Shipment> {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === null) {
      return []
    }
    const parsed = JSON.parse(raw) as Array<Shipment>
    if (Array.isArray(parsed)) {
      return parsed
    }
    return []
  } catch {
    return []
  }
}

function saveShipmentsToStorage(shipments: Array<Shipment>) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(shipments))
    window.dispatchEvent(new Event(UPDATE_EVENT))
  } catch (err) {
    console.error('Failed to save shipments to storage:', err)
  }
}

/** Generate realistic 12-digit FedEx tracking number */
export function generateTrackingNumber(): string {
  const prefix = '79'
  let digits = ''
  for (let i = 0; i < 10; i++) {
    digits += Math.floor(Math.random() * 10).toString()
  }
  return prefix + digits
}

/** Generate unique official payment receipt ID */
export function generateReceiptId(): string {
  const year = new Date().getFullYear()
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase()
  return `RCP-${year}-${rand}`
}

export function getAllShipments(): Array<Shipment> {
  return loadShipmentsFromStorage()
}

export function findShipment(trackingNumber: string): Shipment | undefined {
  const clean = normalizeTrackingCode(trackingNumber).replace(/-/g, '')
  if (!clean) return undefined
  const stored = getAllShipments()
  const localMatch = stored.find(
    (s) =>
      normalizeTrackingCode(s.trackingNumber).replace(/-/g, '') === clean ||
      (s.orderNumber && normalizeTrackingCode(s.orderNumber).replace(/-/g, '') === clean),
  )
  if (localMatch) return localMatch

  // Fallback to built-in sample shipments so sample tracking numbers always resolve smoothly
  return initialShipments.find(
    (s) => normalizeTrackingCode(s.trackingNumber).replace(/-/g, '') === clean,
  )
}

export function upsertSyncedShipment(shipment: Shipment): Shipment {
  if (typeof window === 'undefined') return shipment
  const all = getAllShipments()
  const clean = normalizeTrackingCode(shipment.trackingNumber).replace(/-/g, '')
  const idx = all.findIndex(
    (s) => normalizeTrackingCode(s.trackingNumber).replace(/-/g, '') === clean,
  )
  if (idx >= 0) {
    all[idx] = { ...all[idx], ...shipment }
    saveShipmentsToStorage(all)
    return all[idx]
  }
  const updated = [shipment, ...all]
  saveShipmentsToStorage(updated)
  return shipment
}

/** Map a TradeEnergy Hub order/giveaway manifest into a rich FedEx Shipment */
export function manifestToShipment(m: SyncedManifestPayload): Shipment {
  const created = m.createdAt ? new Date(m.createdAt) : new Date()
  const dateStr = created.toLocaleDateString([], { month: 'short', day: 'numeric' })
  const timeStr = created.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const destinationParts = [m.city, m.state, m.country || 'US'].filter(Boolean)
  const destination = destinationParts.length > 0 ? destinationParts.join(', ') : 'Destination Facility, US'
  const fullDestAddress = [m.addressLine, m.city, m.state, m.postalCode, m.country]
    .filter(Boolean)
    .join(', ')

  let status: TrackingStatus
  let progress: number
  let estimatedDelivery: string

  switch (m.orderStatus) {
    case 'delivered':
      status = 'delivered'
      progress = 1.0
      estimatedDelivery = `Delivered · ${dateStr}`
      break
    case 'shipped':
      status = 'in-transit'
      progress = 0.65
      estimatedDelivery = 'Arriving in 1–2 business days · Priority Freight'
      break
    case 'processing':
      status = 'in-transit'
      progress = 0.42
      estimatedDelivery = 'In transit via FedEx Freight · Est. 2–3 business days'
      break
    case 'paid':
      status = 'in-transit'
      progress = 0.35
      estimatedDelivery = 'Dispatched from Austin Fulfillment · Est. 2–3 business days'
      break
    case 'cancelled':
      status = 'exception'
      progress = 0.2
      estimatedDelivery = 'Hold — Contact Dispatch'
      break
    default:
      status = 'label-created'
      progress = 0.22
      estimatedDelivery = 'Scheduled for Dispatch · Est. 3–4 business days'
  }

  const events: Array<TrackingEvent> = []
  if (status === 'delivered') {
    events.push({
      date: dateStr,
      time: timeStr,
      location: destination,
      description: 'Delivered — signed and handed over to recipient',
    })
  }
  if (status === 'in-transit' || status === 'delivered') {
    events.push({
      date: dateStr,
      time: timeStr,
      location: 'Memphis World Hub, TN',
      description: 'Departed FedEx Freight Hub — en route to destination terminal',
    })
  }
  events.push({
    date: dateStr,
    time: timeStr,
    location: 'Austin Fulfillment Center, TX',
    description: `Waybill registered & freight payment verified (${m.itemName || 'TradeEnergy Consignment'})`,
  })

  const isPaid = m.orderStatus === 'paid' || m.orderStatus === 'processing' || m.orderStatus === 'shipped' || m.orderStatus === 'delivered'

  return {
    trackingNumber: m.trackingNumber,
    orderNumber: m.orderNumber || m.trackingNumber,
    status,
    service: 'FedEx Priority Freight · Enclosed Carrier',
    estimatedDelivery,
    origin: 'Austin, TX, US',
    destination,
    weight: m.itemName?.toLowerCase().includes('model') || m.itemName?.toLowerCase().includes('cyber')
      ? '4,250 lb'
      : '48.0 lb',
    pieces: 1,
    signatureRequired: true,
    originCoords: teslaAustinHubCoords,
    destinationCoords: resolveCoords(fullDestAddress || destination, m.postalCode, defaultDestCoords),
    progress,
    events,
    senderName: 'TradeEnergy Hub Fulfillment',
    senderAddress: '1 Tesla Road, Austin, TX 78725, US',
    senderEmail: 'noreply@tradeenergy.app',
    recipientName: m.recipientName || 'Verified Recipient',
    recipientAddress: fullDestAddress || destination,
    recipientEmail: m.recipientEmail,
    recipientPhone: m.recipientPhone,
    itemDescription: m.itemName || 'TradeEnergy Hub Asset Delivery',
    sourcePlatform: 'tradeenergyhub',
    payment:
      typeof m.amount === 'number'
        ? {
            amount: m.amount,
            method: m.paymentMethod === 'wallet' ? 'TradeEnergy Wallet Balance' : 'Crypto / Bank Wire',
            reference: m.orderNumber || m.trackingNumber,
            paidAt: `${dateStr} · ${timeStr}`,
            receiptId: `RCP-TE-${normalizeTrackingCode(m.trackingNumber).slice(-6)}`,
            status: isPaid ? 'paid' : 'pending_verification',
          }
        : undefined,
  }
}

/** Decode URL-safe base64 manifest passed in ?ref= from tradeenergyhub.com */
export function decodeSyncedManifest(refParam?: string): Shipment | undefined {
  if (!refParam) return undefined
  try {
    const base64 = refParam.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    const json = new TextDecoder().decode(bytes)
    const parsed = JSON.parse(json) as SyncedManifestPayload
    if (!parsed?.trackingNumber) return undefined
    return manifestToShipment(parsed)
  } catch {
    return undefined
  }
}

/** Server function to live-query TradeEnergy Hub's tracking endpoint when not in local storage */
export const lookupTradeEnergyShipmentServerFn = createServerFn({ method: 'GET' })
  .validator((d: { id: string }) => d)
  .handler(async ({ data }) => {
    const env = typeof process !== 'undefined' ? process.env : undefined
    const apiBase = (env?.TRADEENERGY_API_URL || DEFAULT_TRADEENERGY_API).replace(/\/+$/, '')
    const clean = normalizeTrackingCode(data.id)
    if (!clean) return { found: false as const }

    try {
      const res = await fetch(
        `${apiBase}/api/public/track-shipment?id=${encodeURIComponent(clean)}`,
        {
          headers: { Accept: 'application/json' },
        },
      )
      if (!res.ok) return { found: false as const }
      const payload = (await res.json()) as {
        found?: boolean
        manifest?: SyncedManifestPayload
      }
      if (payload.found && payload.manifest) {
        return { found: true as const, manifest: payload.manifest }
      }
      return { found: false as const }
    } catch {
      return { found: false as const }
    }
  })

export function createShipment(input: CreateShipmentInput): Shipment {
  const all = getAllShipments()
  const trackingNumber = input.trackingNumber || generateTrackingNumber()
  const now = new Date()

  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const dateStr = now.toLocaleDateString([], { month: 'short', day: 'numeric' })

  const origin = `${input.senderCity}${input.senderState ? `, ${input.senderState}` : ''}, US`
  const destination = `${input.recipientCity}${input.recipientState ? `, ${input.recipientState}` : ''}, US`
  const senderAddress = `${input.senderStreet}, ${input.senderCity} ${input.senderZip}`
  const recipientAddress = `${input.recipientStreet}, ${input.recipientCity} ${input.recipientZip}`

  const svcLower = input.service.toLowerCase()
  let estimatedDelivery = 'Within 1–3 business days'
  if (svcLower.includes('overnight')) {
    estimatedDelivery = 'Tomorrow · by 10:30 AM'
  } else if (svcLower.includes('2day') || svcLower.includes('two')) {
    estimatedDelivery = 'In 2 business days · by 5:00 PM'
  } else if (svcLower.includes('ground') || svcLower.includes('home')) {
    estimatedDelivery = 'In 3 business days · by end of day'
  }

  const events: Array<TrackingEvent> = [
    {
      date: dateStr,
      time: timeStr,
      location: input.senderCity || 'Origin facility',
      description: input.payment
        ? `Payment confirmed (${input.payment.receiptId}) — shipping label created & queued for dispatch`
        : 'Shipping label created — package awaiting pickup',
    },
  ]

  const newShipment: Shipment = {
    trackingNumber,
    status: 'label-created',
    service: input.service.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    estimatedDelivery,
    origin,
    destination,
    weight: `${input.weight} lb`,
    pieces: 1,
    signatureRequired: input.signatureRequired,
    originCoords: resolveCoords(input.senderCity, input.senderZip, defaultOriginCoords),
    destinationCoords: resolveCoords(input.recipientCity, input.recipientZip, defaultDestCoords),
    progress: 0.18,
    events,
    senderName: input.senderName,
    senderAddress,
    senderEmail: input.senderEmail,
    recipientName: input.recipientName,
    recipientAddress,
    recipientEmail: input.recipientEmail,
    recipientPhone: input.recipientPhone,
    itemDescription: input.itemDescription,
    sourcePlatform: input.sourcePlatform || 'fedex',
    orderNumber: input.orderNumber,
    payment: input.payment,
  }

  const updated = [newShipment, ...all]
  saveShipmentsToStorage(updated)
  return newShipment
}

export function updateShipmentStatus(
  trackingNumber: string,
  newStatus: TrackingStatus,
  customEvent?: Partial<TrackingEvent>,
): Shipment | undefined {
  const all = getAllShipments()
  const clean = normalizeTrackingCode(trackingNumber).replace(/-/g, '')
  let index = all.findIndex(
    (s) => normalizeTrackingCode(s.trackingNumber).replace(/-/g, '') === clean,
  )

  // If updating a sample shipment not yet saved to storage, bring it into storage first
  if (index === -1) {
    const sample = initialShipments.find(
      (s) => normalizeTrackingCode(s.trackingNumber).replace(/-/g, '') === clean,
    )
    if (!sample) return undefined
    all.unshift(sample)
    index = 0
  }

  const shipment = all[index]
  const now = new Date()
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const dateStr = now.toLocaleDateString([], { month: 'short', day: 'numeric' })

  let progress = shipment.progress
  if (newStatus === 'label-created') progress = 0.18
  else if (newStatus === 'in-transit') progress = 0.55
  else if (newStatus === 'out-for-delivery') progress = 0.85
  else if (newStatus === 'delivered') progress = 1.0
  else if (newStatus === 'exception') progress = 0.6

  const defaultDescriptions: Record<TrackingStatus, string> = {
    'label-created': 'Shipping label created',
    'in-transit': 'In transit — package sorted at regional hub',
    'out-for-delivery': 'On FedEx vehicle for delivery',
    delivered: 'Delivered — signed and left at front desk / entrance',
    exception: 'Delivery exception — contact local station for details',
  }

  const newEvent: TrackingEvent = {
    date: customEvent?.date || dateStr,
    time: customEvent?.time || timeStr,
    location: customEvent?.location || shipment.destination,
    description: customEvent?.description || defaultDescriptions[newStatus],
  }

  const updatedShipment: Shipment = {
    ...shipment,
    status: newStatus,
    progress,
    estimatedDelivery:
      newStatus === 'delivered'
        ? `Delivered ${dateStr} at ${timeStr}`
        : shipment.estimatedDelivery,
    events: [newEvent, ...shipment.events],
  }

  all[index] = updatedShipment
  saveShipmentsToStorage(all)
  return updatedShipment
}

export function addDeliveryInstruction(
  trackingNumber: string,
  instructionLabel: string,
): Shipment | undefined {
  const existing = findShipment(trackingNumber)
  if (!existing) return undefined
  return updateShipmentStatus(trackingNumber, existing.status, {
    location: existing.destination,
    description: `Delivery Manager updated: ${instructionLabel}`,
  })
}

export function clearAllShipments() {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify([]))
  window.dispatchEvent(new Event(UPDATE_EVENT))
}

export function loadSampleShipments() {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initialShipments))
  window.dispatchEvent(new Event(UPDATE_EVENT))
}

export function resetShipmentsToDefaults() {
  loadSampleShipments()
}

const EMPTY_SHIPMENTS: Array<Shipment> = []
let cachedShipmentsRaw: string | null | undefined = undefined
let cachedShipmentsList: Array<Shipment> = EMPTY_SHIPMENTS

function subscribeShipments(cb: () => void) {
  window.addEventListener(UPDATE_EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(UPDATE_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

function getShipmentsSnapshot(): Array<Shipment> {
  if (typeof window === 'undefined') return EMPTY_SHIPMENTS
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (raw === cachedShipmentsRaw) return cachedShipmentsList
  cachedShipmentsRaw = raw
  cachedShipmentsList = loadShipmentsFromStorage()
  return cachedShipmentsList
}

/** React hook for subscribing to all shipments */
export function useShipments(): Array<Shipment> {
  return useSyncExternalStore(
    subscribeShipments,
    getShipmentsSnapshot,
    () => EMPTY_SHIPMENTS,
  )
}

/** High-performance tracking hook: local cache -> URL ?ref= sync -> live TradeEnergy Hub API lookup */
export function useShipment(
  trackingNumber?: string,
  syncedRef?: string,
): { shipment: Shipment | undefined; isLoading: boolean; refresh: () => Promise<void> } {
  const allShipments = useShipments()
  const [remoteState, setRemoteState] = useState<{
    id: string
    shipment?: Shipment
    loading: boolean
  } | null>(null)

  const decodedFromRef = useMemo(
    () => (syncedRef ? decodeSyncedManifest(syncedRef) : undefined),
    [syncedRef],
  )

  const localMatch = useMemo(() => {
    if (!trackingNumber) return undefined
    const clean = normalizeTrackingCode(trackingNumber).replace(/-/g, '')
    if (!clean) return undefined
    return (
      allShipments.find(
        (s) =>
          normalizeTrackingCode(s.trackingNumber).replace(/-/g, '') === clean ||
          (s.orderNumber && normalizeTrackingCode(s.orderNumber).replace(/-/g, '') === clean),
      ) ??
      initialShipments.find(
        (s) => normalizeTrackingCode(s.trackingNumber).replace(/-/g, '') === clean,
      )
    )
  }, [trackingNumber, allShipments])

  // Persist deep-linked manifest into local storage after hydration
  useEffect(() => {
    if (decodedFromRef) {
      upsertSyncedShipment(decodedFromRef)
    }
  }, [decodedFromRef])

  const syncRemote = useCallback(async (id: string, isCancelled?: () => boolean) => {
    setRemoteState({ id, loading: true })
    try {
      const res = await lookupTradeEnergyShipmentServerFn({ data: { id } })
      if (isCancelled?.()) return
      if (res.found && res.manifest) {
        const mapped = manifestToShipment(res.manifest)
        upsertSyncedShipment(mapped)
        setRemoteState({ id, shipment: mapped, loading: false })
        return
      }
      setRemoteState({ id, loading: false })
    } catch {
      if (!isCancelled?.()) {
        setRemoteState({ id, loading: false })
      }
    }
  }, [])

  useEffect(() => {
    if (!trackingNumber || decodedFromRef || localMatch) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void syncRemote(trackingNumber, () => cancelled)
      }
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [trackingNumber, decodedFromRef, localMatch, syncRemote])

  const refresh = useCallback(async () => {
    if (!trackingNumber) return
    await syncRemote(trackingNumber)
  }, [trackingNumber, syncRemote])

  const activeRemote =
    remoteState && trackingNumber && remoteState.id === trackingNumber ? remoteState : null

  const shipment = decodedFromRef ?? localMatch ?? activeRemote?.shipment
  const isLoading = Boolean(trackingNumber && !shipment && activeRemote?.loading)

  return { shipment, isLoading, refresh }
}
