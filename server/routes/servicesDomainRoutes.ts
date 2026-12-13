import { Router } from 'express';
import { z } from 'zod';
import { appendAuditLog, store, withResourceLock } from '../data/seedStore';
import { domainExtensions } from '../data/domainExtensions';
import { requireAnyRole, requirePermission } from '../middleware/auth';
import { validateBloodAllocation } from '../../src/utils/domainRules';

export const servicesDomainRouter = Router();

// Blood Bank Dashboard (Components, Cold Chain, Donors, Allocation Requests)
servicesDomainRouter.get('/services/blood-bank', (_req, res) => {
  res.json({
    bloodBanks: store.bloodBanks,
    units: domainExtensions.bloodUnits,
    donors: domainExtensions.bloodDonors,
    requests: domainExtensions.bloodRequests,
  });
});

servicesDomainRouter.post(
  '/services/blood-bank/donors',
  requireAnyRole(['blood_bank_admin', 'super_admin', 'patient']),
  (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(120),
      bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']),
      city: z.string().min(2).max(80),
      nextAppointmentDate: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid donor details.' });
    const donor = {
      id: `dnr-${Date.now()}`,
      ...parsed.data,
      lastDonationDate: 'Never',
      eligibleToDonate: true,
    };
    domainExtensions.bloodDonors.unshift(donor);
    appendAuditLog(req.auth!.uid, req.auth!.role, 'BLOOD_DONOR_REGISTERED', donor.id, 'allowed');
    return res.status(201).json({ donor });
  }
);

