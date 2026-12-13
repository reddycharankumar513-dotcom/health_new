import { Router } from 'express';
import { z } from 'zod';
import { appendAuditLog, store, withResourceLock } from '../data/seedStore';
import { domainExtensions } from '../data/domainExtensions';
import { requireAnyRole, requirePermission } from '../middleware/auth';
import { canAllocateBed } from '../../src/utils/domainRules';

export const clinicalOpsRouter = Router();

// Reception & OPD Desk Overview + Walk-in + Queue Transfer
clinicalOpsRouter.get('/clinical-ops/reception', requirePermission('manage_queues'), (_req, res) => {
  res.json({
    appointments: store.appointments,
    queueTokens: store.queueTokens,
    hospitals: store.hospitals,
    doctors: store.doctors,
  });
});

clinicalOpsRouter.post('/clinical-ops/reception/walkin', requirePermission('manage_queues'), (req, res) => {
  const schema = z.object({
    patientName: z.string().min(2).max(120),
    doctorId: z.string().min(1),
    department: z.enum(['Registration', 'OPD Consultation', 'Diagnostics', 'Pharmacy', 'Billing', 'Emergency']),
    priority: z.enum(['standard', 'senior', 'urgent_clinical']).default('standard'),
    reason: z.string().min(2).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid walk-in registration payload.' });

  const doctor = store.doctors.find((d) => d.id === parsed.data.doctorId) || store.doctors[0];
  const tokenNumber = `W-${100 + store.queueTokens.length + 1}`;
  const aptId = `apt-walk-${Date.now()}`;

  const appointment = {
    id: aptId,
    patientUid: `walkin-${Date.now()}`,
    patientName: parsed.data.patientName,
    doctorId: doctor.id,
    doctorName: doctor.name,
    hospitalId: doctor.hospitalId,
    hospitalName: doctor.hospitalName,
    slot: 'Walk-In Desk',
    consultationType: 'opd' as const,
    status: 'checked_in' as const,
    reason: parsed.data.reason,
    tokenNumber,
    createdAt: new Date().toISOString(),
  };

  const token = {
    id: `tok-${Date.now()}`,
    ownerUid: appointment.patientUid,
    patientName: parsed.data.patientName,
    hospitalId: doctor.hospitalId,
    hospitalName: doctor.hospitalName,
    department: parsed.data.department,
    tokenNumber,
    priority: parsed.data.priority,
    status: 'waiting' as const,
    counterName: `${doctor.specialty} Desk`,
    createdAt: new Date().toISOString(),
  };

  store.appointments.unshift(appointment);
  store.queueTokens.unshift(token);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'WALKIN_CHECKIN', aptId, 'allowed');
  return res.status(201).json({ appointment, token });
});

clinicalOpsRouter.patch('/clinical-ops/queues/:id/transfer', requirePermission('manage_queues'), (req, res) => {
  const token = store.queueTokens.find((t) => t.id === req.params.id);
  if (!token) return res.status(404).json({ error: 'Queue token not found.' });
  const schema = z.object({
    department: z.enum(['Registration', 'OPD Consultation', 'Diagnostics', 'Pharmacy', 'Billing', 'Emergency']),
    counterName: z.string().min(2).max(80),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid transfer target.' });

  token.department = parsed.data.department;
  token.counterName = parsed.data.counterName;
  token.status = 'waiting';
  appendAuditLog(req.auth!.uid, req.auth!.role, 'QUEUE_TRANSFER', token.id, 'allowed');
  return res.json({ token });
});

// Nursing Dashboard: Vitals, MAR, Nursing Tasks, Handover & Escalation
clinicalOpsRouter.get(
  '/clinical-ops/nursing',
  requireAnyRole(['nurse', 'doctor', 'hospital_admin', 'hospital_staff', 'super_admin']),
  (_req, res) => {
    res.json({
      vitals: domainExtensions.patientVitals,
      marRecords: domainExtensions.marRecords,
      nursingTasks: store.nursingTasks,
      handovers: domainExtensions.nursingHandovers,
      beds: store.beds,
    });
  }
);

clinicalOpsRouter.post(
  '/clinical-ops/nursing/vitals',
  requireAnyRole(['nurse', 'doctor', 'hospital_admin']),
  (req, res) => {
    const schema = z.object({
      patientUid: z.string().min(1).default('demo-patient-1'),
      patientName: z.string().min(2).max(120),
      bedCode: z.string().max(24).optional(),
      bpSystolic: z.number().int().min(50).max(260),
      bpDiastolic: z.number().int().min(30).max(160),
      pulseBpm: z.number().int().min(25).max(240),
      spo2Percent: z.number().int().min(50).max(100),
      tempCelsius: z.number().min(32).max(44),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid vital sign measurements.' });

    const escalationFlag =
      parsed.data.spo2Percent < 92 ||
      parsed.data.bpSystolic > 180 ||
      parsed.data.bpSystolic < 85 ||
      parsed.data.pulseBpm > 130;

    const vital = {
      id: `vit-${Date.now()}`,
      ...parsed.data,
      recordedBy: req.auth!.displayName,
      recordedAt: new Date().toISOString(),
      escalationFlag,
    };
    domainExtensions.patientVitals.unshift(vital);
    appendAuditLog(req.auth!.uid, req.auth!.role, escalationFlag ? 'VITAL_ESCALATION' : 'RECORD_VITALS', vital.id, escalationFlag ? 'warning' : 'allowed');
    return res.status(201).json({ vital });
  }
);

clinicalOpsRouter.patch(
  '/clinical-ops/nursing/mar/:id',
  requireAnyRole(['nurse', 'doctor']),
  (req, res) => {
    const entry = domainExtensions.marRecords.find((m) => m.id === req.params.id);
    if (!entry) return res.status(404).json({ error: 'Medication administration entry not found.' });
    const status = req.body?.status === 'held' ? 'held' : 'administered';
    entry.status = status;
    entry.administeredBy = req.auth!.displayName;
    entry.administeredAt = new Date().toISOString();
    appendAuditLog(req.auth!.uid, req.auth!.role, `MAR_${status.toUpperCase()}`, entry.id, 'allowed');
    return res.json({ entry });
  }
);

clinicalOpsRouter.post(
  '/clinical-ops/nursing/handover',
  requireAnyRole(['nurse', 'hospital_admin']),
  (req, res) => {
    const schema = z.object({
      wardName: z.string().min(2).max(80),
      fromShift: z.string().min(2).max(60),
      toShift: z.string().min(2).max(60),
      criticalNotes: z.string().min(3).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid shift handover payload.' });
    const handover = {
      id: `hnd-${Date.now()}`,
      ...parsed.data,
      nurseName: req.auth!.displayName,
      createdAt: new Date().toISOString(),
    };
    domainExtensions.nursingHandovers.unshift(handover);
    appendAuditLog(req.auth!.uid, req.auth!.role, 'NURSING_HANDOVER', handover.id, 'allowed');
    return res.status(201).json({ handover });
  }
);

// IPD / Bed / ICU Transfers
clinicalOpsRouter.post(
  '/clinical-ops/beds/transfer',
  requirePermission('manage_hospital_beds'),
  async (req, res) => {
    const schema = z.object({
      fromBedId: z.string().min(1),
      toBedId: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid bed transfer request.' });

    try {
      const result = await withResourceLock(`bed-transfer-${parsed.data.fromBedId}-${parsed.data.toBedId}`, () => {
        const source = store.beds.find((b) => b.id === parsed.data.fromBedId);
        const dest = store.beds.find((b) => b.id === parsed.data.toBedId);
        if (!source || !dest) return { status: 404, error: 'Source or destination bed not found.' };
        if (source.status !== 'occupied') {
          return { status: 409, error: 'Source bed must be occupied to transfer a patient.' };
        }
        const check = canAllocateBed(dest, 'occupied');
        if (!check.allowed) return { status: 409, error: check.reason };

        dest.status = 'occupied';
        dest.patientName = source.patientName;
        dest.patientUid = source.patientUid;
        dest.admittedAt = source.admittedAt || new Date().toISOString();
        dest.version += 1;

        source.status = 'cleaning';
        source.patientName = undefined;
        source.patientUid = undefined;
        source.admittedAt = undefined;
        source.version += 1;

        appendAuditLog(req.auth!.uid, req.auth!.role, 'BED_TRANSFER', `${source.bedCode}->${dest.bedCode}`, 'allowed');
        return { status: 200, source, dest };
      });
      if ('error' in result) return res.status(result.status).json({ error: result.error });
      return res.json({ source: result.source, dest: result.dest });
    } catch (err) {
      return res.status(409).json({ error: (err as Error).message });
    }
  }
);

// Operation Theatre & Sterilization
clinicalOpsRouter.get(
  '/clinical-ops/operation-theatre',
  requireAnyRole(['doctor', 'nurse', 'hospital_admin', 'hospital_staff', 'super_admin']),
  (_req, res) => {
    res.json({
      surgeries: store.surgeries,
      sterilizationLogs: domainExtensions.sterilizationLogs,
    });
  }
);

clinicalOpsRouter.post(
  '/clinical-ops/operation-theatre/surgeries',
  requireAnyRole(['doctor', 'hospital_admin', 'hospital_staff']),
  (req, res) => {
    const schema = z.object({
      theatreName: z.string().min(2).max(80),
      procedureName: z.string().min(2).max(160),
      patientName: z.string().min(2).max(120),
      surgeonName: z.string().min(2).max(120),
      anesthetistName: z.string().min(2).max(120),
      scheduledTime: z.string().min(2).max(60),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid surgery schedule payload.' });
    const surgery = {
      id: `surg-${Date.now()}`,
      hospitalId: req.auth!.organizationId || 'hosp-blore-med',
      ...parsed.data,
      checklistCompleted: false,
      status: 'scheduled' as const,
    };
    store.surgeries.unshift(surgery);
    appendAuditLog(req.auth!.uid, req.auth!.role, 'SCHEDULE_SURGERY', surgery.id, 'allowed');
    return res.status(201).json({ surgery });
  }
);

clinicalOpsRouter.post(
  '/clinical-ops/operation-theatre/sterilization',
  requireAnyRole(['nurse', 'hospital_admin', 'hospital_staff']),
  (req, res) => {
    const schema = z.object({
      theatreName: z.string().min(2).max(80),
      cycleNumber: z.string().min(2).max(60),
      method: z.enum(['Autoclave Steam', 'Ethylene Oxide', 'Plasma H2O2']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid sterilization log.' });
    const log = {
      id: `str-${Date.now()}`,
      ...parsed.data,
      completedBy: req.auth!.displayName,
      verified: true,
      completedAt: new Date().toISOString(),
    };
    domainExtensions.sterilizationLogs.unshift(log);
    appendAuditLog(req.auth!.uid, req.auth!.role, 'OT_STERILIZATION_LOG', log.id, 'allowed');
    return res.status(201).json({ log });
  }
);

// HR & Staff Management
clinicalOpsRouter.get(
  '/clinical-ops/hr',
  requireAnyRole(['hospital_admin', 'super_admin', 'platform_admin']),
  (_req, res) => {
    res.json({
      staffMembers: domainExtensions.staffMembers,
      leaveRequests: domainExtensions.leaveRequests,
    });
  }
);

clinicalOpsRouter.post(
  '/clinical-ops/hr/staff',
  requireAnyRole(['hospital_admin', 'super_admin']),
  (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(120),
      role: z.enum(['doctor', 'nurse', 'hospital_receptionist', 'hospital_staff', 'pharmacist', 'lab_tech']),
      department: z.string().min(2).max(80),
      shift: z.enum(['Morning (07:00-15:00)', 'Afternoon (14:00-22:00)', 'Night (22:00-07:00)']),
      credentialNumber: z.string().min(2).max(60),
      credentialExpiry: z.string().min(4).max(20),
      basePayInr: z.number().int().min(10000).max(2000000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid staff onboarding payload.' });
    const staff = {
      id: `stf-${Date.now()}`,
      organizationId: req.auth!.organizationId || 'hosp-blore-med',
      ...parsed.data,
      attendanceStatus: 'on_duty' as const,
      workloadPatients: 0,
    };
    domainExtensions.staffMembers.unshift(staff);
    appendAuditLog(req.auth!.uid, req.auth!.role, 'HR_ONBOARD_STAFF', staff.id, 'allowed');
    return res.status(201).json({ staff });
  }
);

clinicalOpsRouter.patch(
  '/clinical-ops/hr/staff/:id/attendance',
  requireAnyRole(['hospital_admin', 'super_admin']),
  (req, res) => {
    const member = domainExtensions.staffMembers.find((s) => s.id === req.params.id);
    if (!member) return res.status(404).json({ error: 'Staff member not found.' });
    const status = req.body?.attendanceStatus;
    if (!['on_duty', 'off_duty', 'on_leave'].includes(status)) {
      return res.status(400).json({ error: 'Invalid attendance status.' });
    }
    member.attendanceStatus = status;
    return res.json({ staff: member });
  }
);

clinicalOpsRouter.patch(
  '/clinical-ops/hr/leaves/:id',
  requireAnyRole(['hospital_admin', 'super_admin']),
  (req, res) => {
    const leave = domainExtensions.leaveRequests.find((l) => l.id === req.params.id);
    if (!leave) return res.status(404).json({ error: 'Leave request not found.' });
    const status = req.body?.status;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid leave resolution status.' });
    }
    leave.status = status;
    appendAuditLog(req.auth!.uid, req.auth!.role, `HR_LEAVE_${status.toUpperCase()}`, leave.id, 'allowed');
    return res.json({ leave });
  }
);

// Maintenance & Housekeeping
clinicalOpsRouter.get(
  '/clinical-ops/maintenance',
  requireAnyRole(['hospital_admin', 'hospital_staff', 'nurse', 'super_admin']),
  (_req, res) => {
    res.json({
      workOrders: domainExtensions.maintenanceOrders,
      housekeepingTasks: store.housekeepingTasks,
    });
  }
);

clinicalOpsRouter.post(
  '/clinical-ops/maintenance',
  requireAnyRole(['hospital_admin', 'hospital_staff', 'nurse', 'super_admin']),
  (req, res) => {
    const schema = z.object({
      assetOrArea: z.string().min(2).max(140),
      workType: z.enum(['biomedical_calibration', 'preventive_maintenance', 'ward_sanitization', 'bio_waste_disposal']),
      priority: z.enum(['routine', 'urgent']),
      assignedStaff: z.string().min(2).max(100),
      dueDate: z.string().min(4).max(30),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid maintenance order.' });
    const order = {
      id: `mnt-${Date.now()}`,
      organizationId: req.auth!.organizationId || 'hosp-blore-med',
      ...parsed.data,
      status: 'open' as const,
    };
    domainExtensions.maintenanceOrders.unshift(order);
    appendAuditLog(req.auth!.uid, req.auth!.role, 'CREATE_MAINTENANCE_ORDER', order.id, 'allowed');
    return res.status(201).json({ order });
  }
);

clinicalOpsRouter.patch(
  '/clinical-ops/maintenance/:id',
  requireAnyRole(['hospital_admin', 'hospital_staff', 'nurse', 'super_admin']),
  (req, res) => {
    const order = domainExtensions.maintenanceOrders.find((m) => m.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Work order not found.' });
    const status = req.body?.status;
    if (!['open', 'in_progress', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid work order status.' });
    }
    order.status = status;
    return res.json({ order });
  }
);
