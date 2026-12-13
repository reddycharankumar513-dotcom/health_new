import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { FlaskConical, PackageCheck, Pill, QrCode, ShoppingBag, Truck } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { isRoleAllowed } from '../../utils/domainRules';
import type {
  DiagnosticTest,
  LabBooking,
  LabWorkflowStatus,
  MedicineBatch,
  PharmacyOrder,
  PurchaseRequest,
} from '../../types/healthcare';

const NEXT_LAB_STAGE: Partial<Record<LabWorkflowStatus, LabWorkflowStatus>> = {
  booked: 'sample_collected',
  sample_collected: 'processing',
  processing: 'result_entered',
  result_entered: 'reviewed',
  reviewed: 'report_published',
};

export function PharmacyDiagnosticsPanel({ mode }: { mode: 'pharmacy' | 'diagnostics' | 'suppliers' }) {
  const qc = useQueryClient();
  const { demoRole } = useAppStore();
  const canRaisePurchaseRequest = isRoleAllowed(demoRole, 'manage_pharmacy_inventory');
  const canManageSuppliers = isRoleAllowed(demoRole, 'manage_suppliers');
  const [medSearch, setMedSearch] = useState('');
  const [qrInput, setQrInput] = useState('BHC:BATCH:PCM-2026-A1');
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');
  const [rxRef, setRxRef] = useState('RX-2026-114');
  const [homeCollection, setHomeCollection] = useState(true);
  const [prItem, setPrItem] = useState('Paracetamol 650mg Tablets (Box of 100 Strips)');
  const [prQty, setPrQty] = useState(50);
  const [prTotal, setPrTotal] = useState(1850);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    QRCode.toDataURL(qrInput || 'BHC:BATCH:PCM-2026-A1', { width: 120, margin: 1 })
      .then(setQrPreviewUrl)
      .catch(() => {});
  }, [qrInput]);

  const { data: pharmData } = useQuery<{
    batches: MedicineBatch[];
    orders: PharmacyOrder[];
    purchaseRequests: PurchaseRequest[];
  }>({
    queryKey: ['pharmacy-directory'],
    queryFn: () => apiRequest('/pharmacy/directory'),
    enabled: mode === 'pharmacy',
  });

  const { data: supplierData } = useQuery<{
    wholesaleCatalogue: { id: string; sku: string; name: string; category: string; unitPriceInr: number; supplierName: string }[];
    purchaseRequests: PurchaseRequest[];
  }>({
    queryKey: ['suppliers-overview'],
    queryFn: () => apiRequest('/suppliers/overview'),
    enabled: mode === 'suppliers',
  });

  const { data: diagData } = useQuery<{
    tests: DiagnosticTest[];
    bookings: LabBooking[];
  }>({
    queryKey: ['diagnostics'],
    queryFn: () => apiRequest('/diagnostics'),
    enabled: mode === 'diagnostics',
  });

  const scanQrMutation = useMutation({
    mutationFn: (confirmDispense: boolean) =>
      apiRequest<{ found: boolean; valid?: boolean; dispensed?: boolean; batch?: MedicineBatch; message?: string }>(
        '/pharmacy/scan-qr',
        {
          method: 'POST',
          body: JSON.stringify({ qrCodeValue: qrInput, quantity: 1, confirmDispense }),
        }
      ),
    onSuccess: (res) => {
      if (!res.found) {
        setFeedback({ type: 'err', text: res.message || 'Unrecognized batch code; manual selection required.' });
      } else {
        setFeedback({
          type: 'ok',
          text: res.dispensed
            ? `Confirmed sale & deducted 1 unit from batch ${res.batch?.batchNumber} (${res.batch?.availableQuantity} left).`
            : `Verified batch ${res.batch?.batchNumber} · Expiry ${res.batch?.expiryDate} · Available ${res.batch?.availableQuantity}.`,
        });
        qc.invalidateQueries({ queryKey: ['pharmacy-directory'] });
      }
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Batch blocked' }),
  });

  const orderMedMutation = useMutation({
    mutationFn: ({ batchId, requiresRx }: { batchId: string; requiresRx: boolean }) =>
      apiRequest('/pharmacy/orders', {
        method: 'POST',
        body: JSON.stringify({
          batchId,
          quantity: 1,
          paymentMethod: 'pay_at_pharmacy',
          prescriptionRef: requiresRx ? rxRef : undefined,
        }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Medicine order placed with Pay-at-Pharmacy invoice generated.' });
      qc.invalidateQueries({ queryKey: ['pharmacy-directory'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Order failed' }),
  });

  const verifyOrderMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'confirm' | 'deliver' | 'reject' }) =>
      apiRequest(`/pharmacy/orders/${id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pharmacy-directory'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed' }),
  });

  const bookTestMutation = useMutation({
    mutationFn: (testId: string) =>
      apiRequest('/diagnostics/bookings', {
        method: 'POST',
        body: JSON.stringify({ testId, homeCollection }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Diagnostic test booked with sample barcode & Pay-at-Lab invoice.' });
      qc.invalidateQueries({ queryKey: ['diagnostics'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Booking failed' }),
  });

  const advanceLabMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: LabWorkflowStatus }) =>
      apiRequest(`/diagnostics/bookings/${id}/advance`, {
        method: 'PATCH',
        body: JSON.stringify({ nextStatus }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['diagnostics'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Transition denied' }),
  });

  const createPurchaseRequestMutation = useMutation({
    mutationFn: () =>
      apiRequest('/pharmacy/purchase-requests', {
        method: 'POST',
        body: JSON.stringify({ itemName: prItem, quantity: prQty, estimatedTotalInr: prTotal }),
      }),
    onSuccess: () => {
      setFeedback({ type: 'ok', text: 'Wholesale purchase request logged with verified medical supplier.' });
      qc.invalidateQueries({ queryKey: ['suppliers-overview'] });
      qc.invalidateQueries({ queryKey: ['pharmacy-directory'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Purchase request denied' }),
  });

  const advanceSupplierPrMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ purchaseRequest: PurchaseRequest }>(`/suppliers/purchase-requests/${id}`, {
        method: 'PATCH',
      }),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        text:
          res.purchaseRequest.status === 'received_confirmed'
            ? `Receipt confirmed for ${res.purchaseRequest.id} — batch stock replenished.`
            : `Purchase order ${res.purchaseRequest.id} moved to ${res.purchaseRequest.status}.`,
      });
      qc.invalidateQueries({ queryKey: ['suppliers-overview'] });
      qc.invalidateQueries({ queryKey: ['pharmacy-directory'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Supplier authorization required' }),
  });

  if (mode === 'suppliers') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Medical Supplier & Wholesale Replenishment</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Browse wholesale medicine & equipment catalogues, raise pharmacy/hospital purchase requests, and replenish stock strictly upon receipt confirmation.
          </p>
        </div>

        {feedback && (
          <div className={`p-3.5 rounded-xl border text-sm font-medium ${feedback.type === 'ok' ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300' : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'}`}>
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-6">
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Truck className="w-4 h-4 text-[#2563EB]" />
                <span>Raise Pharmacy / Hospital Purchase Request</span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createPurchaseRequestMutation.mutate();
                }}
                className="space-y-3"
              >
                <div>
                  <label htmlFor="pr-item" className="block text-xs font-medium mb-1">Wholesale Item</label>
                  <input
                    id="pr-item"
                    type="text"
                    required
                    value={prItem}
                    onChange={(e) => setPrItem(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pr-qty" className="block text-xs font-medium mb-1">Units / Strips</label>
                    <input
                      id="pr-qty"
                      type="number"
                      min={1}
                      max={10000}
                      value={prQty}
                      onChange={(e) => setPrQty(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="pr-total" className="block text-xs font-medium mb-1">Est. Value (INR)</label>
                    <input
                      id="pr-total"
                      type="number"
                      min={1}
                      value={prTotal}
                      onChange={(e) => setPrTotal(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={!canRaisePurchaseRequest}
                  className="w-full py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {canRaisePurchaseRequest
                    ? 'Submit Purchase Request'
                    : 'Switch to Pharmacy Admin / Pharmacist to Raise PO'}
                </button>
              </form>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h2 className="text-sm font-semibold">Wholesale Medicine & Equipment Catalogue</h2>
              {(supplierData?.wholesaleCatalogue || []).map((item) => (
                <div key={item.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-sm">{item.name}</p>
                    <p className="text-slate-500">{item.sku} · {item.category} · {item.supplierName}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPrItem(item.name);
                      setPrTotal(item.unitPriceInr);
                    }}
                    className="px-2.5 py-1.5 font-semibold rounded bg-slate-100 dark:bg-slate-800 hover:bg-[#2563EB] hover:text-white shrink-0 font-mono"
                  >
                    ₹{item.unitPriceInr}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-base font-semibold">Purchase Orders & Dispatch Confirmation</h2>
            <div className="space-y-3">
              {(supplierData?.purchaseRequests || []).map((pr) => (
                <div key={pr.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className="font-bold">{pr.id}</span>
                      <span className="text-[#0D9488] font-semibold">{pr.status.replace('_', ' ')}</span>
                    </div>
                    <p className="text-sm font-semibold mt-0.5">{pr.itemName} (Qty: {pr.quantity})</p>
                    <p className="text-xs text-slate-500">
                      {pr.requesterOrg} → {pr.supplierName} · ₹{pr.estimatedTotalInr}
                    </p>
                  </div>
                  {pr.status !== 'received_confirmed' && (
                    <button
                      type="button"
                      disabled={!canManageSuppliers}
                      onClick={() => advanceSupplierPrMutation.mutate(pr.id)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 shrink-0"
                    >
                      {!canManageSuppliers
                        ? 'Supplier Role Required'
                        : pr.status === 'dispatched'
                        ? 'Confirm Receipt & Add Stock'
                        : 'Advance Order'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'diagnostics') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Diagnostic Laboratory LIMS</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Book tests with home sample collection, track barcoded samples, and publish versioned clinical reports.
          </p>
        </div>

        {feedback && (
          <div className={`p-3.5 rounded-xl border text-sm font-medium ${feedback.type === 'ok' ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300' : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'}`}>
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <FlaskConical className="w-4 h-4 text-[#0D9488]" />
                <span>Diagnostic Test Catalogue</span>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={homeCollection}
                  onChange={(e) => setHomeCollection(e.target.checked)}
                />
                Home Collection
              </label>
            </div>
            <div className="space-y-3">
              {(diagData?.tests || []).map((t) => (
                <div key={t.id} className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#0D9488] font-medium">{t.category} · {t.turnaroundHours}h TAT</p>
                    <p className="text-sm font-semibold">{t.name}</p>
                    <p className="text-xs text-slate-500">{t.labName} · {t.sampleType}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold font-mono tabular-nums">₹{t.priceInr}</p>
                    <button
                      type="button"
                      onClick={() => bookTestMutation.mutate(t.id)}
                      className="mt-1 px-3 py-1 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
                    >
                      Book Test
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-base font-semibold">Sample Tracking & Report Approval Pipeline</h2>
            <p className="text-xs text-slate-500">
              Workflow: Booked → Sample Collected → Processing → Result Entered → Reviewed → Report Published
            </p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(diagData?.bookings || []).map((b) => {
                const next = NEXT_LAB_STAGE[b.status];
                return (
                  <div key={b.id} className="py-3.5 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-mono text-slate-500">
                          Barcode: {b.sampleBarcode} · v{b.reportVersion} · {b.homeCollection ? 'Home Pickup' : 'Walk-in Lab'}
                        </p>
                        <p className="text-sm font-semibold">{b.testName}</p>
                        <p className="text-xs text-slate-500">{b.patientName} · Stage: <strong className="text-[#2563EB] dark:text-[#22D3EE]">{b.status.replace('_', ' ')}</strong></p>
                      </div>
                      {next && (
                        <button
                          type="button"
                          onClick={() => advanceLabMutation.mutate({ id: b.id, nextStatus: next })}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700 self-start sm:self-center"
                        >
                          Advance → {next.replace('_', ' ')}
                        </button>
                      )}
                    </div>
                    {b.resultSummary && (
                      <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                        {b.resultSummary}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const filteredBatches = (pharmData?.batches || []).filter(
    (b) => !medSearch.trim() || b.medicineName.toLowerCase().includes(medSearch.toLowerCase()) || b.pharmacyName.toLowerCase().includes(medSearch.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Unified Pharmacy Marketplace & QR Inventory</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Compare prices across participating pharmacies, verify Schedule-H prescriptions, and validate QR batch safety before dispensing.
        </p>
      </div>

      {feedback && (
        <div className={`p-3.5 rounded-xl border text-sm font-medium ${feedback.type === 'ok' ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300' : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'}`}>
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* QR Inventory Scanner */}
        <div className="lg:col-span-5 space-y-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <QrCode className="w-4 h-4 text-[#2563EB]" />
              <span>QR Batch Verification & Counter Dispense</span>
            </div>
            <div className="flex items-center gap-4">
              {qrPreviewUrl && (
                <img
                  src={qrPreviewUrl}
                  alt="Generated batch QR code"
                  className="w-24 h-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-1"
                />
              )}
              <div className="flex-1 space-y-2">
                <label htmlFor="qr-code-input" className="block text-xs font-medium">Scanned QR / Batch Code</label>
                <select
                  id="qr-code-input"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="BHC:BATCH:PCM-2026-A1">BHC:BATCH:PCM-2026-A1 (Valid Stock)</option>
                  <option value="BHC:BATCH:ATR-2026-C9">BHC:BATCH:ATR-2026-C9 (Low Stock)</option>
                  <option value="BHC:BATCH:AMX-2024-EXP">BHC:BATCH:AMX-2024-EXP (Expired Batch Guard)</option>
                  <option value="BHC:BATCH:ORS-2026-RCL">BHC:BATCH:ORS-2026-RCL (Recalled Batch Guard)</option>
                  <option value="UNKNOWN-CODE-99">UNKNOWN-CODE-99 (Manual Batch Prompt)</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => scanQrMutation.mutate(false)}
                className="flex-1 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#2563EB]"
              >
                Verify Batch
              </button>
              <button
                type="button"
                onClick={() => scanQrMutation.mutate(true)}
                className="flex-1 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700"
              >
                Confirm Sale & Deduct
              </button>
            </div>
          </div>

          {/* Pharmacist Verification Queue */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <PackageCheck className="w-4 h-4 text-[#0D9488]" />
              <span>Pharmacy Orders & Prescription Verification</span>
            </div>
            <div className="space-y-3">
              {(pharmData?.orders || []).map((ord) => (
                <div key={ord.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold">{ord.id}</span>
                    <span className="text-[#2563EB] font-semibold">{ord.status.replace('_', ' ')}</span>
                  </div>
                  <p className="text-sm font-semibold">{ord.medicineName} × {ord.quantity} · ₹{ord.totalInr}</p>
                  <p className="text-xs text-slate-500">{ord.pharmacyName} · {ord.paymentMethod.replace(/_/g, ' ')}</p>
                  {ord.status === 'pending_verification' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => verifyOrderMutation.mutate({ id: ord.id, action: 'confirm' })}
                        className="px-2.5 py-1 text-xs font-semibold rounded bg-[#0D9488] text-white"
                      >
                        Pharmacist Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => verifyOrderMutation.mutate({ id: ord.id, action: 'reject' })}
                        className="px-2.5 py-1 text-xs font-semibold rounded border border-red-300 text-red-600"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {ord.status === 'confirmed' && (
                    <button
                      type="button"
                      onClick={() => verifyOrderMutation.mutate({ id: ord.id, action: 'deliver' })}
                      className="px-2.5 py-1 text-xs font-semibold rounded bg-[#2563EB] text-white"
                    >
                      Mark Dispensed & Deduct Stock
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Marketplace Catalogue & Price Comparison */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Pill className="w-4 h-4 text-[#2563EB]" />
              <span>Participating Pharmacy Stock & Price Comparison</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Filter medicine or pharmacy..."
                value={medSearch}
                onChange={(e) => setMedSearch(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <input
                type="text"
                aria-label="Prescription reference"
                placeholder="Rx Ref"
                value={rxRef}
                onChange={(e) => setRxRef(e.target.value)}
                className="w-28 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredBatches.map((b) => {
              const expired = new Date(b.expiryDate) <= new Date();
              const blocked = b.recalled || expired;
              const requiresRx = b.medicineName.includes('Atorvastatin') || b.medicineName.includes('Amoxicillin');
              return (
                <div key={b.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold">{b.medicineName}</p>
                    <p className="text-xs text-slate-500">
                      {b.pharmacyName} · Batch {b.batchNumber} · Exp {b.expiryDate} · Stock{' '}
                      <span className="font-mono">{b.availableQuantity - b.reservedQuantity}</span>
                      {b.recalled ? ' · RECALLED' : expired ? ' · EXPIRED' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-bold font-mono tabular-nums">₹{b.sellingPriceInr}</span>
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => orderMedMutation.mutate({ batchId: b.id, requiresRx })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      {blocked ? 'Blocked' : 'Order (Pay at Pickup)'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
