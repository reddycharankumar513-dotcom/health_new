import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { apiRouter } from './routes/api';
import { store } from './data/seedStore';
import { domainExtensions } from './data/domainExtensions';

let server: http.Server;
let baseUrl = '';

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1', apiRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
      }
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function api(path: string, opts: { method?: string; role?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.role) headers['x-demo-role'] = opts.role;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data };
}

test('Consent & least-privilege blocks super_admin and hospital_admin from unrestricted /patients/me read', async () => {
  const adminRes = await api('/patients/me', { role: 'super_admin' });
  assert.equal(adminRes.status, 403);

  const hospAdminRes = await api('/patients/me', { role: 'hospital_admin' });
  assert.equal(hospAdminRes.status, 403);

  const patientRes = await api('/patients/me', { role: 'patient' });
  assert.equal(patientRes.status, 200);
  assert.ok(Array.isArray(patientRes.data.medicalRecords));
});

test('Public Emergency SOS supports unregistered callers without auth and distinguishes alert from confirmed dispatch', async () => {
  const res = await api('/emergency/sos', {
    method: 'POST',
    body: {
      requestedFor: 'other',
      patientName: 'Unregistered Citizen',
      emergencyCategory: 'cardiac',
      severity: 'critical',
      city: 'Bengaluru',
      locationNote: 'MG Road Metro Gate 2',
      lat: 12.9756,
      lng: 77.6066,
      locationSource: 'manual',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.data.emergencyRequest.status, 'providers_alerted');
  assert.equal(res.data.emergencyRequest.ambulanceId, undefined);
});

test('Reception walk-in, Nursing vitals escalation, OT surgery/sterilization, and HR onboarding execute end-to-end', async () => {
  const walkin = await api('/clinical-ops/reception/walkin', {
    method: 'POST',
    role: 'hospital_receptionist',
    body: {
      patientName: 'Test Walkin Patient',
      doctorId: store.doctors[0].id,
      department: 'OPD Consultation',
      priority: 'senior',
      reason: 'Fever follow-up',
    },
  });
  assert.equal(walkin.status, 201);
  assert.ok(walkin.data.token.tokenNumber.startsWith('W-'));

  const vitals = await api('/clinical-ops/nursing/vitals', {
    method: 'POST',
    role: 'nurse',
    body: {
      patientName: 'Critical Ward Patient',
      bedCode: 'ICU-02',
      bpSystolic: 192,
      bpDiastolic: 105,
      pulseBpm: 138,
      spo2Percent: 89,
      tempCelsius: 38.2,
    },
  });
  assert.equal(vitals.status, 201);
  assert.equal(vitals.data.vital.escalationFlag, true);

  const sterilization = await api('/clinical-ops/operation-theatre/sterilization', {
    method: 'POST',
    role: 'hospital_staff',
    body: {
      theatreName: 'OT-2 (Ortho)',
      cycleNumber: 'AUT-2026-999',
      method: 'Autoclave Steam',
    },
  });
  assert.equal(sterilization.status, 201);

  const staff = await api('/clinical-ops/hr/staff', {
    method: 'POST',
    role: 'hospital_admin',
    body: {
      name: 'Test Nurse Staff',
      role: 'nurse',
      department: 'Emergency ED',
      shift: 'Morning (07:00-15:00)',
      credentialNumber: 'INC-TEST-11',
      credentialExpiry: '2028-01-01',
      basePayInr: 55000,
    },
  });
  assert.equal(staff.status, 201);
});

test('Pharmacy POS atomic checkout, Blood Bank cross-match, Equipment Rental, and Vaccination update state cleanly', async () => {
  const batch = store.medicineBatches.find((b) => !b.recalled && b.availableQuantity - b.reservedQuantity >= 2)!;
  const qtyBefore = batch.availableQuantity;

  const pos = await api('/supply/pharmacy-pos/checkout', {
    method: 'POST',
    role: 'pharmacist',
    body: {
      patientName: 'Walkin Pharmacy Buyer',
      paymentMode: 'pay_at_pharmacy',
      items: [{ batchId: batch.id, quantity: 1 }],
    },
  });
  assert.equal(pos.status, 201);
  assert.equal(pos.data.invoice.status, 'paid_offline');
  assert.equal(batch.availableQuantity, qtyBefore - 1);

  const bloodUnit = domainExtensions.bloodUnits.find((u) => u.bloodGroup === 'O+' && u.unitsAvailable >= 2)!;
  const bloodReq = domainExtensions.bloodRequests.find((r) => r.bloodGroup === 'O+')!;
  const alloc = await api('/services/blood-bank/allocate', {
    method: 'POST',
    role: 'blood_bank_admin',
    body: { requestId: bloodReq.id, unitId: bloodUnit.id },
  });
  assert.equal(alloc.status, 200);
  assert.equal(alloc.data.request.crossMatchStatus, 'compatible_allocated');

  const asset = domainExtensions.equipmentAssets[0];
  const rent = await api('/services/equipment-rental/book', {
    method: 'POST',
    role: 'patient',
    body: { assetId: asset.id, durationDays: 3 },
  });
  assert.equal(rent.status, 201);

  const ret = await api(`/services/equipment-rental/${rent.data.rental.id}`, {
    method: 'PATCH',
    role: 'home_healthcare_provider',
    body: { status: 'returned_inspected', returnConditionNote: 'Cleaned & pressure-tested' },
  });
  assert.equal(ret.status, 200);
  assert.equal(ret.data.rental.status, 'returned_inspected');

  const lot = domainExtensions.vaccineLots[0];
  const vac = await api('/services/vaccination/book', {
    method: 'POST',
    role: 'patient',
    body: { lotId: lot.id, doseNumber: 'Booster', scheduledDate: '2026-12-20' },
  });
  assert.equal(vac.status, 201);
});

test('Medical Vision never fabricates diagnoses, Predictive Analytics returns all 11 metrics, and AI Governance exposes 26 agents', async () => {
  const vision = await api('/vision/analyze', {
    method: 'POST',
    role: 'patient',
    body: {
      modality: 'Chest X-Ray',
      fileName: 'chest_xray_sample.png',
      fileSizeKb: 320,
      widthPx: 1024,
      heightPx: 1024,
    },
  });
  assert.equal(vision.status, 201);
  assert.equal(vision.data.submission.validationStatus, 'awaiting_clinical_validation');
  assert.equal(vision.data.submission.clinicianReviewStatus, 'pending_review');

  const predFull = await api('/analytics/predictive', { role: 'hospital_admin' });
  assert.equal(predFull.status, 200);
  assert.equal(predFull.data.metrics.length, 11);
  assert.ok(predFull.data.metrics.every((m: any) => m.sufficientData === true));

  const predSparse = await api('/analytics/predictive?sparse=true', { role: 'hospital_admin' });
  assert.equal(predSparse.status, 200);
  const ambMetric = predSparse.data.metrics.find((m: any) => m.metricKey === 'ambulance_demand');
  assert.equal(ambMetric.sufficientData, false);

  const gov = await api('/ai/governance', { role: 'super_admin' });
  assert.equal(gov.status, 200);
  assert.equal(gov.data.agents.length, 26);
  assert.ok(Array.isArray(gov.data.executionLogs));
  assert.ok(Array.isArray(gov.data.evaluations));
});
