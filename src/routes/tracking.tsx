import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  Mail,
  MapPin,
  PackageCheck,
  Printer,
  Receipt,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHero } from '@/components/site/page-hero'
import { TrackForm } from '@/components/site/track-form'
import { RouteMap } from '@/components/map/route-map'
import { ShippingLabel } from '@/components/site/shipping-label'
import { PaymentReceiptDialog } from '@/components/site/payment-receipt'
import {
  addDeliveryInstruction,
  useShipment,
  useShipments,
} from '@/lib/shipment-store'
import {
  ADMIN_EMAIL,
  createPaymentReceiptHtml,
  createStatusUpdateHtml,
  sendEmail,
} from '@/lib/email-service'
import {
  sampleTrackingNumbers,
  trackingStatusLabels,
  trackingSteps,
  type Shipment,
} from '@/lib/site-data'
import { cn } from '@/lib/utils'

const searchSchema = z.object({
  id: z.coerce.string().optional(),
  ref: z.string().optional(),
})

export const Route = createFileRoute('/tracking')({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: 'Track a package — FedEx' }] }),
  component: TrackingPage,
})

const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

function TrackingPage() {
  const { id, ref } = Route.useSearch()
  const { shipment, isLoading, refresh } = useShipment(id, ref)

  return (
    <>
      <PageHero
        eyebrow="Live Tracking"
        title="Track your shipment"
        description="Enter your 12-digit FedEx number or TradeEnergy Hub waybill (FX-TSLA-...) for live telemetry, route map, label, and official receipt."
      >
        <TrackForm key={id} defaultValue={id ?? ''} />
      </PageHero>

      <section className="mx-auto max-w-content px-4 py-12 sm:px-6">
        {!id && <EmptyState />}
        {id && isLoading && <TrackingSkeleton />}
        {id && !isLoading && !shipment && <NotFound id={id} onRetry={refresh} />}
        {shipment && <ShipmentDetail shipment={shipment} onRefresh={refresh} isRefreshing={isLoading} />}
      </section>
    </>
  )
}

function TrackingSkeleton() {
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <div className="rounded-xl border bg-card p-6 space-y-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-10 w-72" />
          <div className="grid grid-cols-4 gap-2 pt-4">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
          </div>
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    </div>
  )
}

