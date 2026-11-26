import { CheckCircle2, Copy, Printer, Receipt } from 'lucide-react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { BarcodeSVG } from '@/components/site/shipping-label'
import type { Shipment } from '@/lib/site-data'

const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export function ReceiptCard({ shipment }: { shipment: Shipment }) {
  const payment = shipment.payment
  const receiptId = payment?.receiptId || `RCP-${shipment.trackingNumber.slice(-6)}`
  const paidAt = payment?.paidAt || new Date().toLocaleString()
  const amount = payment ? money(payment.amount) : 'Settled'

  return (
    <div
      id="official-payment-receipt"
      className="rounded-xl border-2 border-border bg-white text-neutral-900 shadow-sm overflow-hidden text-left print:border print:shadow-none"
    >
      {/* Top Banner */}
      <div className="bg-[#4D148C] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xl font-black tracking-tight">
            Fed<span className="text-[#FF6200]">Ex</span>{' '}
            <span className="text-xs font-semibold uppercase tracking-widest opacity-80 ml-1">
              Official Receipt
            </span>
          </div>
          <p className="text-xs opacity-75">
            TradeEnergy Hub Logistics Partner · noreply@tradeenergy.app
          </p>
        </div>
        <Badge className="bg-emerald-500 text-white hover:bg-emerald-500 border-none">
          <CheckCircle2 className="size-3.5 mr-1" />
          {payment?.status === 'pending_verification' ? 'Settlement Pending' : 'Paid & Verified'}
        </Badge>
      </div>

      <div className="p-6 space-y-5 text-sm">
        {/* Receipt Meta & Tracking */}
        <div className="grid gap-4 sm:grid-cols-2 rounded-lg bg-neutral-50 border p-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
              Tracking Number
            </p>
            <p className="font-mono text-lg font-extrabold text-[#4D148C]">
              {shipment.trackingNumber}
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
              Receipt ID
            </p>
            <p className="font-mono text-sm font-bold text-neutral-900">{receiptId}</p>
            <p className="text-xs text-neutral-500">{paidAt}</p>
          </div>
        </div>

        {/* Shipper / Recipient */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500 mb-1">
              From (Shipper)
            </p>
            <p className="font-bold text-neutral-900">
              {shipment.senderName || 'FedEx Dispatch Office'}
            </p>
            <p className="text-xs text-neutral-600">
              {shipment.senderAddress || shipment.origin}
            </p>
            {shipment.senderEmail && (
              <p className="text-xs text-neutral-500 mt-0.5">{shipment.senderEmail}</p>
            )}
          </div>
          <div className="rounded-lg border p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500 mb-1">
              To (Recipient)
            </p>
            <p className="font-bold text-neutral-900">
              {shipment.recipientName || 'Consignee'}
            </p>
            <p className="text-xs text-neutral-600">
              {shipment.recipientAddress || shipment.destination}
            </p>
            {(shipment.recipientEmail || shipment.recipientPhone) && (
              <p className="text-xs text-neutral-500 mt-0.5">
                {[shipment.recipientEmail, shipment.recipientPhone].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>

        {/* Itemized Charges */}
        <dl className="divide-y divide-neutral-200 border-t border-b py-1 text-sm">
          {shipment.itemDescription && (
            <div className="flex justify-between py-2">
              <dt className="text-neutral-500">Consignment</dt>
              <dd className="font-semibold text-neutral-900 text-right">
                {shipment.itemDescription}
              </dd>
            </div>
          )}
          <div className="flex justify-between py-2">
            <dt className="text-neutral-500">Service Level</dt>
            <dd className="font-semibold text-neutral-900">{shipment.service}</dd>
          </div>
          <div className="flex justify-between py-2">
            <dt className="text-neutral-500">Weight &amp; Pieces</dt>
            <dd className="font-semibold text-neutral-900">
              {shipment.weight} · {shipment.pieces} piece(s)
            </dd>
          </div>
          <div className="flex justify-between py-2">
            <dt className="text-neutral-500">Estimated Delivery</dt>
            <dd className="font-semibold text-neutral-900">{shipment.estimatedDelivery}</dd>
          </div>
          {payment && (
            <>
              <div className="flex justify-between py-2">
                <dt className="text-neutral-500">Settlement Method</dt>
                <dd className="font-semibold text-neutral-900">{payment.method}</dd>
              </div>
              {payment.reference && (
                <div className="flex justify-between py-2">
                  <dt className="text-neutral-500">Payment Reference</dt>
                  <dd className="font-mono text-xs font-semibold text-neutral-900">
                    {payment.reference}
                  </dd>
                </div>
              )}
            </>
          )}
          <div className="flex justify-between py-3 text-base">
            <dt className="font-bold text-neutral-900">Total Paid</dt>
            <dd className="font-display font-extrabold text-[#4D148C] text-lg">{amount}</dd>
          </div>
        </dl>

        {/* Barcode */}
        <div className="pt-1 flex flex-col items-center">
          <BarcodeSVG value={shipment.trackingNumber} />
          <p className="mt-2 text-[11px] text-neutral-500 text-center">
            Official Dispatch Receipt · Synced with TradeEnergy Hub (tradeenergyhub.com)
          </p>
        </div>
      </div>
    </div>
  )
}

export function PaymentReceiptDialog({
  shipment,
  open,
  onOpenChange,
}: {
  shipment: Shipment
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto print:border-none print:shadow-none print:max-w-none">
        <DialogHeader className="print:hidden flex flex-row items-center justify-between gap-2 pr-6">
          <div>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Receipt className="size-4 text-primary" /> Official Payment &amp; Shipping Receipt
            </DialogTitle>
            <DialogDescription className="text-xs">
              Print or save as PDF for your records
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(shipment.trackingNumber)
                toast.success('Tracking number copied!')
              }}
            >
              <Copy className="size-3.5" /> Copy ID
            </Button>
            <Button
              size="sm"
              className="bg-primary text-primary-foreground font-bold"
              onClick={() => window.print()}
            >
              <Printer className="size-3.5" /> Print Receipt
            </Button>
          </div>
        </DialogHeader>

        <ReceiptCard shipment={shipment} />
      </DialogContent>
    </Dialog>
  )
}