servicesDomainRouter.post(
  '/services/blood-bank/allocate',
  requireAnyRole(['blood_bank_admin', 'hospital_admin', 'doctor', 'super_admin']),
  async (req, res) => {
    const schema = z.object({
      requestId: z.string().min(1),
      unitId: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid blood allocation request.' });

    try {
      const outcome = await withResourceLock(`blood-${parsed.data.unitId}`, () => {
        const request = domainExtensions.bloodRequests.find((r) => r.id === parsed.data.requestId);
        const unit = domainExtensions.bloodUnits.find((u) => u.id === parsed.data.unitId);
        if (!request || !unit) return { status: 404, error: 'Allocation request or unit not found.' };

        const check = validateBloodAllocation({
          availableUnits: unit.unitsAvailable,
          requestedUnits: request.unitsRequested,
          screeningStatus: unit.screeningStatus,
          unitGroup: unit.bloodGroup,
          requestedGroup: request.bloodGroup,
        });
        if (!check.allowed) return { status: 409, error: check.reason };

        unit.unitsAvailable -= request.unitsRequested;
        request.crossMatchStatus = 'compatible_allocated';
        appendAuditLog(req.auth!.uid, req.auth!.role, 'BLOOD_CROSSMATCH_ALLOCATE', request.id, 'allowed');
        return { status: 200, request, unit };
      });
      if ('error' in outcome) return res.status(outcome.status).json({ error: outcome.error });
      return res.json(outcome);
    } catch (err) {
      return res.status(409).json({ error: (err as Error).message });
    }
  }
);

// Insurance Claims & Pre-Auth (strictly explicit unverified_external insurer state)
servicesDomainRouter.get('/services/insurance', (req, res) => {
  const isInsuranceStaff = ['insurance_admin', 'hospital_admin', 'super_admin'].includes(req.auth!.role);
  res.json({
    policies: isInsuranceStaff
      ? store.insurancePolicies
      : store.insurancePolicies.filter((p) => p.patientUid === req.auth!.uid),
    claims: isInsuranceStaff
      ? domainExtensions.insuranceClaims
      : domainExtensions.insuranceClaims.filter((c) => c.patientUid === req.auth!.uid),
    insurerApiStatus: 'unverified_external_credentials_required',
  });
});

servicesDomainRouter.post('/services/insurance/claims', (req, res) => {
  const schema = z.object({
    policyId: z.string().min(1),
    hospitalName: z.string().min(2).max(140),
    claimType: z.enum(['cashless_preauth', 'reimbursement']),
    claimedAmountInr: z.number().int().min(100).max(5000000),
    supportingDocRef: z.string().min(2).max(140),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid insurance claim details.' });

  const claim = {
    id: `clm-${Date.now()}`,
    ...parsed.data,
    patientUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    approvedAmountInr: 0,
    externalVerificationState: 'unverified_external' as const,
    status: 'submitted' as const,
    createdAt: new Date().toISOString(),
  };
  domainExtensions.insuranceClaims.unshift(claim);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'INSURANCE_CLAIM_SUBMITTED', claim.id, 'allowed');
  return res.status(201).json({ claim });
});

servicesDomainRouter.patch(
  '/services/insurance/claims/:id',
  requireAnyRole(['insurance_admin', 'hospital_admin', 'super_admin']),
  (req, res) => {
    const claim = domainExtensions.insuranceClaims.find((c) => c.id === req.params.id);
    if (!claim) return res.status(404).json({ error: 'Claim not found.' });
    const status = req.body?.status;
    if (!['under_review', 'approved_internal_record', 'settled_offline', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid internal claim status.' });
    }
    claim.status = status;
    if (typeof req.body?.approvedAmountInr === 'number' && req.body.approvedAmountInr >= 0) {
      claim.approvedAmountInr = Math.min(claim.claimedAmountInr, req.body.approvedAmountInr);
    }
    appendAuditLog(req.auth!.uid, req.auth!.role, `INSURANCE_CLAIM_${status.toUpperCase()}`, claim.id, 'allowed');
    return res.json({ claim });
  }
);

// Telemedicine Session & Live Clinical Chat (honest WebRTC signaling status)
servicesDomainRouter.get('/services/telemedicine', (req, res) => {
  const isClinician = ['doctor', 'nurse', 'hospital_admin'].includes(req.auth!.role);
  const sessions = store.appointments.filter(
    (a) =>
      a.consultationType === 'telemedicine' &&
      (isClinician || a.patientUid === req.auth!.uid)
  );
  res.json({
    sessions,
    messages: domainExtensions.telemedicineMessages,
    webrtcStatus: store.featureFlags.telemedicineWebRTC
      ? 'enabled'
      : 'awaiting_webrtc_signaling_turn_configuration',
  });
});

servicesDomainRouter.post('/services/telemedicine/messages', (req, res) => {
  const schema = z.object({
    appointmentId: z.string().min(1),
    message: z.string().min(1).max(1200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Message text is required.' });
  const msg = {
    id: `tmsg-${Date.now()}`,
    appointmentId: parsed.data.appointmentId,
    senderUid: req.auth!.uid,
    senderName: req.auth!.displayName,
    senderRole: req.auth!.role,
    message: parsed.data.message.trim(),
    createdAt: new Date().toISOString(),
  };
  domainExtensions.telemedicineMessages.push(msg);
  return res.status(201).json({ message: msg });
});

// Equipment Rental Inventory & Bookings + Return Inspection
servicesDomainRouter.get('/services/equipment-rental', (req, res) => {
  const isStaff = ['home_healthcare_provider', 'hospital_admin', 'super_admin'].includes(req.auth!.role);
  res.json({
    assets: domainExtensions.equipmentAssets,
    rentals: isStaff
      ? domainExtensions.equipmentRentals
      : domainExtensions.equipmentRentals.filter((r) => r.patientUid === req.auth!.uid),
  });
});

servicesDomainRouter.post('/services/equipment-rental/book', async (req, res) => {
  const schema = z.object({
    assetId: z.string().min(1),
    durationDays: z.number().int().min(1).max(180),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid equipment rental request.' });

  try {
    const result = await withResourceLock(`equip-${parsed.data.assetId}`, () => {
      const asset = domainExtensions.equipmentAssets.find((a) => a.id === parsed.data.assetId);
      if (!asset) return { status: 404, error: 'Equipment asset not found.' };
      if (asset.availableUnits <= 0) return { status: 409, error: 'No units currently available.' };
      asset.availableUnits -= 1;
      const totalFeeInr = asset.dailyRateInr * parsed.data.durationDays;
      const rental = {
        id: `rent-${Date.now()}`,
        assetId: asset.id,
        assetName: asset.name,
        patientUid: req.auth!.uid,
        patientName: req.auth!.displayName,
        durationDays: parsed.data.durationDays,
        totalFeeInr,
        status: 'reserved' as const,
        createdAt: new Date().toISOString(),
      };
      domainExtensions.equipmentRentals.unshift(rental);
      store.invoices.unshift({
        id: `inv-rent-${Date.now()}`,
        patientUid: req.auth!.uid,
        patientName: req.auth!.displayName,
        facilityName: 'Bharat Home Equipment Logistics (Demo)',
        category: 'equipment_rental',
        description: `${asset.name} (${parsed.data.durationDays} days)`,
        amountInr: totalFeeInr,
        discountInr: 0,
        paidInr: 0,
        status: 'unpaid',
        paymentMode: 'cash_on_delivery',
        createdAt: new Date().toISOString(),
      });
      appendAuditLog(req.auth!.uid, req.auth!.role, 'BOOK_EQUIPMENT_RENTAL', rental.id, 'allowed');
      return { status: 201, rental, asset };
    });
    if ('error' in result) return res.status(result.status).json({ error: result.error });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(409).json({ error: (err as Error).message });
  }
});

servicesDomainRouter.patch('/services/equipment-rental/:id', (req, res) => {
  const rental = domainExtensions.equipmentRentals.find((r) => r.id === req.params.id);
  if (!rental) return res.status(404).json({ error: 'Rental booking not found.' });
  const nextStatus = req.body?.status;
  if (!['out_for_delivery', 'active_rental', 'returned_inspected', 'cancelled'].includes(nextStatus)) {
    return res.status(400).json({ error: 'Invalid rental status transition.' });
  }
  if (
    (nextStatus === 'returned_inspected' || nextStatus === 'cancelled') &&
    rental.status !== 'returned_inspected' &&
    rental.status !== 'cancelled'
  ) {
    const asset = domainExtensions.equipmentAssets.find((a) => a.id === rental.assetId);
    if (asset && asset.availableUnits < asset.totalUnits) asset.availableUnits += 1;
  }
  rental.status = nextStatus;
  if (typeof req.body?.returnConditionNote === 'string') {
    rental.returnConditionNote = req.body.returnConditionNote.slice(0, 240);
  }
  return res.json({ rental });
});

// Vaccination Inventory & Cold Chain
servicesDomainRouter.get('/services/vaccination', (req, res) => {
  const isStaff = ['hospital_staff', 'hospital_admin', 'nurse', 'doctor', 'super_admin'].includes(req.auth!.role);
  res.json({
    lots: domainExtensions.vaccineLots,
    records: isStaff
      ? store.vaccinationRecords
      : store.vaccinationRecords.filter((v) => v.patientUid === req.auth!.uid),
  });
});

servicesDomainRouter.post('/services/vaccination/book', (req, res) => {
  const schema = z.object({
    lotId: z.string().min(1),
    doseNumber: z.string().min(1).max(60),
    scheduledDate: z.string().min(4).max(30),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid vaccination appointment payload.' });
  const lot = domainExtensions.vaccineLots.find((l) => l.id === parsed.data.lotId);
  if (!lot || lot.dosesAvailable <= 0) {
    return res.status(409).json({ error: 'Selected vaccine batch has no available doses.' });
  }
  lot.dosesAvailable -= 1;
  const record = {
    id: `vac-${Date.now()}`,
    patientUid: req.auth!.uid,
    vaccineName: lot.vaccineName,
    doseNumber: parsed.data.doseNumber,
    centerName: lot.centerName,
    administeredDate: parsed.data.scheduledDate,
    status: 'scheduled' as const,
  };
  store.vaccinationRecords.unshift(record);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'SCHEDULE_VACCINATION', record.id, 'allowed');
  return res.status(201).json({ record, lot });
});

// Offline Billing Refund Record (Strictly offline — no online payment gateway)
servicesDomainRouter.post(
  '/billing/invoices/:id/refund',
  requirePermission('record_offline_payment'),
  (req, res) => {
    const invoice = store.invoices.find((i) => i.id === req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
    if (invoice.status !== 'paid_offline' && invoice.status !== 'partially_paid') {
      return res.status(409).json({ error: 'Only paid offline invoices can record a counter refund.' });
    }
    invoice.status = 'refund_recorded';
    invoice.confirmedBy = `${req.auth!.displayName} (Refund Recorded)`;
    appendAuditLog(req.auth!.uid, req.auth!.role, 'OFFLINE_REFUND_RECORDED', invoice.id, 'allowed');
    return res.json({ invoice });
  }
);

// Support & Grievance Dashboard
servicesDomainRouter.get('/services/support', (req, res) => {
  const isSupportStaff = ['super_admin', 'platform_admin', 'hospital_admin'].includes(req.auth!.role);
  res.json({
    tickets: isSupportStaff
      ? domainExtensions.grievanceTickets
      : domainExtensions.grievanceTickets.filter((t) => t.reporterUid === req.auth!.uid),
    announcements: store.announcements,
  });
});

servicesDomainRouter.post('/services/support', (req, res) => {
  const schema = z.object({
    category: z.enum(['appointment', 'billing', 'emergency_feedback', 'technical', 'grievance']),
    priority: z.enum(['low', 'medium', 'high', 'critical']),
    subject: z.string().min(3).max(140),
    description: z.string().min(5).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid support ticket payload.' });
  const ticket = {
    id: `grv-${Date.now()}`,
    reporterUid: req.auth!.uid,
    reporterName: req.auth!.displayName,
    reporterRole: req.auth!.role,
    ...parsed.data,
    slaHours: parsed.data.priority === 'critical' ? 4 : parsed.data.priority === 'high' ? 12 : 24,
    assignedTo: 'Support Triage Desk',
    status: 'open' as const,
    createdAt: new Date().toISOString(),
  };
  domainExtensions.grievanceTickets.unshift(ticket);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'SUPPORT_TICKET_CREATED', ticket.id, 'allowed');
  return res.status(201).json({ ticket });
});

servicesDomainRouter.patch(
  '/services/support/:id',
  requireAnyRole(['super_admin', 'platform_admin', 'hospital_admin']),
  (req, res) => {
    const ticket = domainExtensions.grievanceTickets.find((t) => t.id === req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Support ticket not found.' });
    const status = req.body?.status;
    if (!['open', 'in_progress', 'escalated', 'resolved'].includes(status)) {
      return res.status(400).json({ error: 'Invalid ticket status.' });
    }
    ticket.status = status;
    if (typeof req.body?.resolutionNote === 'string') {
      ticket.resolutionNote = req.body.resolutionNote.slice(0, 400);
    }
    appendAuditLog(req.auth!.uid, req.auth!.role, `SUPPORT_TICKET_${status.toUpperCase()}`, ticket.id, 'allowed');
    return res.json({ ticket });
  }
);