function EmptyState() {
  const recentShipments = useShipments()

  return (
    <div className="space-y-10">
      {recentShipments.length > 0 && (
        <div className="rounded-xl border bg-card p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-lg font-bold">Your Recent Shipments &amp; Receipts</h2>
              <p className="text-xs text-muted-foreground">
                Quick-access tracking for recently booked or TradeEnergy Hub synced waybills
              </p>
            </div>
            <Button size="sm" variant="outline" asChild>
              <Link to="/shipping">Book New Shipment</Link>
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentShipments.slice(0, 6).map((s) => (
              <Link
                key={s.trackingNumber}
                to="/tracking"
                search={{ id: s.trackingNumber }}
                className="flex flex-col justify-between rounded-lg border p-4 transition-colors hover:border-primary hover:bg-secondary/50"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-primary">
                      {s.trackingNumber}
                    </span>
                    <Badge variant="secondary" className="text-[10px]">
                      {trackingStatusLabels[s.status]}
                    </Badge>
                  </div>
                  {s.itemDescription && (
                    <p className="mt-1 text-xs font-semibold truncate">{s.itemDescription}</p>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground truncate">
                    {s.origin} → {s.destination}
                  </p>
                </div>
                {s.payment && (
                  <p className="mt-2 pt-2 border-t text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
                    <span>Paid · {money(s.payment.amount)}</span>
                    <span className="font-mono">{s.payment.receiptId}</span>
                  </p>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        {[
          { icon: PackageCheck, title: 'Live status & sync', copy: 'Real-time scan telemetry synced with TradeEnergy Hub orders and direct FedEx bookings.' },
          { icon: Receipt, title: 'Official receipts', copy: 'Every settled shipment includes a verifiable tracking code and printable receipt.' },
          { icon: MapPin, title: 'Live route map', copy: 'See where your package is on an interactive route map, end to end.' },
        ].map(({ icon: Icon, title, copy }) => (
          <div key={title} className="rounded-xl border bg-card p-6">
            <Icon className="size-6 text-accent" aria-hidden />
            <h2 className="mt-3 text-lg font-bold">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{copy}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function NotFound({ id, onRetry }: { id: string; onRetry: () => Promise<void> }) {
  return (
    <div className="mx-auto max-w-reading rounded-xl border border-destructive/30 bg-destructive/5 p-8 text-center">
      <AlertTriangle className="mx-auto size-8 text-destructive" aria-hidden />
      <h2 className="mt-3 text-xl font-bold">We couldn’t find shipment #{id}</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Check the number, retry live sync with TradeEnergy Hub, or try one of these sample tracking numbers:
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button size="sm" variant="default" onClick={() => void onRetry()}>
          <RefreshCw className="size-3.5" /> Retry Live Sync
        </Button>
        {sampleTrackingNumbers.map((n) => (
          <Button key={n} variant="outline" size="sm" asChild>
            <Link to="/tracking" search={{ id: n }} className="font-mono">
              {n}
            </Link>
          </Button>
        ))}
      </div>
    </div>
  )
}

function ShipmentDetail({
  shipment,
  onRefresh,
  isRefreshing,
}: {
  shipment: Shipment
  onRefresh: () => Promise<void>
  isRefreshing: boolean
}) {
  const [labelModalOpen, setLabelModalOpen] = useState(false)
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [emailInput, setEmailInput] = useState(shipment.recipientEmail || '')
  const [sendingEmail, setSendingEmail] = useState(false)

  const isException = shipment.status === 'exception'
  const currentStep = isException
    ? 1
    : trackingSteps.indexOf(shipment.status)

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-8">
        {/* Summary */}
        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold tracking-widest text-muted-foreground uppercase">
                  Tracking Number
                </p>
                {shipment.sourcePlatform === 'tradeenergyhub' && (
                  <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                    Synced · TradeEnergy Hub
                  </Badge>
                )}
                {shipment.payment && (
                  <Badge className="text-[10px] bg-emerald-600 text-white hover:bg-emerald-600">
                    <ShieldCheck className="size-3 mr-1" />
                    {shipment.payment.status === 'pending_verification'
                      ? 'Settlement Submitted'
                      : `Paid · ${money(shipment.payment.amount)}`}
                  </Badge>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2">
                <p className="font-mono text-xl font-bold text-primary">
                  {shipment.trackingNumber}
                </p>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Copy tracking number"
                  onClick={() => {
                    void navigator.clipboard?.writeText(shipment.trackingNumber)
                    toast.success('Tracking number copied')
                  }}
                >
                  <Copy className="size-3.5" />
                </Button>
              </div>
              {shipment.itemDescription && (
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {shipment.itemDescription}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={isRefreshing}
                onClick={() => {
                  void onRefresh().then(() => toast.success('Tracking telemetry refreshed'))
                }}
              >
                <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} /> Sync
              </Button>
              <Button size="sm" variant="outline" onClick={() => setReceiptModalOpen(true)}>
                <Receipt className="size-3.5" /> Receipt
              </Button>
              <Button size="sm" variant="outline" onClick={() => setLabelModalOpen(true)}>
                <Printer className="size-3.5" /> Label
              </Button>
              <Badge
                className={cn(
                  'text-sm',
                  isException && 'bg-destructive text-white',
                  shipment.status === 'delivered' && 'bg-emerald-600 text-white',
                )}
              >
                {trackingStatusLabels[shipment.status]}
              </Badge>
            </div>
          </div>

          <p className="mt-6 text-sm text-muted-foreground">
            {shipment.status === 'delivered' ? 'Delivery date' : 'Estimated delivery'}
          </p>
          <p className="font-display text-2xl font-extrabold text-primary md:text-3xl">
            {shipment.estimatedDelivery}
          </p>

          {/* Progress steps */}
          <ol className="mt-8 grid grid-cols-4 gap-2" aria-label="Shipment progress">
            {trackingSteps.map((step, i) => {
              const done = i <= currentStep
              const flagged = isException && i === currentStep
              return (
                <li key={step} className="space-y-2">
                  <div
                    className={cn(
                      'h-1.5 rounded-full bg-muted',
                      done && 'bg-primary',
                      flagged && 'bg-destructive',
                    )}
                  />
                  <p
                    className={cn(
                      'text-xs font-semibold',
                      done ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {flagged ? 'Delayed' : trackingStatusLabels[step]}
                  </p>
                </li>
              )
            })}
          </ol>

          <div className="mt-6 flex flex-wrap gap-2 text-sm border-t pt-4">
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4 text-muted-foreground" /> {shipment.origin}
            </span>
            <span className="text-muted-foreground">→</span>
            <span className="flex items-center gap-1.5 font-semibold">
              <MapPin className="size-4 text-accent" /> {shipment.destination}
            </span>
          </div>
        </div>

        <RouteMap
          origin={shipment.originCoords}
          destination={shipment.destinationCoords}
          progress={shipment.progress}
          originLabel={shipment.origin}
          destinationLabel={shipment.destination}
          flagged={isException}
        />

        {isException && (
          <div className="flex gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5">
            <AlertTriangle className="size-5 shrink-0 text-destructive" />
            <div>
              <p className="font-bold">Action needed</p>
              <p className="text-sm text-muted-foreground">
                Customs requires a commercial invoice before this shipment can proceed to the destination.
              </p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => toast.success('Commercial invoice uploaded. Processing clearance.')}
              >
                Upload documents
              </Button>
            </div>
          </div>
        )}

        {/* Travel history */}
        <div>
          <h2 className="text-xl font-bold">Travel history</h2>
          <ol className="mt-4 space-y-0">
            {shipment.events.map((event, i) => (
              <li key={`${event.date}-${event.time}-${i}`} className="relative flex gap-4 pb-6 last:pb-0">
                {i < shipment.events.length - 1 && (
                  <span aria-hidden className="absolute top-5 left-[9px] h-full w-px bg-border" />
                )}
                {i === 0 ? (
                  <CheckCircle2 className="relative size-5 shrink-0 fill-background text-primary" />
                ) : (
                  <Circle className="relative size-5 shrink-0 fill-background text-muted-foreground" />
                )}
                <div className="flex-1">
                  <p className={cn('font-semibold', i === 0 && 'text-primary')}>
                    {event.description}
                  </p>
                  <p className="text-sm text-muted-foreground">{event.location}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-medium">{event.date}</p>
                  <p className="text-muted-foreground">{event.time}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Sidebar */}
      <aside className="space-y-6">
        <div className="rounded-xl border bg-card p-6">
          <h2 className="font-bold">Manage this delivery</h2>
          <div className="mt-4 grid gap-2">
            <ManageDeliveryDialog shipment={shipment} />
            <Button
              variant="outline"
              onClick={() => setReceiptModalOpen(true)}
            >
              <Receipt /> View / Print Official Receipt
            </Button>
            <Button
              variant="outline"
              onClick={() => setLabelModalOpen(true)}
            >
              <Printer /> Print 4×6 Shipping Label
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(window.location.href)
                toast.success('Tracking link copied')
              }}
            >
              <Share2 /> Share tracking link
            </Button>
          </div>
        </div>

        <div className="rounded-xl border bg-card p-6">
          <h2 className="font-bold">Shipment facts</h2>
          <dl className="mt-4 space-y-3 text-sm">
            {[
              ['Service', shipment.service],
              ['Weight', shipment.weight],
              ['Pieces', String(shipment.pieces)],
              ['Signature', shipment.signatureRequired ? 'Required' : 'Not required'],
              ...(shipment.recipientName ? [['Recipient', shipment.recipientName]] : []),
              ...(shipment.payment
                ? [
                    ['Receipt ID', shipment.payment.receiptId],
                    ['Amount Settled', money(shipment.payment.amount)],
                    ['Payment Method', shipment.payment.method],
                  ]
                : []),
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-semibold text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Email Tracking & Receipt */}
        <div className="rounded-xl border bg-card p-6 space-y-3">
          <h2 className="font-bold flex items-center gap-2 text-sm">
            <Mail className="size-4 text-primary" /> Email Tracking &amp; Receipt
          </h2>
          <p className="text-xs text-muted-foreground">
            Send live tracking link and official receipt via <span className="font-mono">tradeenergy.app</span>.
          </p>
          <form
            className="space-y-2"
            onSubmit={async (e) => {
              e.preventDefault()
              const target = emailInput.trim() || ADMIN_EMAIL
              setSendingEmail(true)
              try {
                const res = await sendEmail({
                  to: target,
                  subject: `FedEx Tracking & Receipt #${shipment.trackingNumber}`,
                  html: createPaymentReceiptHtml(shipment),
                  template: 'payment-receipt',
                  trackingNumber: shipment.trackingNumber,
                })
                toast.success(
                  res.mode === 'live'
                    ? `Tracking & receipt emailed to ${target}`
                    : `Tracking & receipt dispatched (${target})`,
                )
              } finally {
                setSendingEmail(false)
              }
            }}
          >
            <Input
              type="email"
              placeholder="recipient@domain.com"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              className="text-sm"
            />
            <Button type="submit" size="sm" variant="secondary" className="w-full" disabled={sendingEmail}>
              {sendingEmail ? 'Sending...' : 'Send Tracking Email'}
            </Button>
          </form>
        </div>
      </aside>

      <ShippingLabel
        shipment={shipment}
        open={labelModalOpen}
        onOpenChange={setLabelModalOpen}
      />
      <PaymentReceiptDialog
        shipment={shipment}
        open={receiptModalOpen}
        onOpenChange={setReceiptModalOpen}
      />
    </div>
  )
}

function ManageDeliveryDialog({ shipment }: { shipment: Shipment }) {
  const disabled = shipment.status === 'delivered'
  const [choice, setChoice] = useState('hold')

  const labels: Record<string, string> = {
    hold: 'Hold at nearby FedEx facility',
    reschedule: 'Reschedule delivery window',
    redirect: 'Redirect to alternate address',
    instructions: 'Special drop-off / concierge instructions added',
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button disabled={disabled}>
          <Clock /> {disabled ? 'Already delivered' : 'Change delivery'}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change delivery</DialogTitle>
          <DialogDescription>
            Choose what should happen to {shipment.trackingNumber}.
          </DialogDescription>
        </DialogHeader>
        <form
          id="manage-delivery"
          onSubmit={(e) => {
            e.preventDefault()
            const note = labels[choice] ?? 'Delivery instructions updated'
            addDeliveryInstruction(shipment.trackingNumber, note)
            void sendEmail({
              to: shipment.recipientEmail || ADMIN_EMAIL,
              subject: `Delivery Manager Update #${shipment.trackingNumber}`,
              html: createStatusUpdateHtml(shipment, shipment.status, note),
              template: 'status-update',
              trackingNumber: shipment.trackingNumber,
            })
            toast.success('Delivery instructions logged & dispatch notified via email.')
          }}
        >
          <RadioGroup value={choice} onValueChange={setChoice} className="gap-3">
            {[
              ['hold', 'Hold at a nearby location', 'Pick it up when it suits you'],
              ['reschedule', 'Deliver on another day', 'Choose a date within 5 days'],
              ['redirect', 'Redirect to another address', 'Fees may apply'],
              ['instructions', 'Add delivery instructions', 'e.g. leave with the concierge'],
            ].map(([value, label, hint]) => (
              <Label
                key={value}
                htmlFor={`opt-${value}`}
                className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-secondary"
              >
                <RadioGroupItem id={`opt-${value}`} value={value} className="mt-0.5" />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </form>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="submit" form="manage-delivery">
              Confirm
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
