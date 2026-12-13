import { Router } from 'express';
import { z } from 'zod';
import { appendAuditLog, store, withResourceLock } from '../data/seedStore';
import { domainExtensions } from '../data/domainExtensions';
import { requireAnyRole, requirePermission } from '../middleware/auth';
import { validateBatchForSale } from '../../src/utils/domainRules';

export const supplyDiagnosticsRouter = Router();

// Pharmacy Admin Overview + Goods Receipt (GRN) + Stock Adjustments
supplyDiagnosticsRouter.get(
  '/supply/pharmacy-admin',
  requirePermission('manage_pharmacy_inventory'),
  (_req, res) => {
    res.json({
      pharmacies: store.pharmacies,
      medicines: store.medicines,
      batches: store.medicineBatches,
      purchaseRequests: store.purchaseRequests,
      goodsReceipts: domainExtensions.goodsReceipts,
    });
  }
);

supplyDiagnosticsRouter.post(
  '/supply/pharmacy-admin/grn',
  requirePermission('manage_pharmacy_inventory'),
  (req, res) => {
    const schema = z.object({
      poId: z.string().min(1),
      pharmacyId: z.string().min(1),
      supplierName: z.string().min(2).max(120),
      itemName: z.string().min(2).max(120),
      batchNumber: z.string().min(2).max(60),
      receivedQty: z.number().int().min(1).max(100000),
      damagedQty: z.number().int().min(0).max(10000).default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid Goods Receipt Note payload.' });

    const grn = {
      id: `grn-${Date.now()}`,
      ...parsed.data,
      receivedBy: req.auth!.displayName,
      receivedAt: new Date().toISOString(),
    };
    domainExtensions.goodsReceipts.unshift(grn);
    const po = store.purchaseRequests.find((p) => p.id === parsed.data.poId);
    if (po) po.status = 'received_confirmed';

    const batch = store.medicineBatches.find((b) => b.batchNumber === parsed.data.batchNumber);
    if (batch) {
      batch.availableQuantity += Math.max(0, parsed.data.receivedQty - parsed.data.damagedQty);
    }
    appendAuditLog(req.auth!.uid, req.auth!.role, 'PHARMACY_GRN_RECORDED', grn.id, 'allowed');
    return res.status(201).json({ grn });
  }
);

// Pharmacist Multi-Item Cart POS (atomic batch deduction + offline receipt)
supplyDiagnosticsRouter.post(
  '/supply/pharmacy-pos/checkout',
  requirePermission('manage_pharmacy_inventory'),
  async (req, res) => {
    const schema = z.object({
      patientName: z.string().min(2).max(120),
      patientUid: z.string().default('walkin-counter'),
      paymentMode: z.enum(['pay_at_pharmacy', 'cash_on_delivery', 'cash_counter']).default('pay_at_pharmacy'),
      items: z
        .array(
          z.object({
            batchId: z.string().min(1),
            quantity: z.number().int().min(1).max(500),
          })
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid POS cart checkout payload.' });

    try {
      const outcome = await withResourceLock('pharmacy-pos-checkout', () => {
        const lineDetails: { batchName: string; medicineName: string; qty: number; subtotal: number }[] = [];
        for (const item of parsed.data.items) {
          const batch = store.medicineBatches.find((b) => b.id === item.batchId);
          if (!batch) return { status: 404, error: `Batch ${item.batchId} not found.` };
          const check = validateBatchForSale(batch, item.quantity);
          if (!check.valid) return { status: 409, error: check.reason };
          lineDetails.push({
            batchName: batch.batchNumber,
            medicineName: batch.medicineName,
            qty: item.quantity,
            subtotal: batch.sellingPriceInr * item.quantity,
          });
        }

        let totalInr = 0;
        for (const item of parsed.data.items) {
          const batch = store.medicineBatches.find((b) => b.id === item.batchId)!;
          batch.availableQuantity -= item.quantity;
          totalInr += batch.sellingPriceInr * item.quantity;
        }

        const receiptNumber = `POS-${Date.now().toString().slice(-6)}`;
        const invoice = {
          id: `inv-pos-${Date.now()}`,
          patientUid: parsed.data.patientUid,
          patientName: parsed.data.patientName,
          facilityName: store.pharmacies[0]?.name || 'Participating Pharmacy',
          category: 'pharmacy' as const,
          description: `Counter POS (${lineDetails.map((l) => `${l.medicineName} x${l.qty}`).join(', ')})`,
          amountInr: totalInr,
          discountInr: 0,
          paidInr: totalInr,
          status: 'paid_offline' as const,
          paymentMode: parsed.data.paymentMode,
          receiptNumber,
          confirmedBy: req.auth!.displayName,
          createdAt: new Date().toISOString(),
        };
        store.invoices.unshift(invoice);
        appendAuditLog(req.auth!.uid, req.auth!.role, 'PHARMACY_POS_SALE', invoice.id, 'allowed');
        return { status: 201, invoice, lineDetails };
      });

      if ('error' in outcome) return res.status(outcome.status).json({ error: outcome.error });
      return res.status(201).json(outcome);
    } catch (err) {
      return res.status(409).json({ error: (err as Error).message });
    }
  }
);

// Lab Admin & Lab Tech: QC Logs + Sample Reject
supplyDiagnosticsRouter.get(
  '/supply/lab-admin',
  requireAnyRole(['lab_admin', 'lab_tech', 'doctor', 'hospital_admin', 'super_admin']),
  (_req, res) => {
    res.json({
      tests: store.diagnosticTests,
      bookings: store.labBookings,
      qcLogs: domainExtensions.labQcLogs,
    });
  }
);

supplyDiagnosticsRouter.post(
  '/supply/lab/qc',
  requireAnyRole(['lab_tech', 'lab_admin']),
  (req, res) => {
    const schema = z.object({
      analyzerName: z.string().min(2).max(120),
      controlLevel: z.enum(['Level 1 Normal', 'Level 2 Abnormal']),
      passed: z.boolean(),
      calibrationDue: z.string().min(4).max(30),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid QC checklist payload.' });
    const qc = {
      id: `qc-${Date.now()}`,
      labId: req.auth!.organizationId || 'lab-blr-1',
      ...parsed.data,
      checkedBy: req.auth!.displayName,
      checkedAt: new Date().toISOString(),
    };
    domainExtensions.labQcLogs.unshift(qc);
    appendAuditLog(req.auth!.uid, req.auth!.role, 'LAB_QC_LOGGED', qc.id, qc.passed ? 'allowed' : 'warning');
    return res.status(201).json({ qc });
  }
);

supplyDiagnosticsRouter.patch(
  '/supply/lab/bookings/:id/revision',
  requireAnyRole(['lab_admin', 'lab_tech', 'doctor']),
  (req, res) => {
    const booking = store.labBookings.find((b) => b.id === req.params.id);
    if (!booking) return res.status(404).json({ error: 'Lab booking not found.' });
    const schema = z.object({
      resultSummary: z.string().min(3).max(600),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Revision summary required.' });
    booking.resultSummary = parsed.data.resultSummary;
    booking.reportVersion += 1;
    booking.publishedAt = new Date().toISOString();
    appendAuditLog(req.auth!.uid, req.auth!.role, 'LAB_REPORT_VERSION_UPDATE', `${booking.id}:v${booking.reportVersion}`, 'allowed');
    return res.json({ booking });
  }
);
