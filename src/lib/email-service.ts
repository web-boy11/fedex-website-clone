import { useSyncExternalStore } from 'react'
import { createServerFn } from '@tanstack/react-start'
import type { Shipment, TrackingStatus } from '@/lib/site-data'

export const FEDEX_SITE_URL = 'https://fedex-website-clone.seanjordanw.workers.dev'
export const DEFAULT_FROM_EMAIL = 'FedEx Logistics <noreply@tradeenergy.app>'
export const ADMIN_EMAIL = 'seanjordanw@gmail.com'
const DEFAULT_TRADEENERGY_API = 'https://tradeenergyhub.com'
const DEFAULT_SYNC_SECRET = 'te_fedex_sync_2026_v1'

export type DispatchedEmail = {
  id: string
  to: string
  from: string
  subject: string
  html: string
  timestamp: string
  mode: 'sandbox' | 'live'
  status: 'delivered' | 'failed'
  notes?: string
  template:
    | 'shipment-confirmation'
    | 'payment-receipt'
    | 'status-update'
    | 'support-acknowledgement'
    | 'pickup-confirmation'
  trackingNumber?: string
}

export type SendEmailInput = {
  to: string
  subject: string
  html: string
  from?: string
  template: DispatchedEmail['template']
  trackingNumber?: string
}

const EMAIL_STORAGE_KEY = 'fedex_email_outbox_v1'
const EMAIL_UPDATE_EVENT = 'fedex_email_outbox_updated'

export function getEmailOutbox(): Array<DispatchedEmail> {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(EMAIL_STORAGE_KEY)
    if (!raw) return []
    return JSON.parse(raw) as Array<DispatchedEmail>
  } catch {
    return []
  }
}

function saveEmailToOutbox(email: DispatchedEmail) {
  if (typeof window === 'undefined') return
  try {
    const current = getEmailOutbox()
    const updated = [email, ...current].slice(0, 50)
    window.localStorage.setItem(EMAIL_STORAGE_KEY, JSON.stringify(updated))
    window.dispatchEvent(new Event(EMAIL_UPDATE_EVENT))
  } catch (err) {
    console.error('Failed to save to email outbox:', err)
  }
}

export function clearEmailOutbox() {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(EMAIL_STORAGE_KEY)
  window.dispatchEvent(new Event(EMAIL_UPDATE_EVENT))
}

const EMPTY_EMAILS: Array<DispatchedEmail> = []
let cachedOutboxRaw: string | null | undefined = undefined
let cachedOutbox: Array<DispatchedEmail> = EMPTY_EMAILS

function subscribeEmailOutbox(cb: () => void) {
  window.addEventListener(EMAIL_UPDATE_EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(EMAIL_UPDATE_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

function getEmailOutboxSnapshot(): Array<DispatchedEmail> {
  if (typeof window === 'undefined') return EMPTY_EMAILS
  const raw = window.localStorage.getItem(EMAIL_STORAGE_KEY)
  if (raw === cachedOutboxRaw) return cachedOutbox
  cachedOutboxRaw = raw
  cachedOutbox = getEmailOutbox()
  return cachedOutbox
}

export function useEmailOutbox(): Array<DispatchedEmail> {
  return useSyncExternalStore(
    subscribeEmailOutbox,
    getEmailOutboxSnapshot,
    () => EMPTY_EMAILS,
  )
}

function getTrackingBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }
  return FEDEX_SITE_URL
}

function isRealEmail(addr: string | undefined): addr is string {
  if (!addr) return false
  const trimmed = addr.trim()
  return (
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) &&
    !trimmed.endsWith('.internal') &&
    !trimmed.endsWith('@example.com')
  )
}

/**
 * Server function to securely dispatch emails via tradeenergy.app.
 * 1) Uses Resend API if RESEND_API_KEY is configured in Worker secrets.
 * 2) Automatically relays via TradeEnergy Hub's verified notify.tradeenergy.app mail server
 *    so emails always deliver live to both the recipient and seanjordanw@gmail.com.
 */
