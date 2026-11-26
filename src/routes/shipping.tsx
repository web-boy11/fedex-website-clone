import { useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Mail,
  Printer,
  Receipt,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHero } from '@/components/site/page-hero'
import { ShippingLabel } from '@/components/site/shipping-label'
import { PaymentReceiptDialog, ReceiptCard } from '@/components/site/payment-receipt'
import { createShipment, generateReceiptId } from '@/lib/shipment-store'
import {
  ADMIN_EMAIL,
  sendEmail,
  createPaymentReceiptHtml,
  createSupportTicketHtml,
} from '@/lib/email-service'
import { packageTypes, quoteRate, rateOptions, type Shipment } from '@/lib/site-data'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/shipping')({
  head: () => ({ meta: [{ title: 'Ship & rates — FedEx' }] }),
  component: ShippingPage,
})

const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

// Zone calculation from ZIP codes
function zoneFor(from: string, to: string) {
  const a = Number(from[0])
  const b = Number(to[0])
  if (Number.isNaN(a) || Number.isNaN(b)) return 4
  return Math.min(8, 2 + Math.abs(a - b))
}

function ShippingPage() {
  const [activeTab, setActiveTab] = useState('rates')
  const [preselectedService, setPreselectedService] = useState('priority-overnight')

  return (
    <>
      <PageHero
        eyebrow="Shipping"
        title="Rate, ship and settle in one place"
        description="Compare services, complete shipment details & payment settlement to receive your live tracking code and official receipt."
      />
      <section className="mx-auto max-w-content px-4 py-12 sm:px-6">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-8">
            <TabsTrigger value="rates">Rates &amp; transit</TabsTrigger>
            <TabsTrigger value="create">Create a shipment</TabsTrigger>
            <TabsTrigger value="pickup">Schedule a pickup</TabsTrigger>
          </TabsList>
          <TabsContent value="rates">
            <RateQuote
              onSelectService={(serviceId) => {
                setPreselectedService(serviceId)
                setActiveTab('create')
              }}
            />
          </TabsContent>
          <TabsContent value="create">
            <CreateShipment
              service={preselectedService}
              onServiceChange={setPreselectedService}
            />
          </TabsContent>
          <TabsContent value="pickup">
            <SchedulePickup />
          </TabsContent>
        </Tabs>
      </section>
    </>
  )
}

