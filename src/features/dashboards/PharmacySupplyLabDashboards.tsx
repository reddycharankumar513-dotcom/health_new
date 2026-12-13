import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ClipboardList, FlaskConical, PackagePlus, ShoppingCart } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input, SelectInput } from '../../components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { KpiCard } from '../../components/shared/KpiCard';
import { PharmacyDiagnosticsPanel } from '../pharmacy/PharmacyDiagnosticsPanel';
import { formatCurrencyInr } from '../../lib/utils';
import type {
  DiagnosticTest,
  LabBooking,
  LabQualityControl,
  Medicine,
  MedicineBatch,
  PharmacyGoodsReceipt,
  PurchaseRequest,
} from '../../types/healthcare';

export function PharmacyAdminDashboard() {
  const qc = useQueryClient();
  const [poId, setPoId] = useState('po-1');
  const [batchNumber, setBatchNumber] = useState('BHC-AT20-2026A');
  const [receivedQty, setReceivedQty] = useState(50);
  const [damagedQty, setDamagedQty] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const { data } = useQuery<{
    medicines: Medicine[];
    batches: MedicineBatch[];
    purchaseRequests: PurchaseRequest[];
    goodsReceipts: PharmacyGoodsReceipt[];
  }>({
    queryKey: ['supply-pharmacy-admin'],
    queryFn: () => apiRequest('/supply/pharmacy-admin'),
  });

  const grnMutation = useMutation({
    mutationFn: () =>
      apiRequest('/supply/pharmacy-admin/grn', {
        method: 'POST',
        body: JSON.stringify({
          poId,
          pharmacyId: 'phm-blr-1',
          supplierName: 'Bharat MedSupply Wholesale (Demo)',
          itemName: 'Atorvastatin 20mg Strip',
          batchNumber,
          receivedQty: Number(receivedQty),
          damagedQty: Number(damagedQty),
        }),
      }),
    onSuccess: () => {
      setNotice('Goods Receipt Note (GRN) recorded and batch stock incremented.');
      qc.invalidateQueries({ queryKey: ['supply-pharmacy-admin'] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const now = Date.now();
  const expiringOrExpired = (data?.batches || []).filter(
    (b) => b.recalled || new Date(b.expiryDate).getTime() - now < 60 * 24 * 3600 * 1000
  );
  const lowStock = (data?.batches || []).filter(
    (b) => b.availableQuantity - b.reservedQuantity <= b.lowStockThreshold
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Catalogue SKUs" value={data?.medicines.length || 0} tone="info" />
        <KpiCard label="Active Batches" value={data?.batches.length || 0} tone="teal" />
        <KpiCard label="Expiry / Recall Watch" value={expiringOrExpired.length} tone={expiringOrExpired.length ? 'danger' : 'teal'} />
        <KpiCard label="Low-Stock Batches" value={lowStock.length} tone="warning" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-[#0B4D8C]" />
            <span>Record Goods Receipt Note (GRN)</span>
          </CardTitle>
          <CardDescription>Confirm supplier deliveries against purchase orders and update batch quantities.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              grnMutation.mutate();
            }}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <SelectInput value={poId} onChange={(e) => setPoId(e.target.value)}>
              {(data?.purchaseRequests || []).map((pr) => (
                <option key={pr.id} value={pr.id}>{pr.id} · {pr.itemName}</option>
              ))}
            </SelectInput>
            <Input value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} placeholder="Batch Number" required />
            <Input type="number" min={1} value={receivedQty} onChange={(e) => setReceivedQty(Number(e.target.value))} placeholder="Received Qty" required />
            <Input type="number" min={0} value={damagedQty} onChange={(e) => setDamagedQty(Number(e.target.value))} placeholder="Damaged Qty" />
            <Button type="submit" disabled={grnMutation.isPending}>Confirm GRN</Button>
          </form>
          {notice && <p className="text-xs font-semibold text-[#0F766E]">{notice}</p>}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Batch Inventory & Expiry Surveillance</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Medicine & Batch</TableHead>
                  <TableHead>Expiry</TableHead>
                  <TableHead>Available</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.batches || []).map((b) => {
                  const expired = new Date(b.expiryDate).getTime() <= now;
                  return (
                    <TableRow key={b.id}>
                      <TableCell>
                        <p className="font-semibold">{b.medicineName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{b.batchNumber}</p>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{b.expiryDate}</TableCell>
                      <TableCell className="font-mono">{b.availableQuantity}</TableCell>
                      <TableCell>
                        <Badge variant={b.recalled || expired ? 'danger' : 'success'}>
                          {b.recalled ? 'Recalled' : expired ? 'Expired' : 'Active'}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Recent Goods Receipts</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {(data?.goodsReceipts || []).map((g) => (
              <div key={g.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <div>
                  <p className="font-bold">{g.itemName} · <span className="font-mono">{g.batchNumber}</span></p>
                  <p className="text-slate-500">{g.supplierName} · Received by {g.receivedBy}</p>
                </div>
                <Badge variant="success">+{g.receivedQty} units</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function PharmacistPosDashboard() {
  const qc = useQueryClient();
  const [cart, setCart] = useState<{ batchId: string; medicineName: string; priceInr: number; quantity: number }[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [qty, setQty] = useState(1);
  const [patientName, setPatientName] = useState('Walk-In Counter Patient');
  const [paymentMode, setPaymentMode] = useState<'pay_at_pharmacy' | 'cash_counter'>('pay_at_pharmacy');
  const [posNotice, setPosNotice] = useState<string | null>(null);

  const { data } = useQuery<{ batches: MedicineBatch[] }>({
    queryKey: ['supply-pharmacy-pos-batches'],
    queryFn: () => apiRequest('/supply/pharmacy-admin'),
  });

  const checkoutMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ invoice: { receiptNumber: string; amountInr: number } }>('/supply/pharmacy-pos/checkout', {
        method: 'POST',
        body: JSON.stringify({
          patientName,
          paymentMode,
          items: cart.map((c) => ({ batchId: c.batchId, quantity: c.quantity })),
        }),
      }),
    onSuccess: (res) => {
      setCart([]);
      setPosNotice(`Offline Counter Receipt ${res.invoice.receiptNumber} issued (${formatCurrencyInr(res.invoice.amountInr)}).`);
      qc.invalidateQueries({ queryKey: ['supply-pharmacy-pos-batches'] });
      qc.invalidateQueries({ queryKey: ['pharmacy-overview'] });
    },
    onError: (e: Error) => setPosNotice(e.message),
  });

  const validBatches = (data?.batches || []).filter(
    (b) => !b.recalled && new Date(b.expiryDate).getTime() > Date.now() && b.availableQuantity > 0
  );

  const addToCart = () => {
    const batch = validBatches.find((b) => b.id === (selectedBatchId || validBatches[0]?.id));
    if (!batch) return;
    setCart((prev) => {
      const existing = prev.find((i) => i.batchId === batch.id);
      if (existing) {
        return prev.map((i) => (i.batchId === batch.id ? { ...i, quantity: i.quantity + qty } : i));
      }
      return [...prev, { batchId: batch.id, medicineName: `${batch.medicineName} (${batch.batchNumber})`, priceInr: batch.sellingPriceInr, quantity: qty }];
    });
  };

  const cartTotal = cart.reduce((acc, i) => acc + i.priceInr * i.quantity, 0);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-[#0B4D8C]" />
            <span>Counter POS Multi-Item Cart & Offline Receipt</span>
          </CardTitle>
          <CardDescription>Select verified un-recalled batches, compute counter total, and deduct inventory atomically with offline receipt.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <SelectInput
              value={selectedBatchId || validBatches[0]?.id || ''}
              onChange={(e) => setSelectedBatchId(e.target.value)}
              className="sm:col-span-2"
            >
              {validBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.medicineName} · {b.batchNumber} ({b.availableQuantity} left · {formatCurrencyInr(b.sellingPriceInr)})
                </option>
              ))}
            </SelectInput>
            <Input type="number" min={1} max={100} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
            <Button type="button" onClick={addToCart} disabled={validBatches.length === 0}>
              Add to POS Cart
            </Button>
          </div>

          {cart.length > 0 && (
            <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800 space-y-3">
              {cart.map((item) => (
                <div key={item.batchId} className="flex items-center justify-between text-xs">
                  <span className="font-semibold">{item.medicineName} × {item.quantity}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold">{formatCurrencyInr(item.priceInr * item.quantity)}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setCart((prev) => prev.filter((c) => c.batchId !== item.batchId))}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <Input value={patientName} onChange={(e) => setPatientName(e.target.value)} className="w-48" />
                  <SelectInput value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as typeof paymentMode)} className="w-44">
                    <option value="pay_at_pharmacy">Pay at Pharmacy</option>
                    <option value="cash_counter">Cash Counter</option>
                  </SelectInput>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold font-mono">Total: {formatCurrencyInr(cartTotal)}</span>
                  <Button onClick={() => checkoutMutation.mutate()} disabled={checkoutMutation.isPending}>
                    Issue Offline Receipt
                  </Button>
                </div>
              </div>
            </div>
          )}
          {posNotice && <p className="text-xs font-semibold text-[#0F766E]">{posNotice}</p>}
        </CardContent>
      </Card>

      <PharmacyDiagnosticsPanel mode="pharmacy" />
    </div>
  );
}

export function DiagnosticLabAdminDashboard() {
  const qc = useQueryClient();
  const [analyzerName, setAnalyzerName] = useState('Beckman Coulter AU480 Chemistry');
  const [controlLevel, setControlLevel] = useState<'Level 1 Normal' | 'Level 2 Abnormal'>('Level 1 Normal');
  const [passed, setPassed] = useState(true);

  const { data } = useQuery<{
    tests: DiagnosticTest[];
    bookings: LabBooking[];
    qcLogs: LabQualityControl[];
  }>({
    queryKey: ['supply-lab-admin'],
    queryFn: () => apiRequest('/supply/lab-admin'),
  });

  const qcMutation = useMutation({
    mutationFn: () =>
      apiRequest('/supply/lab/qc', {
        method: 'POST',
        body: JSON.stringify({
          analyzerName,
          controlLevel,
          passed,
          calibrationDue: '2027-02-01',
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['supply-lab-admin'] }),
  });

  const revisionMutation = useMutation({
    mutationFn: ({ id, resultSummary }: { id: string; resultSummary: string }) =>
      apiRequest(`/supply/lab/bookings/${id}/revision`, {
        method: 'PATCH',
        body: JSON.stringify({ resultSummary }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['supply-lab-admin'] }),
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Diagnostic Packages & Tests" value={data?.tests.length || 0} tone="info" icon={<FlaskConical className="h-4 w-4" />} />
        <KpiCard label="Active Lab Orders" value={data?.bookings.length || 0} />
        <KpiCard label="Analyzer QC Checks" value={data?.qcLogs.length || 0} tone="teal" icon={<ClipboardList className="h-4 w-4" />} />
        <KpiCard label="QC Passed Rate" value={`${Math.round(((data?.qcLogs || []).filter((q) => q.passed).length / Math.max(1, data?.qcLogs.length || 1)) * 100)}%`} tone="teal" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Analyzer Quality Control (QC) & Calibration Log</CardTitle>
          <CardDescription>Verify daily analyzer control runs prior to releasing clinical pathology results.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Input value={analyzerName} onChange={(e) => setAnalyzerName(e.target.value)} />
            <SelectInput value={controlLevel} onChange={(e) => setControlLevel(e.target.value as typeof controlLevel)}>
              <option value="Level 1 Normal">Level 1 Normal</option>
              <option value="Level 2 Abnormal">Level 2 Abnormal</option>
            </SelectInput>
            <SelectInput value={String(passed)} onChange={(e) => setPassed(e.target.value === 'true')}>
              <option value="true">QC Passed</option>
              <option value="false">QC Deviation / Hold</option>
            </SelectInput>
            <Button onClick={() => qcMutation.mutate()}>Log QC Run</Button>
          </div>

          <div className="space-y-2">
            {(data?.qcLogs || []).map((q) => (
              <div key={q.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
                <div>
                  <p className="font-semibold">{q.analyzerName} · {q.controlLevel}</p>
                  <p className="text-slate-500">Checked by {q.checkedBy} · Calibration due {q.calibrationDue}</p>
                </div>
                <Badge variant={q.passed ? 'success' : 'danger'}>
                  {q.passed ? <><CheckCircle2 className="mr-1 h-3 w-3" />Passed</> : <><AlertTriangle className="mr-1 h-3 w-3" />Hold</>}
                </Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Versioned Report Control & Corrections</CardTitle></CardHeader>
        <CardContent className="space-y-2.5">
          {(data?.bookings || []).map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <div>
                <p className="font-bold">{b.testName} · <span className="font-mono">v{b.reportVersion}</span></p>
                <p className="text-slate-500">{b.patientName} · Barcode <span className="font-mono">{b.sampleBarcode}</span> · Status: {b.status}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  revisionMutation.mutate({
                    id: b.id,
                    resultSummary: `${b.resultSummary || 'Verified lab panel'} (Addendum verified v${b.reportVersion + 1})`,
                  })
                }
              >
                Issue Addendum v{b.reportVersion + 1}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