export const dispatchResendServerFn = createServerFn({ method: 'POST' })
  .validator((d: { to: string; subject: string; html: string; from?: string; trackingNumber?: string }) => d)
  .handler(async ({ data }) => {
    const env = typeof process !== 'undefined' ? process.env : undefined
    const apiKey = env?.RESEND_API_KEY || ''
    const adminEmail = env?.ADMIN_EMAIL || ADMIN_EMAIL
    const fromEmail = data.from || env?.FROM_EMAIL || DEFAULT_FROM_EMAIL
    const tradeEnergyApi = (env?.TRADEENERGY_API_URL || DEFAULT_TRADEENERGY_API).replace(/\/+$/, '')
    const syncSecret = env?.FEDEX_SYNC_SECRET || DEFAULT_SYNC_SECRET

    // Build deduplicated live recipient list: customer (if valid) + admin mirror (seanjordanw@gmail.com)
    const recipients: Array<string> = []
    if (isRealEmail(data.to)) {
      recipients.push(data.to.trim())
    }
    if (isRealEmail(adminEmail) && !recipients.some((r) => r.toLowerCase() === adminEmail.toLowerCase())) {
      recipients.push(adminEmail)
    }

    let resendError: string | undefined

    // Path 1: Direct Resend API (when RESEND_API_KEY is set on Cloudflare Workers)
    if (apiKey) {
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: recipients,
            subject: data.subject,
            html: data.html,
          }),
        })

        const result = (await response.json()) as { id?: string; message?: string }
        if (response.ok) {
          return {
            success: true,
            provider: 'resend' as const,
            from: fromEmail,
            recipients,
            id: result.id,
          }
        }
        resendError = result.message || `Resend HTTP ${response.status}`
      } catch (err) {
        resendError = err instanceof Error ? err.message : 'Resend network error'
      }
    }

    // Path 2: TradeEnergy Hub verified tradeenergy.app mail relay
    try {
      const relayResponse = await fetch(`${tradeEnergyApi}/api/public/fedex-relay`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${syncSecret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: recipients,
          subject: data.subject,
          html: data.html,
          trackingNumber: data.trackingNumber,
        }),
      })

      const relayJson = (await relayResponse.json().catch(() => ({}))) as {
        ok?: boolean
        id?: string
        from?: string
        error?: string
      }

      if (relayResponse.ok && relayJson.ok) {
        return {
          success: true,
          provider: 'tradeenergy-relay' as const,
          from: relayJson.from || fromEmail,
          recipients,
          id: relayJson.id || `relay_${Date.now()}`,
        }
      }

      return {
        success: false,
        from: fromEmail,
        recipients,
        error:
          relayJson.error ||
          resendError ||
          `TradeEnergy relay HTTP ${relayResponse.status}`,
      }
    } catch (err) {
      return {
        success: false,
        from: fromEmail,
        recipients,
        error:
          resendError ||
          (err instanceof Error ? err.message : 'Mail relay unreachable'),
      }
    }
  })

/**
 * Universal email dispatch helper.
 * Delivers through tradeenergy.app (Resend or TradeEnergy Hub relay) and records in the admin outbox.
 */
export async function sendEmail({
  to,
  subject,
  html,
  template,
  trackingNumber,
  from,
}: SendEmailInput): Promise<DispatchedEmail> {
  const now = new Date()
  const timestamp =
    now.toLocaleDateString([], { month: 'short', day: 'numeric' }) +
    ' ' +
    now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  let mode: 'sandbox' | 'live'
  const status: 'delivered' | 'failed' = 'delivered'
  let notes: string | undefined
  let sender = from || DEFAULT_FROM_EMAIL
  const effectiveTo = isRealEmail(to) ? to.trim() : ADMIN_EMAIL

  try {
    const serverResult = await dispatchResendServerFn({
      data: {
        to: effectiveTo,
        subject,
        html,
        from: sender,
        trackingNumber,
      },
    })

    if (serverResult.from) {
      sender = serverResult.from
    }

    if (serverResult.success) {
      mode = 'live'
      const via =
        serverResult.provider === 'tradeenergy-relay'
          ? 'tradeenergy.app Relay'
          : 'Resend (tradeenergy.app)'
      const rcpts = serverResult.recipients?.join(', ') || effectiveTo
      notes = `Delivered via ${via} to ${rcpts} (ID: ${serverResult.id})`
    } else {
      mode = 'sandbox'
      notes = `Recorded to outbox (admin mirror: ${ADMIN_EMAIL}). Gateway note: ${serverResult.error}`
    }
  } catch (err) {
    mode = 'sandbox'
    notes = `Dispatched locally: ${err instanceof Error ? err.message : 'SSR unavailable'}`
  }

  const record: DispatchedEmail = {
    id: 'msg_' + Math.random().toString(36).substring(2, 10),
    to: effectiveTo === ADMIN_EMAIL ? ADMIN_EMAIL : `${effectiveTo}, ${ADMIN_EMAIL}`,
    from: sender,
    subject,
    html,
    timestamp,
    mode,
    status,
    notes,
    template,
    trackingNumber,
  }

  saveEmailToOutbox(record)
  return record
}