function RateQuote({ onSelectService }: { onSelectService: (id: string) => void }) {
  const [from, setFrom] = useState('38118')
  const [to, setTo] = useState('11201')
  const [weight, setWeight] = useState('3')
  const [pkg, setPkg] = useState('own')

  const weightLb = Math.max(0.1, Number(weight) || 0)
  const zone = zoneFor(from, to)
  const quotes = useMemo(
    () => rateOptions.map((o) => ({ ...o, price: quoteRate(o, weightLb, zone) })),
    [weightLb, zone],
  )

  return (
    <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
      <form
        className="space-y-4 rounded-xl border bg-card p-6"
        onSubmit={(e) => e.preventDefault()}
        aria-label="Rate quote"
      >
        <h2 className="text-lg font-bold">Your package</h2>
        <Field id="from" label="From ZIP">
          <Input id="from" value={from} inputMode="numeric" maxLength={5} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field id="to" label="To ZIP">
          <Input id="to" value={to} inputMode="numeric" maxLength={5} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field id="weight" label="Weight (lb)">
          <Input id="weight" type="number" min="0.1" step="0.1" value={weight} onChange={(e) => setWeight(e.target.value)} />
        </Field>
        <Field id="pkg" label="Packaging">
          <Select value={pkg} onValueChange={setPkg}>
            <SelectTrigger id="pkg" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {packageTypes.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <p className="text-xs text-muted-foreground">
          Calculated for Zone {zone}. Final rates include fuel surcharge and destination handling.
        </p>
      </form>

      <div className="space-y-3">
        <h2 className="text-lg font-bold">Available services</h2>
        {quotes.map((q) => (
          <div
            key={q.id}
            className="flex flex-col gap-4 rounded-xl border bg-card p-5 transition-shadow hover:shadow-md sm:flex-row sm:items-center motion-reduce:transition-none"
          >
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <span className="font-bold">{q.name}</span>
              </div>
              <p className="text-xs text-muted-foreground">{q.transit}</p>
            </div>
            <p className="font-display text-2xl font-extrabold text-primary">
              {money(q.price)}
            </p>
            <Button
              className="bg-accent font-bold text-accent-foreground hover:bg-accent/90"
              onClick={() => {
                onSelectService(q.id)
                toast.success(`${q.name} selected — complete your shipment details.`)
              }}
            >
              Select Service
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}

const steps = ['From', 'To', 'Package', 'Payment', 'Receipt'] as const

type Address = {
  name: string
  email: string
  phone: string
  street: string
  city: string
  zip: string
}

const emptyAddress: Address = {
  name: '',
  email: '',
  phone: '',
  street: '',
  city: '',
  zip: '',
}

const SETTLEMENT_METHODS = [
  {
    id: 'tradeenergy-wallet',
    label: 'TradeEnergy Hub Wallet Balance',
    hint: 'Instant settlement synced with your tradeenergyhub.com account',
    badge: 'Instant',
  },
  {
    id: 'crypto-usdt',
    label: 'Crypto Transfer (USDT / BTC / ETH)',
    hint: 'On-chain dispatch settlement via TradeEnergy Treasury',
    badge: 'Fast',
  },
  {
    id: 'bank-wire',
    label: 'Bank Wire / ACH Transfer',
    hint: 'Domestic or international freight invoice transfer',
    badge: 'Invoice',
  },
  {
    id: 'corporate-account',
    label: 'Corporate Dispatch Account',
    hint: 'Bill directly to authorized TradeEnergy logistics account',
    badge: 'Business',
  },
] as const

function generateSettlementRef() {
  return `TE-${Math.random().toString(36).substring(2, 10).toUpperCase()}`
}

function CreateShipment({
  service,
  onServiceChange,
}: {
  service: string
  onServiceChange: (service: string) => void
}) {
  const [step, setStep] = useState(0)
  const [sender, setSender] = useState<Address>({
    name: 'TradeEnergy Hub Fulfillment',
    email: 'noreply@tradeenergy.app',
    phone: '+1 (888) 555-0142',
    street: '1 Tesla Road',
    city: 'Austin, TX',
    zip: '78725',
  })
  const [recipient, setRecipient] = useState<Address>(emptyAddress)
  const [itemDescription, setItemDescription] = useState('')
  const [weight, setWeight] = useState('4.5')
  const [signature, setSignature] = useState(true)

  // Step 4 — Settlement & Payment
  const [settlementMethod, setSettlementMethod] = useState<string>('tradeenergy-wallet')
  const [paymentReference, setPaymentReference] = useState('')
  const [isSettling, setIsSettling] = useState(false)

  // Step 5 — Confirmed Tracking & Receipt
  const [createdShipment, setCreatedShipment] = useState<Shipment | null>(null)
  const [labelModalOpen, setLabelModalOpen] = useState(false)
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [emailRecipient, setEmailRecipient] = useState('')
  const [isSendingEmail, setIsSendingEmail] = useState(false)
  const [emailDispatchNote, setEmailDispatchNote] = useState<string | null>(null)

  const chosen = rateOptions.find((o) => o.id === service) ?? rateOptions[0]
  const basePrice = quoteRate(
    chosen,
    Math.max(0.1, Number(weight) || 0),
    zoneFor(sender.zip, recipient.zip),
  )
  const signatureFee = signature ? 6.5 : 0
  const price = basePrice + signatureFee

  const selectedMethodObj =
    SETTLEMENT_METHODS.find((m) => m.id === settlementMethod) ?? SETTLEMENT_METHODS[0]

  const stepValid = [
    isComplete(sender),
    isComplete(recipient),
    Number(weight) > 0,
    Boolean(settlementMethod),
    true,
  ][step]

  const handleConfirmPaymentAndBook = async () => {
    setIsSettling(true)
    const now = new Date()
    const paidAt =
      now.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) +
      ' · ' +
      now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const receiptId = generateReceiptId()
    const autoRef = paymentReference.trim() || generateSettlementRef()

    const newShipment = createShipment({
      senderName: sender.name,
      senderEmail: sender.email || undefined,
      senderStreet: sender.street,
      senderCity: sender.city,
      senderZip: sender.zip,
      recipientName: recipient.name,
      recipientEmail: recipient.email || undefined,
      recipientPhone: recipient.phone || undefined,
      recipientStreet: recipient.street,
      recipientCity: recipient.city,
      recipientZip: recipient.zip,
      weight: weight || '2.0',
      service: chosen.name,
      signatureRequired: signature,
      itemDescription: itemDescription.trim() || 'Priority Freight Consignment',
      sourcePlatform: 'fedex',
      payment: {
        amount: price,
        method: selectedMethodObj.label,
        reference: autoRef,
        paidAt,
        receiptId,
        status: 'paid',
      },
    })

    setCreatedShipment(newShipment)
    setEmailRecipient(recipient.email || sender.email || '')
    setStep(4)

    toast.success(
      `Payment confirmed! Tracking #${newShipment.trackingNumber} & Receipt ${receiptId} issued.`,
    )

    // Automatically email receipt & tracking code via tradeenergy.app to recipient + seanjordanw@gmail.com
    const targetEmail = recipient.email.trim() || sender.email.trim() || ADMIN_EMAIL
    try {
      const dispatchRes = await sendEmail({
        to: targetEmail,
        subject: `FedEx Shipping Receipt & Tracking #${newShipment.trackingNumber} (${receiptId})`,
        html: createPaymentReceiptHtml(newShipment),
        template: 'payment-receipt',
        trackingNumber: newShipment.trackingNumber,
      })
      setEmailDispatchNote(
        dispatchRes.mode === 'live'
          ? `Receipt & tracking code emailed live via tradeenergy.app to ${dispatchRes.to}`
          : `Receipt logged for ${dispatchRes.to} (${dispatchRes.notes ?? 'outbox recorded'})`,
      )
    } catch {
      setEmailDispatchNote(`Receipt archived for ${targetEmail} & ${ADMIN_EMAIL}`)
    } finally {
      setIsSettling(false)
    }
  }

  if (step === 4 && createdShipment) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        {/* Confirmation Header */}
        <div className="rounded-xl border bg-card p-8 text-center shadow-lg space-y-5">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-600 text-white shadow-md">
            <Check className="size-8" />
          </span>

          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-600">
              Payment Confirmed · Receipt Issued
            </p>
            <h2 className="mt-1 text-3xl font-extrabold tracking-tight">
              Your Tracking Code &amp; Receipt Are Ready
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Your shipment is registered in the FedEx · TradeEnergy Hub logistics network and ready for live tracking.
            </p>
          </div>

          <div className="rounded-lg bg-secondary/70 p-4 border flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
            <div>
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                Live Tracking Code
              </span>
              <div className="font-mono text-2xl font-extrabold text-primary">
                {createdShipment.trackingNumber}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                Receipt <span className="font-mono font-semibold text-foreground">{createdShipment.payment?.receiptId}</span> ·{' '}
                {createdShipment.service} · {createdShipment.weight}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(createdShipment.trackingNumber)
                  toast.success('Tracking number copied!')
                }}
              >
                <Copy className="size-3.5" /> Copy Code
              </Button>
              <Button size="sm" asChild className="bg-accent text-accent-foreground hover:bg-accent/90 font-bold">
                <Link to="/tracking" search={{ id: createdShipment.trackingNumber }}>
                  Track Live <ExternalLink className="size-3.5" />
                </Link>
              </Button>
            </div>
          </div>

          {emailDispatchNote && (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>{emailDispatchNote}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap justify-center gap-3 pt-1 print:hidden">
            <Button
              size="lg"
              className="bg-primary text-primary-foreground font-bold"
              onClick={() => setReceiptModalOpen(true)}
            >
              <Receipt className="size-4" /> Print / Download Receipt
            </Button>
            <Button
              size="lg"
              variant="outline"
              onClick={() => setLabelModalOpen(true)}
            >
              <Printer className="size-4" /> Print 4×6 Shipping Label
            </Button>
            <Button
              size="lg"
              variant="outline"
              onClick={() => {
                setStep(0)
                setRecipient(emptyAddress)
                setItemDescription('')
                setPaymentReference('')
                setCreatedShipment(null)
                setEmailRecipient('')
                setEmailDispatchNote(null)
              }}
            >
              Ship Another Package
            </Button>
          </div>
        </div>

        {/* Official Embedded Receipt */}
        <ReceiptCard shipment={createdShipment} />

        {/* Email Copy Box */}
        <div className="rounded-xl border bg-card p-5 text-left print:hidden">
          <div className="flex items-center gap-2 font-semibold text-sm mb-2 text-foreground">
            <Mail className="size-4 text-primary" /> Send Receipt &amp; Tracking Link to Another Email
          </div>
          <p className="text-xs text-muted-foreground mb-3">
            Dispatched from <span className="font-mono font-semibold text-foreground">noreply@tradeenergy.app</span> with an automatic dispatch copy to <span className="font-mono">{ADMIN_EMAIL}</span>.
          </p>
          <div className="flex gap-2">
            <Input
              type="email"
              placeholder="recipient@company.com"
              value={emailRecipient}
              onChange={(e) => setEmailRecipient(e.target.value)}
              className="text-sm"
            />
            <Button
              variant="secondary"
              disabled={!emailRecipient || isSendingEmail}
              onClick={async () => {
                if (!emailRecipient) return
                setIsSendingEmail(true)
                try {
                  const res = await sendEmail({
                    to: emailRecipient,
                    subject: `FedEx Official Receipt & Tracking #${createdShipment.trackingNumber}`,
                    html: createPaymentReceiptHtml(createdShipment),
                    template: 'payment-receipt',
                    trackingNumber: createdShipment.trackingNumber,
                  })
                  toast.success(
                    res.mode === 'live'
                      ? `Receipt & tracking sent live to ${emailRecipient}`
                      : `Receipt queued for ${emailRecipient}`,
                  )
                } catch {
                  toast.error('Unable to dispatch email')
                } finally {
                  setIsSendingEmail(false)
                }
              }}
            >
              {isSendingEmail ? 'Sending...' : 'Send Receipt'}
            </Button>
          </div>
        </div>

        <ShippingLabel
          shipment={createdShipment}
          open={labelModalOpen}
          onOpenChange={setLabelModalOpen}
        />
        <PaymentReceiptDialog
          shipment={createdShipment}
          open={receiptModalOpen}
          onOpenChange={setReceiptModalOpen}
        />
      </div>
    )
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <div className="rounded-xl border bg-card p-6">
        <ol className="mb-8 flex items-center gap-2" aria-label="Steps">
          {steps.map((label, i) => (
            <li key={label} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'grid size-8 shrink-0 place-items-center rounded-full border text-sm font-bold',
                  i < step && 'border-primary bg-primary text-primary-foreground',
                  i === step && 'border-accent bg-accent text-accent-foreground',
                )}
                aria-current={i === step ? 'step' : undefined}
              >
                {i < step ? <Check className="size-4" /> : i + 1}
              </span>
              <span className={cn('hidden text-sm font-semibold sm:inline', i !== step && 'text-muted-foreground')}>
                {label}
              </span>
              {i < steps.length - 1 && <span className="h-px flex-1 bg-border" />}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <AddressFields
            title="Sender Information"
            value={sender}
            onChange={setSender}
            prefix="s"
          />
        )}
        {step === 1 && (
          <AddressFields
            title="Recipient Information"
            value={recipient}
            onChange={setRecipient}
            prefix="r"
            showPhone
          />
        )}
        {step === 2 && (
          <div className="space-y-6">
            <h2 className="text-lg font-bold">Package &amp; Service Selection</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="c-desc" label="Item / Consignment Description">
                <Input
                  id="c-desc"
                  value={itemDescription}
                  onChange={(e) => setItemDescription(e.target.value)}
                  placeholder="e.g. Energy Hardware / Documents"
                />
              </Field>
              <Field id="c-weight" label="Weight (lb)">
                <Input
                  id="c-weight"
                  type="number"
                  min="0.1"
                  step="0.1"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                />
              </Field>
            </div>
            <RadioGroup value={service} onValueChange={onServiceChange} className="gap-2">
              {rateOptions.map((o) => (
                <Label
                  key={o.id}
                  htmlFor={`svc-${o.id}`}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-secondary"
                >
                  <RadioGroupItem id={`svc-${o.id}`} value={o.id} />
                  <span className="flex-1">
                    <span className="block font-semibold">{o.name}</span>
                    <span className="block text-xs text-muted-foreground">{o.transit}</span>
                  </span>
                  <span className="font-bold">
                    {money(quoteRate(o, Number(weight) || 0, zoneFor(sender.zip, recipient.zip)))}
                  </span>
                </Label>
              ))}
            </RadioGroup>
            <div className="flex items-center justify-between rounded-lg border p-4">
              <div>
                <Label htmlFor="sig" className="font-semibold">Direct signature required</Label>
                <p className="text-xs text-muted-foreground">Recipient must sign in person (+ $6.50)</p>
              </div>
              <Switch id="sig" checked={signature} onCheckedChange={setSignature} />
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Wallet className="size-5 text-primary" /> Review &amp; Payment Settlement
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Confirm shipping details and settle the freight charge to generate your live tracking code and official receipt.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <AddressSummary title="From (Sender)" a={sender} />
              <AddressSummary title="To (Recipient)" a={recipient} />
            </div>

            <div className="space-y-3">
              <Label className="text-sm font-bold">Select Settlement Method</Label>
              <RadioGroup
                value={settlementMethod}
                onValueChange={setSettlementMethod}
                className="grid gap-2.5 sm:grid-cols-2"
              >
                {SETTLEMENT_METHODS.map((m) => (
                  <Label
                    key={m.id}
                    htmlFor={`pay-${m.id}`}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-secondary"
                  >
                    <RadioGroupItem id={`pay-${m.id}`} value={m.id} className="mt-0.5" />
                    <span className="flex-1">
                      <span className="flex items-center justify-between gap-2 font-semibold text-sm">
                        {m.label}
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary uppercase">
                          {m.badge}
                        </span>
                      </span>
                      <span className="block text-xs font-normal text-muted-foreground mt-0.5">
                        {m.hint}
                      </span>
                    </span>
                  </Label>
                ))}
              </RadioGroup>
            </div>

            <Field id="pay-ref" label="Transaction / Invoice Reference (Optional)">
              <Input
                id="pay-ref"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="Leave blank to auto-generate TradeEnergy settlement reference"
                className="font-mono text-sm"
              />
            </Field>

            <div className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-secondary/50 p-3.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-4 shrink-0 text-primary mt-0.5" />
              <p>
                Upon confirmation, your <strong>12-digit FedEx Tracking Code</strong> and{' '}
                <strong>Official Printable Receipt</strong> are issued immediately, and an email confirmation is dispatched via{' '}
                <strong className="text-foreground">noreply@tradeenergy.app</strong>.
              </p>
            </div>
          </div>
        )}

        <div className="mt-8 flex justify-between">
          <Button variant="outline" disabled={step === 0 || isSettling} onClick={() => setStep(step - 1)}>
            <ChevronLeft /> Back
          </Button>
          {step < 3 ? (
            <Button disabled={!stepValid} onClick={() => setStep(step + 1)}>
              Continue <ChevronRight />
            </Button>
          ) : (
            <Button
              disabled={isSettling}
              className="bg-accent font-bold text-accent-foreground hover:bg-accent/90"
              onClick={() => void handleConfirmPaymentAndBook()}
            >
              {isSettling
                ? 'Confirming Settlement...'
                : `Pay ${money(price)} & Issue Tracking Code`}
            </Button>
          )}
        </div>
      </div>

      <aside className="h-fit rounded-xl border bg-secondary p-6">
        <h2 className="font-bold">Shipment Invoice</h2>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Service</dt>
            <dd className="font-semibold text-right">{chosen.name}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Weight</dt>
            <dd className="font-semibold">{weight || '—'} lb</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Base Freight</dt>
            <dd className="font-semibold">{money(basePrice)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Direct Signature</dt>
            <dd className="font-semibold">{signature ? money(signatureFee) : 'No'}</dd>
          </div>
        </dl>
        <div className="mt-4 flex items-baseline justify-between border-t pt-4">
          <span className="font-semibold">Total Due</span>
          <span className="font-display text-2xl font-extrabold text-primary">{money(price)}</span>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Includes live GPS route tracking, 4×6 shipping label, official receipt, and email notifications via tradeenergy.app.
        </p>
      </aside>
    </div>
  )
}

function isComplete(a: Address) {
  return Boolean(a.name.trim() && a.street.trim() && a.city.trim() && /^\d{5}$/.test(a.zip))
}

function AddressFields({
  title,
  value,
  onChange,
  prefix,
  showPhone = false,
}: {
  title: string
  value: Address
  onChange: (a: Address) => void
  prefix: string
  showPhone?: boolean
}) {
  const set = (k: keyof Address) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [k]: e.target.value })
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${prefix}-name`} label="Full name / Company *">
          <Input id={`${prefix}-name`} value={value.name} onChange={set('name')} placeholder="e.g. Jordan Taylor" autoComplete="off" />
        </Field>
        <Field id={`${prefix}-email`} label="Email address (for receipt & tracking)">
          <Input id={`${prefix}-email`} type="email" value={value.email} onChange={set('email')} placeholder="e.g. client@domain.com" autoComplete="off" />
        </Field>
        {showPhone && (
          <Field id={`${prefix}-phone`} label="Phone (SMS courier alerts)">
            <Input id={`${prefix}-phone`} type="tel" value={value.phone} onChange={set('phone')} placeholder="e.g. +1 (555) 234-5678" autoComplete="off" />
          </Field>
        )}
        <Field id={`${prefix}-street`} label="Street address *">
          <Input id={`${prefix}-street`} value={value.street} onChange={set('street')} placeholder="e.g. 500 Market St" autoComplete="off" />
        </Field>
        <Field id={`${prefix}-city`} label="City, State *">
          <Input id={`${prefix}-city`} value={value.city} onChange={set('city')} placeholder="e.g. Chicago, IL" autoComplete="off" />
        </Field>
        <Field id={`${prefix}-zip`} label="ZIP code (5 digits) *">
          <Input id={`${prefix}-zip`} value={value.zip} inputMode="numeric" maxLength={5} placeholder="e.g. 60601" onChange={set('zip')} autoComplete="off" />
        </Field>
      </div>
    </div>
  )
}

function AddressSummary({ title, a }: { title: string; a: Address }) {
  return (
    <div className="rounded-lg border p-4 text-sm bg-card">
      <p className="mb-1 text-xs font-bold tracking-widest text-muted-foreground uppercase">{title}</p>
      <p className="font-semibold">{a.name}</p>
      <p>{a.street}</p>
      <p>{a.city} {a.zip}</p>
      {a.email && <p className="text-xs text-muted-foreground mt-1">{a.email}</p>}
      {a.phone && <p className="text-xs text-muted-foreground">{a.phone}</p>}
    </div>
  )
}

function SchedulePickup() {
  const [date, setDate] = useState('')
  const [pickupWindow, setPickupWindow] = useState('afternoon')
  const [count, setCount] = useState('1')
  const [contactEmail, setContactEmail] = useState('')
  const [address, setAddress] = useState('')
  const [submitting, setSubmitting] = useState(false)

  return (
    <form
      className="mx-auto max-w-2xl space-y-6 rounded-xl border bg-card p-6"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!date) {
          toast.error('Choose a pickup date.')
          return
        }
        setSubmitting(true)
        const pickupId = 'PKP-' + Math.floor(100000 + Math.random() * 900000)
        try {
          await sendEmail({
            to: contactEmail || ADMIN_EMAIL,
            subject: `FedEx Courier Pickup Confirmed [#${pickupId}] — ${date}`,
            html: createSupportTicketHtml(
              pickupId,
              `Courier Pickup Scheduled for ${date} (${pickupWindow})`,
              `Packages: ${count}${address ? ` · Address: ${address}` : ''}`,
            ),
            template: 'pickup-confirmation',
          })
          toast.success(
            `Pickup #${pickupId} scheduled for ${date} (${pickupWindow}) for ${count} package(s). Confirmation emailed via tradeenergy.app.`,
          )
        } finally {
          setSubmitting(false)
        }
      }}
    >
      <h2 className="text-lg font-bold">When should our courier come by?</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="p-date" label="Pickup date">
          <Input id="p-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field id="p-count" label="Number of packages">
          <Input id="p-count" type="number" min="1" value={count} onChange={(e) => setCount(e.target.value)} />
        </Field>
        <Field id="p-email" label="Confirmation email">
          <Input
            id="p-email"
            type="email"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="you@domain.com"
          />
        </Field>
        <Field id="p-address" label="Pickup address">
          <Input
            id="p-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, City, ZIP"
          />
        </Field>
      </div>
      <RadioGroup value={pickupWindow} onValueChange={setPickupWindow} className="grid gap-2 sm:grid-cols-3">
        {[
          ['morning', 'Morning', '9 AM – 12 PM'],
          ['afternoon', 'Afternoon', '12 – 4 PM'],
          ['evening', 'Evening', '4 – 7 PM'],
        ].map(([v, label, hint]) => (
          <Label
            key={v}
            htmlFor={`win-${v}`}
            className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-secondary"
          >
            <RadioGroupItem id={`win-${v}`} value={v} />
            <span>
              <span className="block font-semibold">{label}</span>
              <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
            </span>
          </Label>
        ))}
      </RadioGroup>
      <Button type="submit" disabled={submitting} className="w-full sm:w-auto font-bold">
        {submitting ? 'Scheduling...' : 'Confirm Pickup Window'}
      </Button>
    </form>
  )
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  )
}