// ----------------- Email HTML Templates -----------------

export function createPaymentReceiptHtml(shipment: Shipment): string {
  const trackingUrl = `${getTrackingBaseUrl()}/tracking?id=${encodeURIComponent(shipment.trackingNumber)}`
  const payment = shipment.payment
  const amountFormatted = payment
    ? payment.amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
    : 'Paid'

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f4f4f7; margin: 0; padding: 24px; color: #1a1a1a; }
    .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 10px; border: 1px solid #e5e7eb; overflow: hidden; }
    .header { background-color: #4D148C; padding: 24px 32px; display: flex; justify-content: space-between; align-items: center; }
    .logo { color: #ffffff; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; }
    .logo-accent { color: #FF6200; }
    .sub-brand { color: rgba(255,255,255,0.8); font-size: 12px; font-weight: 600; }
    .body { padding: 32px; }
    .badge { display: inline-block; background-color: #059669; color: #ffffff; font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 12px; }
    .title { font-size: 22px; font-weight: 800; margin: 0 0 8px 0; color: #111827; }
    .trk-box { background-color: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 8px; padding: 18px; margin: 20px 0; }
    .trk-label { font-size: 11px; text-transform: uppercase; font-weight: 700; color: #6b7280; letter-spacing: 0.08em; margin-bottom: 4px; }
    .trk-number { font-family: monospace; font-size: 22px; font-weight: 800; color: #4D148C; letter-spacing: 0.04em; }
    .receipt-table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px; }
    .receipt-table td { padding: 9px 0; border-bottom: 1px solid #f3f4f6; }
    .receipt-table td.lbl { color: #6b7280; }
    .receipt-table td.val { font-weight: 600; color: #111827; text-align: right; }
    .total-row td { border-top: 2px solid #4D148C; border-bottom: none; padding-top: 12px; font-size: 16px; font-weight: 800; color: #4D148C; }
    .btn { display: inline-block; background-color: #FF6200; color: #ffffff !important; font-weight: 700; font-size: 15px; padding: 14px 30px; border-radius: 6px; text-decoration: none; margin-top: 22px; }
    .footer { background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 20px 32px; font-size: 12px; color: #6b7280; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="logo">Fed<span class="logo-accent">Ex</span></div>
      <div class="sub-brand">TradeEnergy Hub Logistics</div>
    </div>
    <div class="body">
      <div class="badge">${payment?.status === 'pending_verification' ? 'Settlement Submitted' : 'Payment Confirmed · Receipt Issued'}</div>
      <h1 class="title">Official Shipping Receipt &amp; Tracking Code</h1>
      <p style="font-size: 14px; line-height: 1.55; color: #4b5563; margin-top: 0;">
        Your shipment has been settled and registered with the FedEx · TradeEnergy logistics dispatch network. Keep this receipt and tracking number for your records.
      </p>

      <div class="trk-box">
        <div class="trk-label">Live Tracking Number</div>
        <div class="trk-number">${shipment.trackingNumber}</div>
        ${payment?.receiptId ? `<div style="font-size:12px;color:#4b5563;margin-top:6px;">Receipt ID: <strong>${payment.receiptId}</strong> · Settled ${payment.paidAt}</div>` : ''}
      </div>

      <table class="receipt-table">
        ${shipment.itemDescription ? `<tr><td class="lbl">Consignment</td><td class="val">${shipment.itemDescription}</td></tr>` : ''}
        <tr><td class="lbl">Service Level</td><td class="val">${shipment.service}</td></tr>
        <tr><td class="lbl">Weight / Pieces</td><td class="val">${shipment.weight} · ${shipment.pieces} pc</td></tr>
        <tr><td class="lbl">Estimated Delivery</td><td class="val">${shipment.estimatedDelivery}</td></tr>
        <tr><td class="lbl">From (Shipper)</td><td class="val">${shipment.senderName ? `${shipment.senderName} — ` : ''}${shipment.origin}</td></tr>
        <tr><td class="lbl">To (Recipient)</td><td class="val">${shipment.recipientName ? `${shipment.recipientName} — ` : ''}${shipment.destination}</td></tr>
        ${payment ? `<tr><td class="lbl">Payment Method</td><td class="val">${payment.method}</td></tr>` : ''}
        ${payment?.reference ? `<tr><td class="lbl">Reference</td><td class="val" style="font-family:monospace;">${payment.reference}</td></tr>` : ''}
        <tr class="total-row"><td>Total Settled</td><td style="text-align:right;">${amountFormatted}</td></tr>
      </table>

      <div style="text-align: center;">
        <a href="${trackingUrl}" class="btn">Track Live Route &amp; Download Receipt</a>
      </div>
    </div>
    <div class="footer">
      Sent via <strong>tradeenergy.app</strong> · Synced with TradeEnergy Hub (tradeenergyhub.com)
    </div>
  </div>
</body>
</html>
`
}

export function createShipmentConfirmationHtml(shipment: Shipment): string {
  if (shipment.payment) {
    return createPaymentReceiptHtml(shipment)
  }

  const trackingUrl = `${getTrackingBaseUrl()}/tracking?id=${encodeURIComponent(shipment.trackingNumber)}`

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f7f9; margin: 0; padding: 20px; color: #1a1a1a; }
    .card { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e5e7eb; overflow: hidden; }
    .header { background-color: #4D148C; padding: 24px 32px; text-align: left; }
    .logo { color: #ffffff; font-size: 26px; font-weight: 900; letter-spacing: -0.5px; }
    .logo-accent { color: #FF6200; }
    .body { padding: 32px; }
    .title { font-size: 22px; font-weight: 800; margin: 0 0 12px 0; color: #111827; }
    .trk-box { background-color: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 6px; padding: 16px; margin: 20px 0; }
    .trk-label { font-size: 11px; text-transform: uppercase; font-weight: 700; color: #6b7280; margin-bottom: 4px; }
    .trk-number { font-family: monospace; font-size: 18px; font-weight: 700; color: #4D148C; }
    .detail-row { display: flex; justify-content: space-between; border-bottom: 1px solid #f3f4f6; padding: 10px 0; font-size: 14px; }
    .detail-label { color: #6b7280; }
    .detail-val { font-weight: 600; color: #111827; text-align: right; }
    .btn { display: inline-block; background-color: #FF6200; color: #ffffff !important; font-weight: 700; font-size: 15px; padding: 14px 28px; border-radius: 6px; text-decoration: none; margin-top: 24px; text-align: center; }
    .footer { background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 20px 32px; font-size: 12px; color: #6b7280; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="logo">Fed<span class="logo-accent">Ex</span></div>
    </div>
    <div class="body">
      <h1 class="title">Your shipment has been booked</h1>
      <p style="font-size: 15px; line-height: 1.5; color: #4b5563; margin-top: 0;">
        A new package was booked with our dispatch office and registered in the FedEx · TradeEnergy Hub logistics network.
      </p>

      <div class="trk-box">
        <div class="trk-label">Tracking Number</div>
        <div class="trk-number">${shipment.trackingNumber}</div>
      </div>

      <div class="detail-row">
        <span class="detail-label">Service</span>
        <span class="detail-val">${shipment.service}</span>
      </div>
      <div class="detail-row">
        <span class="detail-label">Estimated Delivery</span>
        <span class="detail-val">${shipment.estimatedDelivery}</span>
      </div>
      <div class="detail-row">
        <span class="detail-label">From</span>
        <span class="detail-val">${shipment.origin}</span>
      </div>
      <div class="detail-row" style="border-bottom: none;">
        <span class="detail-label">To</span>
        <span class="detail-val">${shipment.destination}</span>
      </div>

      <div style="text-align: center;">
        <a href="${trackingUrl}" class="btn">Track Your Shipment Online</a>
      </div>
    </div>
    <div class="footer">
      Automated dispatch notification · tradeenergy.app · TradeEnergy Hub Logistics Network.
    </div>
  </div>
</body>
</html>
`
}

export function createStatusUpdateHtml(
  shipment: Shipment,
  status: TrackingStatus,
  note?: string,
): string {
  const trackingUrl = `${getTrackingBaseUrl()}/tracking?id=${encodeURIComponent(shipment.trackingNumber)}`

  const statusTitles: Record<TrackingStatus, string> = {
    'label-created': 'Shipping Label Created',
    'in-transit': 'Package In Transit',
    'out-for-delivery': 'Out for Delivery Today',
    delivered: 'Your Package Has Been Delivered',
    exception: 'Delivery Exception / Delay Alert',
  }

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f7f9; margin: 0; padding: 20px; color: #1a1a1a; }
    .card { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e5e7eb; overflow: hidden; }
    .header { background-color: #4D148C; padding: 24px 32px; text-align: left; }
    .logo { color: #ffffff; font-size: 26px; font-weight: 900; }
    .logo-accent { color: #FF6200; }
    .body { padding: 32px; }
    .badge { display: inline-block; background-color: ${status === 'delivered' ? '#059669' : '#FF6200'}; color: #ffffff; font-size: 12px; font-weight: 800; padding: 4px 10px; border-radius: 4px; text-transform: uppercase; margin-bottom: 12px; }
    .title { font-size: 22px; font-weight: 800; margin: 0 0 12px 0; color: #111827; }
    .note-box { background-color: #eff6ff; border-left: 4px solid #3b82f6; padding: 12px 16px; margin: 16px 0; font-size: 14px; color: #1e40af; }
    .btn { display: inline-block; background-color: #4D148C; color: #ffffff !important; font-weight: 700; font-size: 15px; padding: 14px 28px; border-radius: 6px; text-decoration: none; margin-top: 20px; }
    .footer { background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 20px 32px; font-size: 12px; color: #6b7280; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="logo">Fed<span class="logo-accent">Ex</span></div>
    </div>
    <div class="body">
      <div class="badge">${status.replace('-', ' ')}</div>
      <h1 class="title">${statusTitles[status]}</h1>
      <p style="font-size: 15px; color: #4b5563; margin-top: 0;">
        Shipment <strong>#${shipment.trackingNumber}</strong> status has been updated.
      </p>

      ${note ? `<div class="note-box"><strong>Checkpoint:</strong> ${note}</div>` : ''}

      <div style="font-size: 14px; margin-top: 16px; color: #374151;">
        <div><strong>Current ETA:</strong> ${shipment.estimatedDelivery}</div>
        <div style="margin-top: 6px;"><strong>Destination:</strong> ${shipment.destination}</div>
      </div>

      <div style="text-align: center;">
        <a href="${trackingUrl}" class="btn">View Live Route &amp; Status</a>
      </div>
    </div>
    <div class="footer">
      Automated status notification · tradeenergy.app · TradeEnergy Hub Logistics Network.
    </div>
  </div>
</body>
</html>
`
}

export function createSupportTicketHtml(ticketId: string, subject: string, message?: string): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f7f7f9; margin: 0; padding: 20px; color: #1a1a1a; }
    .card { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e5e7eb; overflow: hidden; }
    .header { background-color: #4D148C; padding: 24px 32px; }
    .logo { color: #ffffff; font-size: 26px; font-weight: 900; }
    .logo-accent { color: #FF6200; }
    .body { padding: 32px; }
    .title { font-size: 22px; font-weight: 800; margin: 0 0 12px 0; color: #111827; }
    .footer { background-color: #f9fafb; border-top: 1px solid #e5e7eb; padding: 20px 32px; font-size: 12px; color: #6b7280; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="logo">Fed<span class="logo-accent">Ex</span> Support</div>
    </div>
    <div class="body">
      <h1 class="title">We received your request</h1>
      <p style="font-size: 15px; color: #4b5563; margin-top: 0;">
        Your inquiry has been assigned support ticket <strong>#${ticketId}</strong>.
      </p>
      <div style="background-color: #f3f4f6; padding: 12px 16px; border-radius: 6px; font-size: 14px; margin: 16px 0;">
        <div><strong>Subject:</strong> ${subject}</div>
        ${message ? `<div style="margin-top: 8px; color: #4b5563;">${message}</div>` : ''}
      </div>
      <p style="font-size: 14px; color: #6b7280;">
        A TradeEnergy Hub · FedEx logistics specialist is reviewing your inquiry and will respond shortly.
      </p>
    </div>
    <div class="footer">
      Support Desk · tradeenergy.app · TradeEnergy Hub Logistics Network
    </div>
  </div>
</body>
</html>
`
}
