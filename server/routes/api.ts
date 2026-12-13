import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware, optionalAuthMiddleware, requirePermission } from '../middleware/auth';
import { appendAuditLog, store, withResourceLock } from '../data/seedStore';
import {
  canAccessPatientRecord,
  canAllocateBed,
  canTransitionLabStatus,
  computeWaitTimeEstimate,
  forecastMovingAverage,
  isRoleAllowed,
  isTerminalEmergencyStatus,
  matchEligibleAmbulances,
  selectSuitableHospitalUnit,
  validateBatchForSale,
} from '../../src/utils/domainRules';
import { AI_AGENT_REGISTRY } from '../ai/agents/registry';
import { analyzeMedicalReportText, runMultiAgentOrchestration } from '../ai/orchestrator/orchestrator';
import { serverEnv } from '../config/env';
import { domainExtensions } from '../data/domainExtensions';
import { clinicalOpsRouter } from './clinicalOpsRoutes';
import { supplyDiagnosticsRouter } from './supplyDiagnosticsRoutes';
import { servicesDomainRouter } from './servicesDomainRoutes';
import { aiVisionAnalyticsRouter } from './aiVisionAnalyticsRoutes';
import {
  acceptDispatchAttempt,
  advanceEmergencyTripStage,
  appendEmergencyAudit,
  broadcastEmergencyUpdate,
  cancelEmergencyRequest,
  computeRouteEstimate,
  createEmergencySosRequest,
  declineAndEscalateAttempt,
  dispatchContactAlerts,
  registerEmergencySseClient,
} from '../services/emergencyDispatch';
import { ALL_USER_ROLES, type LabWorkflowStatus, type UserRole } from '../../src/types/healthcare';

export const apiRouter = Router();

// Public health & ecosystem overview (non-PII aggregate metrics from actual store)
apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'bharat-healthconnect-api', version: 'v1' });
});

apiRouter.get('/ecosystem/overview', (_req, res) => {
  res.json({
    demoMode: serverEnv.demoMode,
    counts: {
      hospitals: store.hospitals.length,
      doctors: store.doctors.length,
      pharmacies: store.pharmacies.length,
      diagnosticTests: store.diagnosticTests.length,
      bloodBanks: store.bloodBanks.length,
      availableBeds: store.beds.filter((b) => b.status === 'available').length,
      totalBeds: store.beds.length,
      activeAgents: AI_AGENT_REGISTRY.filter((a) => a.enabled).length,
    },
    hospitals: store.hospitals,
    doctors: store.doctors,
    pharmacies: store.pharmacies,
    diagnosticTests: store.diagnosticTests,
    bloodBanks: store.bloodBanks,
    announcements: store.announcements,
  });
});

// Public support ticket submission from landing page
apiRouter.post('/support/tickets', (req, res) => {
  const schema = z.object({
    submitterName: z.string().min(2).max(120),
    email: z.string().email().max(200),
    subject: z.string().min(4).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a valid name, email, and message.' });
  }
  const ticket = {
    id: `tkt-${Date.now()}`,
    ...parsed.data,
    status: 'open' as const,
    createdAt: new Date().toISOString(),
  };
  store.supportTickets.unshift(ticket);
  return res.status(201).json({ ticket });
});

// ============================================================================
// PUBLIC / UNREGISTERED-SAFE EMERGENCY SOS & LIVE TRACKING ENDPOINTS
// (Must precede authMiddleware so login/payment is NEVER required for SOS)
// ============================================================================
apiRouter.get('/emergency/stream', (_req, res) => {
  registerEmergencySseClient(res);
});

apiRouter.get('/emergency/overview', optionalAuthMiddleware, (req, res) => {
  const uid = req.auth!.uid;
  const role = req.auth!.role;
  const isStaff = ['super_admin', 'platform_admin', 'hospital_admin', 'ambulance_operator', 'doctor', 'nurse', 'hospital_staff'].includes(role);

  const sanitizedRequests = store.emergencyRequests.map((r) => {
    const canSeeSecret = r.requesterUid === uid || isStaff;
    const hideLocation = !r.locationSharingActive;
    return {
      ...r,
      trackingSecret: canSeeSecret ? r.trackingSecret : undefined,
      lat: hideLocation && !isStaff ? null : r.lat,
      lng: hideLocation && !isStaff ? null : r.lng,
    };
  });

  const visibleLocations = store.ambulanceLocations.filter(
    (loc) => loc.sharingActive || isStaff
  );

  return res.json({
    emergencyHospitals: store.hospitals.filter((h) => h.emergencyAvailable),
    hospitalEmergencyUnits: store.hospitalEmergencyUnits,
    ambulanceProviders: store.ambulanceProviders,
    ambulances: store.ambulances,
    ambulanceDrivers: store.ambulanceDrivers,
    ambulanceLocations: visibleLocations,
    requests: sanitizedRequests,
    dispatchAttempts: store.dispatchAttempts,
    assignments: store.ambulanceAssignments,
    trips: store.ambulanceTrips,
    emergencyContacts: store.emergencyContacts.filter(
      (c) => c.ownerUid === uid || (uid === 'demo-patient-1' && c.ownerUid === 'demo-patient-1') || isStaff
    ),
    notifications: store.emergencyNotifications.slice(0, 40),
    bloodBanks: store.bloodBanks,
    routesApiConfigured: Boolean(serverEnv.googleMapsApiKey),
    smsWebhookConfigured: Boolean(serverEnv.smsWebhookUrl),
  });
});

apiRouter.post('/emergency/routes/estimate', optionalAuthMiddleware, async (req, res) => {
  const schema = z.object({
    originLat: z.number().min(-90).max(90),
    originLng: z.number().min(-180).max(180),
    destinationLat: z.number().min(-90).max(90),
    destinationLng: z.number().min(-180).max(180),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
  }
  const estimate = await computeRouteEstimate(parsed.data);
  if (estimate.quotaExceeded) {
    return res.status(429).json(estimate);
  }
  return res.json(estimate);
});

apiRouter.post('/emergency/sos', optionalAuthMiddleware, async (req, res) => {
  const schema = z.object({
    idempotencyKey: z.string().max(120).optional(),
    requestedFor: z.enum(['self', 'other']).default('self'),
    patientName: z.string().min(2).max(120).default('Emergency Patient'),
    relationshipNote: z.string().max(80).optional(),
    contactPhone: z.string().max(32).optional(),
    emergencyCategory: z
      .enum(['cardiac', 'trauma', 'neuro_stroke', 'respiratory', 'obstetric', 'general_emergency'])
      .default('general_emergency'),
    severity: z.enum(['critical', 'urgent']).default('critical'),
    city: z.string().min(2).max(100).default('Bengaluru'),
    locationNote: z.string().max(300).default(''),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    accuracyMeters: z.number().min(0).max(50000).nullable().optional(),
    locationSource: z.enum(['gps', 'manual']).default('manual'),
    notifyContactsAuthorized: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please verify emergency request details.' });
  }

  const data = parsed.data;
  const result = await createEmergencySosRequest({
    idempotencyKey: data.idempotencyKey,
    requesterUid: req.auth!.uid,
    requesterRole: req.auth!.role,
    isUnregisteredUser: !req.auth!.isDemoSession && !req.auth!.email,
    requestedFor: data.requestedFor,
    patientName: data.patientName,
    relationshipNote: data.relationshipNote,
    contactPhone: data.contactPhone,
    emergencyCategory: data.emergencyCategory,
    severity: data.severity,
    city: data.city,
    locationNote: data.locationNote || (data.lat !== null && data.lat !== undefined ? `GPS ${data.lat.toFixed(4)}, ${data.lng?.toFixed(4)}` : ''),
    lat: data.lat ?? null,
    lng: data.lng ?? null,
    accuracyMeters: data.accuracyMeters ?? null,
    locationSource: data.locationSource,
    notifyContactsAuthorized: data.notifyContactsAuthorized,
  });

  const statusText =
    result.emergencyRequest.status === 'providers_alerted'
      ? `Alert sent to ${result.attempts.length} nearby verified ambulance operator(s). Awaiting operator acceptance (not yet confirmed).`
      : result.emergencyRequest.status === 'no_ambulance_available'
      ? 'No online ambulance matched right now. Escalated to Emergency Control Room; please dial 108 / 112.'
      : result.emergencyRequest.status === 'location_unavailable'
      ? 'Location unavailable. Please enter your landmark or street address immediately to trigger dispatch.'
      : 'Emergency request recorded.';

  return res.status(result.idempotentReplay ? 200 : 201).json({
    ...result,
    notice: `${statusText} Call 108 / 112 immediately for life-threatening emergencies.`,
  });
});

apiRouter.get('/emergency/sos/:id', optionalAuthMiddleware, (req, res) => {
  const er = store.emergencyRequests.find((r) => r.id === req.params.id);
  if (!er) return res.status(404).json({ error: 'Emergency request not found.' });

  const ambLoc = er.ambulanceId && er.locationSharingActive
    ? store.ambulanceLocations.find((l) => l.ambulanceId === er.ambulanceId && l.sharingActive)
    : undefined;
  const attempts = store.dispatchAttempts.filter((a) => a.requestId === er.id);
  const hospitalUnit = store.hospitalEmergencyUnits.find((h) => h.hospitalId === er.targetHospitalId);
  const trip = store.ambulanceTrips.find((t) => t.requestId === er.id);
  const notifications = store.emergencyNotifications.filter((n) => n.requestId === er.id);

  return res.json({
    emergencyRequest: er,
    ambulanceLocation: ambLoc || null,
    attempts,
    hospitalUnit: hospitalUnit || null,
    trip: trip || null,
    notifications,
  });
});

apiRouter.patch('/emergency/sos/:id/location', optionalAuthMiddleware, async (req, res) => {
  const schema = z.object({
    city: z.string().min(2).max(100).optional(),
    locationNote: z.string().min(3).max(300),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    accuracyMeters: z.number().min(0).max(50000).nullable().optional(),
    locationSource: z.enum(['gps', 'manual']).default('manual'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid location details are required.' });

  const er = store.emergencyRequests.find((r) => r.id === req.params.id);
  if (!er) return res.status(404).json({ error: 'Emergency request not found.' });
  if (isTerminalEmergencyStatus(er.status)) {
    return res.status(409).json({ error: 'Cannot update location on a finished or cancelled SOS request.' });
  }

  er.locationNote = parsed.data.locationNote;
  if (parsed.data.city) er.city = parsed.data.city;
  er.lat = parsed.data.lat ?? er.lat;
  er.lng = parsed.data.lng ?? er.lng;
  er.accuracyMeters = parsed.data.accuracyMeters ?? er.accuracyMeters;
  er.locationSource = parsed.data.locationSource;
  er.locationAvailable = true;
  er.updatedAt = new Date().toISOString();

  appendEmergencyAudit(er.id, req.auth!.uid, req.auth!.role, 'LOCATION_UPDATED', `Updated location (${er.locationSource}): ${er.locationNote}`);

  // If previously stalled in location_unavailable, immediately alert ambulances
  if (er.status === 'location_unavailable') {
    const ranked = matchEligibleAmbulances({
      emergencyLat: er.lat,
      emergencyLng: er.lng,
      emergencyCategory: er.emergencyCategory,
      severity: er.severity,
      city: er.city,
      providers: store.ambulanceProviders,
      ambulances: store.ambulances,
      locations: store.ambulanceLocations,
    });
    if (ranked.length === 0) {
      er.status = 'no_ambulance_available';
    } else {
      for (let i = 0; i < Math.min(2, ranked.length); i++) {
        const cand = ranked[i];
        store.dispatchAttempts.unshift({
          id: `att-${Date.now()}-${i}`,
          requestId: er.id,
          ambulanceId: cand.ambulance.id,
          providerId: cand.ambulance.providerId,
          callSign: cand.ambulance.callSign,
          vehicleType: cand.ambulance.vehicleType,
          driverName: cand.ambulance.driverName,
          priorityRank: i + 1,
          distanceKm: cand.distanceKm,
          estimatedMinutes: null,
          routesApiStatus: 'pending',
          status: 'alerted',
          alertedAt: new Date().toISOString(),
        });
      }
      er.status = 'providers_alerted';
    }
  }

  broadcastEmergencyUpdate('sos_location_updated', { requestId: er.id, status: er.status });
  return res.json({ emergencyRequest: er });
});

apiRouter.patch('/emergency/sos/:id/details', optionalAuthMiddleware, async (req, res) => {
  const schema = z.object({
    requestedFor: z.enum(['self', 'other']).optional(),
    patientName: z.string().min(2).max(120).optional(),
    relationshipNote: z.string().max(80).optional(),
    contactPhone: z.string().max(32).optional(),
    emergencyCategory: z
      .enum(['cardiac', 'trauma', 'neuro_stroke', 'respiratory', 'obstetric', 'general_emergency'])
      .optional(),
    severity: z.enum(['critical', 'urgent']).optional(),
    notifyContactsAuthorized: z.boolean().optional(),
    trackingSecret: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Invalid SOS details update.' });

  const er = store.emergencyRequests.find((r) => r.id === req.params.id);
  if (!er) return res.status(404).json({ error: 'Emergency request not found.' });
  if (isTerminalEmergencyStatus(er.status)) {
    return res.status(409).json({ error: 'Cannot update details on a finished or cancelled SOS request.' });
  }

  const authorized =
    er.requesterUid === req.auth!.uid ||
    (parsed.data.trackingSecret && parsed.data.trackingSecret === er.trackingSecret) ||
    isRoleAllowed(req.auth!.role, 'manage_super_admin');
  if (!authorized) {
    return res.status(403).json({ error: 'Not authorized to update this SOS request.' });
  }

  const prevNotify = er.notifyContactsAuthorized;
  if (parsed.data.requestedFor !== undefined) er.requestedFor = parsed.data.requestedFor;
  if (parsed.data.patientName !== undefined) er.patientName = parsed.data.patientName.trim();
  if (parsed.data.relationshipNote !== undefined) er.relationshipNote = parsed.data.relationshipNote;
  if (parsed.data.contactPhone !== undefined) er.contactPhone = parsed.data.contactPhone;
  if (parsed.data.emergencyCategory !== undefined) er.emergencyCategory = parsed.data.emergencyCategory;
  if (parsed.data.severity !== undefined) er.severity = parsed.data.severity;
  if (parsed.data.notifyContactsAuthorized !== undefined) {
    er.notifyContactsAuthorized = parsed.data.notifyContactsAuthorized;
  }

  if (parsed.data.emergencyCategory !== undefined || parsed.data.severity !== undefined) {
    const match = selectSuitableHospitalUnit({
      emergencyLat: er.lat,
      emergencyLng: er.lng,
      emergencyCategory: er.emergencyCategory,
      severity: er.severity,
      city: er.city,
      units: store.hospitalEmergencyUnits,
    });
    if (match.selectedUnit) {
      er.targetHospitalId = match.selectedUnit.hospitalId;
      er.targetHospitalName = match.selectedUnit.hospitalName;
      er.hospitalSelectionReason = match.reason;
    }
  }

  er.updatedAt = new Date().toISOString();
  appendEmergencyAudit(
    er.id,
    req.auth!.uid,
    req.auth!.role,
    'SOS_DETAILS_UPDATED',
    `Updated request details (${er.requestedFor}, ${er.emergencyCategory}, ${er.severity}).`
  );
  if (!prevNotify && er.notifyContactsAuthorized) {
    await dispatchContactAlerts(er);
  }
  broadcastEmergencyUpdate('sos_details_updated', { requestId: er.id });
  return res.json({ emergencyRequest: er });
});

apiRouter.post('/emergency/sos/:id/cancel', optionalAuthMiddleware, (req, res) => {
  const schema = z.object({
    reason: z.string().max(240).optional(),
    trackingSecret: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  try {
    const er = cancelEmergencyRequest({
      requestId: req.params.id,
      reason: parsed.success ? parsed.data.reason : undefined,
      actorUid: req.auth!.uid,
      actorRole: req.auth!.role,
      trackingSecret: parsed.success ? parsed.data.trackingSecret : undefined,
    });
    return res.json({ emergencyRequest: er });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to cancel SOS request.';
    return res.status(msg.includes('not found') ? 404 : 403).json({ error: msg });
  }
});

// Privacy-preserving, time-limited emergency contact live view (no clinical diagnosis leaked)
apiRouter.get('/emergency/contact-view/:token', (req, res) => {
  const er = store.emergencyRequests.find((r) => r.shareToken === req.params.token);
  if (!er) {
    return res.status(404).json({ error: 'Emergency tracking link is invalid.' });
  }
  if (new Date(er.shareExpiresAt).getTime() <= Date.now()) {
    return res.status(410).json({ error: 'This time-limited emergency tracking link has expired.' });
  }

  const ambLoc =
    er.ambulanceId && er.locationSharingActive
      ? store.ambulanceLocations.find((l) => l.ambulanceId === er.ambulanceId && l.sharingActive)
      : null;

  const hospitalUnit = store.hospitalEmergencyUnits.find((h) => h.hospitalId === er.targetHospitalId);

  return res.json({
    id: er.id,
    patientFirstName: er.patientName.split(' ')[0] || 'Patient',
    status: er.status,
    city: er.city,
    pickupLocationNote: er.locationNote,
    pickupLat: er.locationSharingActive ? er.lat : null,
    pickupLng: er.locationSharingActive ? er.lng : null,
    assignedCallSign: er.assignedCallSign || null,
    driverFirstName: er.driverName ? er.driverName.split(' ')[0] : null,
    targetHospitalName: er.targetHospitalName,
    hospitalLat: hospitalUnit?.lat ?? null,
    hospitalLng: hospitalUnit?.lng ?? null,
    hospitalAcknowledged: Boolean(er.hospitalAcknowledged),
    etaMinutes: er.locationSharingActive ? er.etaMinutes ?? null : null,
    locationSharingActive: er.locationSharingActive,
    ambulanceLocation: ambLoc
      ? {
          lat: ambLoc.lat,
          lng: ambLoc.lng,
          accuracyMeters: ambLoc.accuracyMeters,
          updatedAt: ambLoc.updatedAt,
        }
      : null,
    shareExpiresAt: er.shareExpiresAt,
    updatedAt: er.updatedAt,
    privacyNotice:
      'Clinical medical details are intentionally omitted. Live GPS sharing stops automatically when the emergency trip completes or is cancelled.',
  });
});

// All routes below require authenticated identity (Firebase ID token or dev-only demo context)
apiRouter.use(authMiddleware);

apiRouter.get('/auth/session', (req, res) => {
  res.json({
    user: req.auth,
    demoMode: serverEnv.demoMode,
    integrations: {
      geminiConfigured: Boolean(serverEnv.geminiApiKey && serverEnv.geminiApiKey !== 'MY_GEMINI_API_KEY'),
      googleMapsConfigured: Boolean(serverEnv.googleMapsApiKey),
      medicalVisionConfigured: Boolean(serverEnv.medicalVisionApiUrl && serverEnv.medicalVisionApiKey),
      telemedicineWebRTCConfigured: store.featureFlags.telemedicineWebRTC,
      abdmSandboxConfigured: store.featureFlags.abdmSandboxBridge,
    },
  });
});

apiRouter.post('/auth/provider-apply', (req, res) => {
  const schema = z.object({
    requestedRole: z.enum([
      'doctor', 'hospital_admin', 'pharmacy_admin', 'pharmacist',
      'lab_admin', 'lab_tech', 'medical_supplier', 'ambulance_operator',
      'blood_bank_admin', 'insurance_admin', 'home_healthcare_provider',
    ]),
    organizationName: z.string().min(2).max(160),
    registrationNumber: z.string().min(3).max(80),
    city: z.string().min(2).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Complete all provider credential fields.' });
  }
  const application = {
    id: `app-prov-${Date.now()}`,
    applicantUid: req.auth!.uid,
    applicantName: req.auth!.displayName,
    requestedRole: parsed.data.requestedRole,
    organizationName: parsed.data.organizationName,
    registrationNumber: parsed.data.registrationNumber,
    city: parsed.data.city,
    status: 'pending' as const,
    submittedAt: new Date().toISOString(),
  };
  store.providerApplications.unshift(application);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'SUBMIT_PROVIDER_APP', application.id, 'allowed');
  return res.status(201).json({ application });
});

// Directories
apiRouter.get('/hospitals', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const city = String(req.query.city || '').toLowerCase();
  const list = store.hospitals.filter(
    (h) =>
      (!q || h.name.toLowerCase().includes(q) || h.departments.some((d) => d.toLowerCase().includes(q))) &&
      (!city || h.city.toLowerCase().includes(city) || h.pinCode.includes(city))
  );
  res.json({ hospitals: list });
});

apiRouter.get('/doctors', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const specialty = String(req.query.specialty || '').toLowerCase();
  const city = String(req.query.city || '').toLowerCase();
  const list = store.doctors.filter(
    (d) =>
      (!q || d.name.toLowerCase().includes(q) || d.specialty.toLowerCase().includes(q)) &&
      (!specialty || d.specialty.toLowerCase() === specialty) &&
      (!city || d.city.toLowerCase().includes(city))
  );
  res.json({ doctors: list });
});

// Patient Portal (Strict consent & role separation: admins never dump unrestricted patient clinical notes)
apiRouter.get('/patients/me', (req, res) => {
  const uid = req.auth!.uid;
  const role = req.auth!.role;
  const orgId = req.auth!.organizationId;
  const isClinicalOrPatient = isRoleAllowed(role, 'view_patient_portal');
  if (!isClinicalOrPatient) {
    appendAuditLog(uid, role, 'DENIED_PATIENT_EHR_READ', '/patients/me', 'denied');
    return res.status(403).json({
      error: 'Administrative and operational roles do not receive unrestricted patient EHR access.',
    });
  }
  const activePatientUids = new Set(
    store.appointments
      .filter((a) => role === 'doctor' && (a.doctorId === uid || a.hospitalId === orgId))
      .map((a) => a.patientUid)
  );
  const authorizedRecords = store.medicalRecords.filter((r) => {
    const check = canAccessPatientRecord({
      actorUid: uid,
      actorRole: role,
      actorOrgId: orgId,
      patientUid: r.patientUid,
      consentSharedWith: r.consentSharedWith,
      hasActiveClinicalRelationship: activePatientUids.has(r.patientUid),
      emergencyBreakGlass: req.headers['x-break-glass'] === 'true',
    });
    return check.allowed;
  });

  res.json({
    appointments: store.appointments.filter((a) => a.patientUid === uid || (role === 'doctor' && (a.hospitalId === orgId || a.patientUid === 'demo-patient-1'))),
    medicalRecords: authorizedRecords,
    familyMembers: store.familyMembers.filter((f) => f.ownerUid === uid),
    vaccinations: store.vaccinationRecords.filter((v) => v.patientUid === uid),
    homeHealthcare: store.homeHealthcareBookings.filter((h) => h.patientUid === uid),
    insurancePolicies: store.insurancePolicies.filter((p) => p.patientUid === uid),
  });
});

apiRouter.post('/patients/family', (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    relation: z.string().min(2).max(40),
    age: z.number().int().min(0).max(120),
    bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid family member details.' });
  const member = {
    id: `fam-${Date.now()}`,
    ownerUid: req.auth!.uid,
    ...parsed.data,
    caregiverAccessGranted: false,
  };
  store.familyMembers.push(member);
  return res.status(201).json({ member });
});

apiRouter.patch('/patients/family/:id/consent', (req, res) => {
  const member = store.familyMembers.find((f) => f.id === req.params.id && f.ownerUid === req.auth!.uid);
  if (!member) return res.status(404).json({ error: 'Family member not found.' });
  member.caregiverAccessGranted = !member.caregiverAccessGranted;
  appendAuditLog(req.auth!.uid, req.auth!.role, 'TOGGLE_CAREGIVER_CONSENT', member.id, 'allowed');
  return res.json({ member });
});

// Appointments (with duplicate slot guard + auto queue token + offline invoice)
apiRouter.get('/appointments', (req, res) => {
  const canViewAll = isRoleAllowed(req.auth!.role, 'view_doctor_portal') || isRoleAllowed(req.auth!.role, 'manage_queues');
  const list = canViewAll
    ? store.appointments
    : store.appointments.filter((a) => a.patientUid === req.auth!.uid);
  res.json({ appointments: list });
});

apiRouter.post('/appointments', async (req, res) => {
  const schema = z.object({
    doctorId: z.string().min(1),
    slot: z.string().min(3).max(40),
    consultationType: z.enum(['opd', 'telemedicine', 'follow_up']),
    reason: z.string().min(3).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide doctor, slot, consultation type, and reason.' });

  const doctor = store.doctors.find((d) => d.id === parsed.data.doctorId);
  if (!doctor) return res.status(404).json({ error: 'Doctor not found.' });

  // Prevent duplicate active booking for same patient + doctor + slot
  const duplicate = store.appointments.find(
    (a) =>
      a.patientUid === req.auth!.uid &&
      a.doctorId === doctor.id &&
      a.slot === parsed.data.slot &&
      a.status !== 'cancelled'
  );
  if (duplicate) {
    return res.status(409).json({ error: `Duplicate booking prevented: you already have an appointment with ${doctor.name} at ${parsed.data.slot}.` });
  }

  const tokenNumber = `OPD-${String(store.queueTokens.length + 15).padStart(3, '0')}`;
  const appointment = {
    id: `apt-${Date.now()}`,
    patientUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    doctorId: doctor.id,
    doctorName: doctor.name,
    hospitalId: doctor.hospitalId,
    hospitalName: doctor.hospitalName,
    slot: parsed.data.slot,
    consultationType: parsed.data.consultationType,
    status: 'booked' as const,
    reason: parsed.data.reason,
    tokenNumber,
    createdAt: new Date().toISOString(),
  };
  store.appointments.unshift(appointment);

  const token = {
    id: `tok-${Date.now()}`,
    ownerUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    hospitalId: doctor.hospitalId,
    hospitalName: doctor.hospitalName,
    department: 'OPD Consultation' as const,
    tokenNumber,
    priority: 'standard' as const,
    status: 'waiting' as const,
    counterName: `OPD Cabin · ${doctor.specialty}`,
    createdAt: new Date().toISOString(),
  };
  store.queueTokens.push(token);

  const invoice = {
    id: `INV-${Date.now().toString().slice(-6)}`,
    patientUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    facilityName: doctor.hospitalName,
    category: 'consultation' as const,
    description: `${doctor.specialty} Consultation · ${doctor.name} (${parsed.data.slot})`,
    amountInr: doctor.consultationFeeInr,
    discountInr: 0,
    paidInr: 0,
    status: 'unpaid' as const,
    paymentMode: 'pay_at_hospital' as const,
    createdAt: new Date().toISOString(),
  };
  store.invoices.unshift(invoice);

  appendAuditLog(req.auth!.uid, req.auth!.role, 'CREATE_APPOINTMENT', appointment.id, 'allowed');
  return res.status(201).json({ appointment, token, invoice });
});

apiRouter.patch('/appointments/:id', (req, res) => {
  const schema = z.object({
    status: z.enum(['booked', 'checked_in', 'in_consultation', 'completed', 'cancelled']).optional(),
    slot: z.string().min(3).max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid appointment update.' });

  const apt = store.appointments.find((a) => a.id === req.params.id);
  if (!apt) return res.status(404).json({ error: 'Appointment not found.' });

  const isStaff = isRoleAllowed(req.auth!.role, 'view_doctor_portal') || isRoleAllowed(req.auth!.role, 'manage_queues');
  if (apt.patientUid !== req.auth!.uid && !isStaff) {
    return res.status(403).json({ error: 'Unauthorized appointment modification.' });
  }
  if (parsed.data.status) apt.status = parsed.data.status;
  if (parsed.data.slot) apt.slot = parsed.data.slot;
  return res.json({ appointment: apt });
});

// Doctor clinical note / prescription creation (authorized clinicians only)
apiRouter.post('/doctor/clinical-records', requirePermission('write_clinical_notes'), (req, res) => {
  const schema = z.object({
    patientUid: z.string().min(1).default('demo-patient-1'),
    recordType: z.enum(['consultation', 'prescription']),
    title: z.string().min(3).max(160),
    summary: z.string().min(5).max(2000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid clinical record payload.' });
  const record = {
    id: `rec-${Date.now()}`,
    patientUid: parsed.data.patientUid,
    recordType: parsed.data.recordType,
    title: parsed.data.title,
    summary: parsed.data.summary,
    clinicianName: req.auth!.displayName,
    verifiedByClinician: true,
    date: new Date().toISOString().slice(0, 10),
    consentSharedWith: ['hosp-bengaluru-1'],
  };
  store.medicalRecords.unshift(record);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'FINALIZE_CLINICAL_RECORD', record.id, 'allowed');
  return res.status(201).json({ record });
});

// Smart Queue Management
apiRouter.get('/queues', (req, res) => {
  const department = req.query.department ? String(req.query.department) : '';
  const tokens = store.queueTokens.filter((t) => !department || t.department === department);
  const waitingCount = tokens.filter((t) => t.status === 'waiting').length;
  const estimate = computeWaitTimeEstimate(waitingCount, 2, 10);
  res.json({ tokens, estimate });
});

apiRouter.post('/queues', (req, res) => {
  const schema = z.object({
    department: z.enum(['Registration', 'OPD Consultation', 'Diagnostics', 'Pharmacy', 'Billing', 'Emergency']),
    patientName: z.string().min(2).max(120).optional(),
    priority: z.enum(['standard', 'senior', 'urgent_clinical']).default('standard'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid queue token payload.' });

  if (parsed.data.priority === 'urgent_clinical' && !isRoleAllowed(req.auth!.role, 'manage_queues')) {
    return res.status(403).json({ error: 'Emergency priority tokens can only be issued by qualified clinical staff.' });
  }

  const prefix = parsed.data.department.slice(0, 3).toUpperCase();
  const tokenNumber = `${prefix}-${String(store.queueTokens.length + 20).padStart(3, '0')}`;
  const token = {
    id: `tok-${Date.now()}`,
    ownerUid: req.auth!.uid,
    patientName: parsed.data.patientName || req.auth!.displayName,
    hospitalId: 'hosp-bengaluru-1',
    hospitalName: 'Indiranagar Institute of Medical Sciences (Demo)',
    department: parsed.data.department,
    tokenNumber,
    priority: parsed.data.priority,
    status: 'waiting' as const,
    counterName: `${parsed.data.department} Desk`,
    createdAt: new Date().toISOString(),
  };
  store.queueTokens.push(token);
  return res.status(201).json({ token });
});

apiRouter.patch('/queues/:id', (req, res) => {
  const schema = z.object({
    status: z.enum(['waiting', 'called', 'in_service', 'completed', 'missed', 'cancelled']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid queue status.' });

  const token = store.queueTokens.find((t) => t.id === req.params.id);
  if (!token) return res.status(404).json({ error: 'Queue token not found.' });

  const isStaff = isRoleAllowed(req.auth!.role, 'manage_queues');
  if (!isStaff && !(token.ownerUid === req.auth!.uid && parsed.data.status === 'cancelled')) {
    return res.status(403).json({ error: 'Only queue staff may call or advance tokens.' });
  }
  token.status = parsed.data.status;
  return res.json({ token });
});

// Hospital OS: Beds (Transactional Lock), OT, Nursing, Housekeeping
apiRouter.get('/beds', (_req, res) => {
  res.json({ beds: store.beds });
});

apiRouter.post('/beds/:id/allocate', requirePermission('manage_hospital_beds'), async (req, res) => {
  const schema = z.object({
    patientName: z.string().min(2).max(120),
    targetStatus: z.enum(['occupied', 'reserved']).default('occupied'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Patient name is required for bed allocation.' });

  try {
    const updatedBed = await withResourceLock(`bed:${req.params.id}`, () => {
      const bed = store.beds.find((b) => b.id === req.params.id);
      if (!bed) throw new Error('Bed not found.');
      const check = canAllocateBed(bed, parsed.data.targetStatus);
      if (!check.allowed) throw new Error(check.reason);

      bed.status = parsed.data.targetStatus;
      bed.patientName = parsed.data.patientName;
      bed.admittedAt = new Date().toISOString();
      bed.version += 1;

      if (parsed.data.targetStatus === 'occupied') {
        store.invoices.unshift({
          id: `INV-${Date.now().toString().slice(-6)}`,
          patientUid: 'demo-patient-1',
          patientName: parsed.data.patientName,
          facilityName: 'Indiranagar Institute of Medical Sciences (Demo)',
          category: 'admission',
          description: `IPD Admission Deposit · ${bed.wardName} (${bed.bedCode})`,
          amountInr: bed.dailyRateInr,
          discountInr: 0,
          paidInr: 0,
          status: 'unpaid',
          paymentMode: 'pay_at_hospital',
          createdAt: new Date().toISOString(),
        });
      }
      return bed;
    });
    appendAuditLog(req.auth!.uid, req.auth!.role, 'ALLOCATE_BED', updatedBed.id, 'allowed');
    return res.json({ bed: updatedBed });
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Bed allocation conflict.' });
  }
});

apiRouter.post('/beds/:id/discharge', requirePermission('manage_hospital_beds'), async (req, res) => {
  try {
    const updatedBed = await withResourceLock(`bed:${req.params.id}`, () => {
      const bed = store.beds.find((b) => b.id === req.params.id);
      if (!bed) throw new Error('Bed not found.');
      bed.status = 'cleaning';
      bed.patientName = undefined;
      bed.admittedAt = undefined;
      bed.version += 1;
      store.housekeepingTasks.unshift({
        id: `hk-${Date.now()}`,
        areaName: `${bed.wardName} · ${bed.bedCode}`,
        taskType: 'bed_sanitization',
        assignedStaff: 'Sanitation Team A (Demo)',
        status: 'pending',
      });
      return bed;
    });
    return res.json({ bed: updatedBed });
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Discharge conflict.' });
  }
});

apiRouter.patch('/beds/:id/status', requirePermission('manage_hospital_beds'), (req, res) => {
  const schema = z.object({ status: z.enum(['available', 'cleaning', 'maintenance']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid bed status.' });
  const bed = store.beds.find((b) => b.id === req.params.id);
  if (!bed) return res.status(404).json({ error: 'Bed not found.' });

  const check = canAllocateBed(bed, parsed.data.status);
  if (!check.allowed) return res.status(409).json({ error: check.reason });

  bed.status = parsed.data.status;
  bed.version += 1;
  return res.json({ bed });
});

apiRouter.get('/hospital-ops', requirePermission('manage_queues'), (_req, res) => {
  res.json({
    surgeries: store.surgeries,
    nursingTasks: store.nursingTasks,
    housekeepingTasks: store.housekeepingTasks,
  });
});

apiRouter.patch('/hospital-ops/nursing/:id/toggle', requirePermission('manage_hospital_beds'), (req, res) => {
  const task = store.nursingTasks.find((t) => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Nursing task not found.' });
  task.completed = !task.completed;
  return res.json({ task });
});

apiRouter.patch('/hospital-ops/housekeeping/:id', requirePermission('manage_hospital_beds'), (req, res) => {
  const task = store.housekeepingTasks.find((t) => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Housekeeping task not found.' });
  task.status = task.status === 'pending' ? 'in_progress' : 'completed';
  if (task.status === 'completed') {
    const codeMatch = task.areaName.split('·')[1]?.trim();
    const bed = store.beds.find((b) => b.bedCode === codeMatch && b.status === 'cleaning');
    if (bed) bed.status = 'available';
  }
  return res.json({ task, beds: store.beds });
});

apiRouter.patch('/hospital-ops/surgeries/:id', requirePermission('manage_hospital_beds'), (req, res) => {
  const surgery = store.surgeries.find((s) => s.id === req.params.id);
  if (!surgery) return res.status(404).json({ error: 'Surgery schedule not found.' });
  surgery.checklistCompleted = true;
  surgery.status = surgery.status === 'scheduled' ? 'in_progress' : 'completed';
  return res.json({ surgery });
});

// Pharmacy Marketplace & Transactional QR Inventory
apiRouter.get('/pharmacy/directory', (_req, res) => {
  res.json({
    pharmacies: store.pharmacies,
    medicines: store.medicines,
    batches: store.medicineBatches,
    orders: store.pharmacyOrders,
    purchaseRequests: store.purchaseRequests,
  });
});

apiRouter.post('/pharmacy/scan-qr', requirePermission('manage_pharmacy_inventory'), async (req, res) => {
  const schema = z.object({
    qrCodeValue: z.string().min(3).max(120),
    quantity: z.number().int().min(1).max(50).default(1),
    confirmDispense: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid QR scan payload.' });

  try {
    const result = await withResourceLock(`qr:${parsed.data.qrCodeValue}`, () => {
      const batch = store.medicineBatches.find(
        (b) => b.qrCodeValue === parsed.data.qrCodeValue || b.batchNumber === parsed.data.qrCodeValue
      );
      if (!batch) {
        return {
          found: false,
          requiresManualBatchSelection: true,
          message: 'Scanned code did not match a specific batch. Pharmacist must select the correct batch manually.',
        };
      }
      const check = validateBatchForSale(batch, parsed.data.quantity);
      if (!check.valid) {
        return { found: true, valid: false, batch, error: check.reason };
      }
      if (parsed.data.confirmDispense) {
        batch.availableQuantity -= parsed.data.quantity;
        appendAuditLog(req.auth!.uid, req.auth!.role, 'QR_DISPENSE_STOCK', batch.batchNumber, 'allowed');
      }
      return { found: true, valid: true, dispensed: parsed.data.confirmDispense, batch };
    });

    if (result.valid === false) return res.status(422).json(result);
    return res.json(result);
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Inventory lock conflict.' });
  }
});

apiRouter.post('/pharmacy/orders', async (req, res) => {
  const schema = z.object({
    batchId: z.string().min(1),
    quantity: z.number().int().min(1).max(20),
    paymentMethod: z.enum(['pay_at_pharmacy', 'cash_on_delivery']).default('pay_at_pharmacy'),
    prescriptionRef: z.string().max(64).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid medicine order.' });

  try {
    const orderResult = await withResourceLock(`batch:${parsed.data.batchId}`, () => {
      const batch = store.medicineBatches.find((b) => b.id === parsed.data.batchId);
      if (!batch) throw new Error('Medicine batch not found.');
      const med = store.medicines.find((m) => m.id === batch.medicineId);
      const check = validateBatchForSale(batch, parsed.data.quantity);
      if (!check.valid) throw new Error(check.reason);

      const requiresRx = Boolean(med?.requiresPrescription);
      if (requiresRx && !parsed.data.prescriptionRef) {
        throw new Error('Prescription reference is required for Schedule H / Rx medicine.');
      }

      batch.reservedQuantity += parsed.data.quantity;
      const totalInr = batch.sellingPriceInr * parsed.data.quantity;
      const order = {
        id: `ord-${Date.now()}`,
        patientUid: req.auth!.uid,
        patientName: req.auth!.displayName,
        pharmacyId: batch.pharmacyId,
        pharmacyName: batch.pharmacyName,
        batchId: batch.id,
        medicineName: batch.medicineName,
        quantity: parsed.data.quantity,
        totalInr,
        requiresPrescription: requiresRx,
        pharmacistVerified: !requiresRx,
        prescriptionRef: parsed.data.prescriptionRef,
        status: requiresRx ? ('pending_verification' as const) : ('confirmed' as const),
        paymentMethod: parsed.data.paymentMethod,
        createdAt: new Date().toISOString(),
      };
      store.pharmacyOrders.unshift(order);

      const invoice = {
        id: `INV-${Date.now().toString().slice(-6)}`,
        patientUid: req.auth!.uid,
        patientName: req.auth!.displayName,
        facilityName: batch.pharmacyName,
        category: 'pharmacy' as const,
        description: `${batch.medicineName} x${parsed.data.quantity} (Batch ${batch.batchNumber})`,
        amountInr: totalInr,
        discountInr: 0,
        paidInr: 0,
        status: 'unpaid' as const,
        paymentMode: parsed.data.paymentMethod,
        createdAt: new Date().toISOString(),
      };
      store.invoices.unshift(invoice);
      return { order, invoice };
    });
    return res.status(201).json(orderResult);
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to place pharmacy order.' });
  }
});

apiRouter.patch('/pharmacy/orders/:id/verify', requirePermission('verify_prescriptions'), async (req, res) => {
  const schema = z.object({ action: z.enum(['confirm', 'deliver', 'reject']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid verification action.' });

  const order = store.pharmacyOrders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });

  await withResourceLock(`batch:${order.batchId}`, () => {
    const batch = store.medicineBatches.find((b) => b.id === order.batchId);
    if (parsed.data.action === 'confirm') {
      order.pharmacistVerified = true;
      order.status = 'confirmed';
    } else if (parsed.data.action === 'deliver') {
      if (batch) {
        batch.availableQuantity = Math.max(0, batch.availableQuantity - order.quantity);
        batch.reservedQuantity = Math.max(0, batch.reservedQuantity - order.quantity);
      }
      order.status = 'delivered';
    } else {
      if (batch) batch.reservedQuantity = Math.max(0, batch.reservedQuantity - order.quantity);
      order.status = 'rejected';
    }
  });
  appendAuditLog(req.auth!.uid, req.auth!.role, `PHARMACY_ORDER_${parsed.data.action.toUpperCase()}`, order.id, 'allowed');
  return res.json({ order });
});

apiRouter.post('/pharmacy/purchase-requests', requirePermission('manage_pharmacy_inventory'), (req, res) => {
  const schema = z.object({
    itemName: z.string().min(2).max(160),
    quantity: z.number().int().min(1).max(10000),
    estimatedTotalInr: z.number().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid purchase request.' });
  const pr = {
    id: `pr-${Date.now()}`,
    requesterOrg: 'Koramangala Wellness Dispensary (Demo)',
    supplierName: 'Deccan MedSupply Distributors (Demo)',
    ...parsed.data,
    status: 'requested' as const,
    createdAt: new Date().toISOString(),
  };
  store.purchaseRequests.unshift(pr);
  return res.status(201).json({ purchaseRequest: pr });
});

apiRouter.get('/suppliers/overview', (_req, res) => {
  res.json({
    wholesaleCatalogue: [
      { id: 'sup-item-1', sku: 'MED-PCM-650', name: 'Paracetamol 650mg Tablets (Box of 100 Strips)', category: 'Wholesale Medicine', unitPriceInr: 1850, supplierName: 'Deccan MedSupply Distributors (Demo)' },
      { id: 'sup-item-2', sku: 'MED-ATR-10', name: 'Atorvastatin 10mg (Box of 50 Strips)', category: 'Wholesale Medicine', unitPriceInr: 2400, supplierName: 'Deccan MedSupply Distributors (Demo)' },
      { id: 'sup-item-3', sku: 'EQP-MON-ICU', name: 'Multipara ICU Patient Monitor (5-Lead)', category: 'Medical Equipment', unitPriceInr: 68500, supplierName: 'Bharat Surgical & MedTech (Demo)' },
      { id: 'sup-item-4', sku: 'EQP-WC-STD', name: 'Folding Steel Hospital Wheelchair', category: 'Medical Equipment', unitPriceInr: 7200, supplierName: 'Bharat Surgical & MedTech (Demo)' },
    ],
    purchaseRequests: store.purchaseRequests,
  });
});

apiRouter.patch('/suppliers/purchase-requests/:id', requirePermission('manage_suppliers'), (req, res) => {
  const pr = store.purchaseRequests.find((p) => p.id === req.params.id);
  if (!pr) return res.status(404).json({ error: 'Purchase request not found.' });
  const prevStatus = pr.status;
  const nextMap: Record<string, typeof pr.status> = {
    requested: 'ordered',
    quoted: 'ordered',
    ordered: 'dispatched',
    dispatched: 'received_confirmed',
    received_confirmed: 'received_confirmed',
  };
  pr.status = nextMap[pr.status] || 'received_confirmed';

  // Stock increases strictly after authorized receipt confirmation
  if (prevStatus !== 'received_confirmed' && pr.status === 'received_confirmed') {
    const matchedBatch = store.medicineBatches.find((b) =>
      pr.itemName.toLowerCase().includes(b.medicineName.split(' ')[0].toLowerCase()) && !b.recalled
    );
    if (matchedBatch) {
      matchedBatch.availableQuantity += pr.quantity;
    }
    appendAuditLog(req.auth!.uid, req.auth!.role, 'SUPPLIER_RECEIPT_REPLENISH', pr.id, 'allowed');
  }

  return res.json({ purchaseRequest: pr });
});

// Diagnostic Laboratory LIMS
apiRouter.get('/diagnostics', (req, res) => {
  const canViewAll = isRoleAllowed(req.auth!.role, 'manage_lab_workflow') || isRoleAllowed(req.auth!.role, 'view_doctor_portal');
  res.json({
    tests: store.diagnosticTests,
    bookings: canViewAll ? store.labBookings : store.labBookings.filter((b) => b.patientUid === req.auth!.uid),
  });
});

apiRouter.post('/diagnostics/bookings', (req, res) => {
  const schema = z.object({
    testId: z.string().min(1),
    homeCollection: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Select a valid diagnostic test.' });
  const test = store.diagnosticTests.find((t) => t.id === parsed.data.testId);
  if (!test) return res.status(404).json({ error: 'Test not found.' });

  const booking = {
    id: `lb-${Date.now()}`,
    patientUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    labId: test.labId,
    labName: test.labName,
    testId: test.id,
    testName: test.name,
    sampleBarcode: `BHC-SMP-${Date.now().toString().slice(-6)}`,
    homeCollection: parsed.data.homeCollection,
    status: 'booked' as const,
    reportVersion: 1,
    createdAt: new Date().toISOString(),
  };
  store.labBookings.unshift(booking);

  const invoice = {
    id: `INV-${Date.now().toString().slice(-6)}`,
    patientUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    facilityName: test.labName,
    category: 'diagnostic' as const,
    description: `${test.name}${parsed.data.homeCollection ? ' (Home Sample Collection)' : ''}`,
    amountInr: test.priceInr,
    discountInr: 0,
    paidInr: 0,
    status: 'unpaid' as const,
    paymentMode: 'pay_at_laboratory' as const,
    createdAt: new Date().toISOString(),
  };
  store.invoices.unshift(invoice);
  return res.status(201).json({ booking, invoice });
});

apiRouter.patch('/diagnostics/bookings/:id/advance', requirePermission('manage_lab_workflow'), (req, res) => {
  const schema = z.object({
    nextStatus: z.enum(['booked', 'sample_collected', 'processing', 'result_entered', 'reviewed', 'report_published']),
    resultSummary: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid status transition request.' });

  const booking = store.labBookings.find((b) => b.id === req.params.id);
  if (!booking) return res.status(404).json({ error: 'Lab booking not found.' });

  if (!canTransitionLabStatus(booking.status, parsed.data.nextStatus as LabWorkflowStatus)) {
    return res.status(422).json({
      error: `Invalid transition from "${booking.status}" to "${parsed.data.nextStatus}". Follow sequential LIMS workflow.`,
    });
  }

  booking.status = parsed.data.nextStatus;
  if (parsed.data.resultSummary) {
    booking.resultSummary = parsed.data.resultSummary;
  }
  if (parsed.data.nextStatus === 'report_published') {
    booking.publishedAt = new Date().toISOString();
    if (!booking.resultSummary) {
      booking.resultSummary = 'Verified laboratory report published by authorized pathologist (Synthetic Demo).';
    }
  }
  appendAuditLog(req.auth!.uid, req.auth!.role, `LAB_ADVANCE_${parsed.data.nextStatus}`, booking.id, 'allowed');
  return res.json({ booking });
});

// Authenticated Emergency Operations: Contacts, Ambulance Operator, Hospital ED, and Control Room
apiRouter.get('/emergency/contacts', (req, res) => {
  const list = store.emergencyContacts.filter(
    (c) => c.ownerUid === req.auth!.uid || isRoleAllowed(req.auth!.role, 'manage_super_admin')
  );
  res.json({ contacts: list });
});

apiRouter.post('/emergency/contacts', (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(100),
    relation: z.string().min(2).max(60),
    phone: z.string().min(7).max(24),
    preferredChannel: z.enum(['sms_and_push', 'push', 'sms']).default('sms_and_push'),
    authorizedForEmergencyShare: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide valid contact name, relation, and phone.' });
  const contact = {
    id: `ec-${Date.now()}`,
    ownerUid: req.auth!.uid,
    name: parsed.data.name,
    relation: parsed.data.relation,
    phone: parsed.data.phone,
    notifyOnSos: true,
    preferredChannel: parsed.data.preferredChannel,
    authorizedForEmergencyShare: parsed.data.authorizedForEmergencyShare,
  };
  store.emergencyContacts.push(contact);
  return res.status(201).json({ contact });
});

apiRouter.delete('/emergency/contacts/:id', (req, res) => {
  const idx = store.emergencyContacts.findIndex(
    (c) => c.id === req.params.id && (c.ownerUid === req.auth!.uid || isRoleAllowed(req.auth!.role, 'manage_super_admin'))
  );
  if (idx === -1) return res.status(404).json({ error: 'Emergency contact not found.' });
  store.emergencyContacts.splice(idx, 1);
  return res.json({ deleted: true });
});

apiRouter.post('/emergency/requests/:id/notify-contacts', async (req, res) => {
  const er = store.emergencyRequests.find((r) => r.id === req.params.id);
  if (!er) return res.status(404).json({ error: 'Emergency request not found.' });
  er.notifyContactsAuthorized = true;
  const sent = await dispatchContactAlerts(er);
  return res.json({ sentCount: sent.length, notifications: sent });
});

// Ambulance Operator Dashboard Endpoints
apiRouter.post('/emergency/operator/toggle-online', requirePermission('manage_ambulances'), (req, res) => {
  const schema = z.object({
    ambulanceId: z.string().min(1),
    online: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ambulance ID and online state required.' });

  const amb = store.ambulances.find((a) => a.id === parsed.data.ambulanceId);
  if (!amb) return res.status(404).json({ error: 'Ambulance not found.' });
  if (!parsed.data.online && (amb.status === 'assigned' || amb.status === 'en_route')) {
    return res.status(409).json({ error: 'Complete or hand off the active trip before going offline.' });
  }
  amb.online = parsed.data.online;
  amb.status = parsed.data.online ? 'available' : 'offline';
  const drv = store.ambulanceDrivers.find((d) => d.id === amb.driverId);
  if (drv) drv.onDuty = parsed.data.online;
  appendAuditLog(req.auth!.uid, req.auth!.role, `AMBULANCE_ONLINE_${parsed.data.online ? 'ON' : 'OFF'}`, amb.id, 'allowed');
  broadcastEmergencyUpdate('ambulance_status_changed', { ambulanceId: amb.id, online: amb.online, status: amb.status });
  return res.json({ ambulance: amb });
});

apiRouter.post('/emergency/operator/attempts/:attemptId/accept', requirePermission('manage_ambulances'), async (req, res) => {
  const attempt = store.dispatchAttempts.find((a) => a.id === req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: 'Dispatch attempt not found.' });
  try {
    const result = await acceptDispatchAttempt({
      requestId: attempt.requestId,
      attemptId: attempt.id,
      ambulanceId: attempt.ambulanceId,
      actorUid: req.auth!.uid,
      actorRole: req.auth!.role,
      assignedBy: 'auto_operator_accept',
    });
    return res.json(result);
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to accept dispatch.' });
  }
});

apiRouter.post('/emergency/operator/attempts/:attemptId/decline', requirePermission('manage_ambulances'), async (req, res) => {
  const schema = z.object({ reason: z.string().max(200).optional() });
  const parsed = schema.safeParse(req.body || {});
  const attempt = store.dispatchAttempts.find((a) => a.id === req.params.attemptId);
  if (!attempt) return res.status(404).json({ error: 'Dispatch attempt not found.' });
  try {
    const result = await declineAndEscalateAttempt({
      requestId: attempt.requestId,
      attemptId: attempt.id,
      reason: parsed.success ? parsed.data.reason : undefined,
      actorUid: req.auth!.uid,
      actorRole: req.auth!.role,
    });
    return res.json(result);
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to decline dispatch.' });
  }
});

apiRouter.patch('/emergency/operator/ambulances/:ambulanceId/location', requirePermission('manage_ambulances'), async (req, res) => {
  const schema = z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyMeters: z.number().min(0).max(5000).default(12),
    speedKmh: z.number().min(0).max(200).optional(),
    headingDeg: z.number().min(0).max(360).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid GPS coordinates are required.' });

  const amb = store.ambulances.find((a) => a.id === req.params.ambulanceId);
  if (!amb) return res.status(404).json({ error: 'Ambulance not found.' });

  const nowIso = new Date().toISOString();
  let loc = store.ambulanceLocations.find((l) => l.ambulanceId === amb.id);
  const activeReq = store.emergencyRequests.find(
    (r) => r.ambulanceId === amb.id && !isTerminalEmergencyStatus(r.status)
  );
  if (!loc) {
    loc = {
      id: `loc-${amb.id}`,
      ambulanceId: amb.id,
      requestId: activeReq?.id ?? null,
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      accuracyMeters: parsed.data.accuracyMeters,
      speedKmh: parsed.data.speedKmh,
      headingDeg: parsed.data.headingDeg,
      sharingActive: true,
      updatedAt: nowIso,
    };
    store.ambulanceLocations.push(loc);
  } else {
    loc.lat = parsed.data.lat;
    loc.lng = parsed.data.lng;
    loc.accuracyMeters = parsed.data.accuracyMeters;
    loc.speedKmh = parsed.data.speedKmh ?? loc.speedKmh;
    loc.headingDeg = parsed.data.headingDeg ?? loc.headingDeg;
    loc.requestId = activeReq?.id ?? null;
    loc.sharingActive = activeReq ? activeReq.locationSharingActive : amb.online;
    loc.updatedAt = nowIso;
  }

  if (activeReq && activeReq.lat !== null && activeReq.lng !== null && activeReq.locationSharingActive) {
    const trip = store.ambulanceTrips.find((t) => t.requestId === activeReq.id);
    const targetLat = activeReq.status === 'patient_transport' && trip ? trip.hospitalLat : activeReq.lat;
    const targetLng = activeReq.status === 'patient_transport' && trip ? trip.hospitalLng : activeReq.lng;
    const est = await computeRouteEstimate({
      originLat: loc.lat,
      originLng: loc.lng,
      destinationLat: targetLat,
      destinationLng: targetLng,
    });
    activeReq.etaMinutes = est.etaMinutes;
    activeReq.distanceMeters = est.distanceMeters;
    activeReq.routesApiStatus = est.routesApiStatus;
    if (est.encodedPolyline) activeReq.routeEncodedPolyline = est.encodedPolyline;
    activeReq.updatedAt = nowIso;
  }

  broadcastEmergencyUpdate('ambulance_location_updated', {
    ambulanceId: amb.id,
    requestId: activeReq?.id ?? null,
    lat: loc.lat,
    lng: loc.lng,
    accuracyMeters: loc.accuracyMeters,
  });
  return res.json({ location: loc, emergencyRequest: activeReq || null });
});

apiRouter.patch('/emergency/requests/:id/stage', requirePermission('manage_ambulances'), async (req, res) => {
  const schema = z.object({
    nextStatus: z.enum(['en_route', 'arrived_at_pickup', 'patient_transport', 'hospital_arrival', 'completed']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid next stage is required.' });
  try {
    const result = await advanceEmergencyTripStage({
      requestId: req.params.id,
      nextStatus: parsed.data.nextStatus,
      actorUid: req.auth!.uid,
      actorRole: req.auth!.role,
    });
    return res.json(result);
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to advance trip stage.' });
  }
});

// Backward-compatible confirm endpoint backed by atomic assignment
apiRouter.patch('/emergency/requests/:id/confirm', requirePermission('manage_ambulances'), async (req, res) => {
  const er = store.emergencyRequests.find((r) => r.id === req.params.id);
  if (!er) return res.status(404).json({ error: 'Emergency request not found.' });
  const amb = store.ambulances.find((a) => a.online && a.status === 'available') || store.ambulances[0];
  try {
    const result = await acceptDispatchAttempt({
      requestId: er.id,
      ambulanceId: amb.id,
      actorUid: req.auth!.uid,
      actorRole: req.auth!.role,
      assignedBy: 'auto_operator_accept',
    });
    return res.json({ emergencyRequest: result.emergencyRequest, ambulance: amb });
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Dispatch conflict.' });
  }
});

// Hospital Emergency Department Coordination Endpoints
apiRouter.post('/emergency/hospital/requests/:id/acknowledge', requirePermission('manage_hospital_beds'), (req, res) => {
  const er = store.emergencyRequests.find((r) => r.id === req.params.id);
  if (!er) return res.status(404).json({ error: 'Emergency request not found.' });
  const nowIso = new Date().toISOString();
  er.hospitalAcknowledged = true;
  er.hospitalAckBy = `${req.auth!.displayName} (${req.auth!.role})`;
  er.hospitalAckAt = nowIso;
  er.updatedAt = nowIso;

  const unit = store.hospitalEmergencyUnits.find((u) => u.hospitalId === er.targetHospitalId);
  if (unit) {
    unit.lastAckAt = nowIso;
    unit.updatedAt = nowIso;
  }

  store.emergencyNotifications.unshift({
    id: `enotif-${Date.now()}`,
    requestId: er.id,
    recipientType: 'hospital_ed',
    recipientLabel: er.targetHospitalName,
    channel: 'push',
    deliveryStatus: 'acknowledged',
    messageSummary: `ED acknowledgement confirmed by ${er.hospitalAckBy}. Receiving trauma bay prepared.`,
    createdAt: nowIso,
  });

  appendEmergencyAudit(er.id, req.auth!.uid, req.auth!.role, 'HOSPITAL_ED_ACKNOWLEDGED', `Acknowledged by ${er.hospitalAckBy}.`);
  broadcastEmergencyUpdate('hospital_acknowledged', { requestId: er.id, hospitalAckBy: er.hospitalAckBy });
  return res.json({ emergencyRequest: er, hospitalUnit: unit || null });
});

apiRouter.patch('/emergency/hospital/units/:id', requirePermission('manage_hospital_beds'), (req, res) => {
  const schema = z.object({
    availableEmergencyBeds: z.number().int().min(0).max(200).optional(),
    availableIcuBeds: z.number().int().min(0).max(200).optional(),
    acceptingIncoming: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid hospital unit update.' });
  const unit = store.hospitalEmergencyUnits.find((u) => u.id === req.params.id);
  if (!unit) return res.status(404).json({ error: 'Hospital Emergency Unit not found.' });

  if (parsed.data.availableEmergencyBeds !== undefined) unit.availableEmergencyBeds = parsed.data.availableEmergencyBeds;
  if (parsed.data.availableIcuBeds !== undefined) unit.availableIcuBeds = parsed.data.availableIcuBeds;
  if (parsed.data.acceptingIncoming !== undefined) unit.acceptingIncoming = parsed.data.acceptingIncoming;
  unit.updatedAt = new Date().toISOString();
  broadcastEmergencyUpdate('hospital_unit_updated', { unitId: unit.id });
  return res.json({ unit });
});

// Emergency Control Room Dashboard Endpoints
apiRouter.get('/emergency/control-room/overview', (req, res) => {
  const role = req.auth!.role;
  const authorized =
    isRoleAllowed(role, 'manage_super_admin') ||
    isRoleAllowed(role, 'manage_hospital_beds') ||
    isRoleAllowed(role, 'manage_ambulances');
  if (!authorized) {
    return res.status(403).json({ error: 'Control Room access is restricted to authorized dispatchers, hospital staff, and administrators.' });
  }

  const activeRequests = store.emergencyRequests.filter((r) => !isTerminalEmergencyStatus(r.status));
  const unansweredRequests = activeRequests.filter((r) =>
    ['sos_activated', 'location_captured', 'searching_ambulances', 'providers_alerted', 'no_ambulance_available', 'dispatch_failure', 'location_unavailable'].includes(r.status)
  );
  const availableAmbulances = store.ambulances.filter((a) => a.online && a.status === 'available');
  const assignedAmbulances = store.ambulances.filter((a) => a.status === 'assigned' || a.status === 'en_route');
  const dispatchFailures = store.emergencyRequests.filter(
    (r) => r.status === 'dispatch_failure' || r.status === 'no_ambulance_available'
  );

  // Calculate average response time (SOS created -> Ambulance assigned) from recorded assignments
  const responseMinutesList: number[] = [];
  for (const assign of store.ambulanceAssignments) {
    const reqObj = store.emergencyRequests.find((r) => r.id === assign.requestId);
    if (reqObj) {
      const diffMs = new Date(assign.assignedAt).getTime() - new Date(reqObj.createdAt).getTime();
      if (diffMs >= 0) responseMinutesList.push(Number((diffMs / 60000).toFixed(1)));
    }
  }
  const avgResponseMinutes =
    responseMinutesList.length > 0
      ? Number((responseMinutesList.reduce((a, b) => a + b, 0) / responseMinutesList.length).toFixed(1))
      : null;

  return res.json({
    metrics: {
      activeSosCount: activeRequests.length,
      availableAmbulanceCount: availableAmbulances.length,
      assignedAmbulanceCount: assignedAmbulances.length,
      unansweredCount: unansweredRequests.length,
      dispatchFailureCount: dispatchFailures.length,
      hospitalAckPendingCount: activeRequests.filter((r) => !r.hospitalAcknowledged).length,
      avgResponseMinutes,
    },
    requests: store.emergencyRequests,
    unansweredRequests,
    dispatchFailures,
    ambulances: store.ambulances,
    ambulanceProviders: store.ambulanceProviders,
    ambulanceLocations: store.ambulanceLocations,
    dispatchAttempts: store.dispatchAttempts,
    assignments: store.ambulanceAssignments,
    trips: store.ambulanceTrips,
    hospitalEmergencyUnits: store.hospitalEmergencyUnits,
    notifications: store.emergencyNotifications.slice(0, 60),
    auditLogs: store.emergencyAuditLogs.slice(0, 80),
  });
});

apiRouter.post('/emergency/control-room/manual-dispatch', async (req, res) => {
  const role = req.auth!.role;
  if (!isRoleAllowed(role, 'manage_super_admin') && !isRoleAllowed(role, 'manage_ambulances') && !isRoleAllowed(role, 'manage_hospital_beds')) {
    return res.status(403).json({ error: 'Only authorized Control Room operators can perform manual dispatch.' });
  }
  const schema = z.object({
    requestId: z.string().min(1),
    ambulanceId: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Request ID and Ambulance ID are required.' });

  try {
    const result = await acceptDispatchAttempt({
      requestId: parsed.data.requestId,
      ambulanceId: parsed.data.ambulanceId,
      actorUid: req.auth!.uid,
      actorRole: req.auth!.role,
      assignedBy: 'control_room_manual',
    });
    return res.json(result);
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'Manual dispatch failed.' });
  }
});

apiRouter.post('/blood-banks/request', (req, res) => {
  const schema = z.object({
    bloodBankId: z.string().min(1),
    bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']),
    units: z.number().int().min(1).max(6),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid blood request.' });
  const bank = store.bloodBanks.find((b) => b.id === parsed.data.bloodBankId);
  if (!bank) return res.status(404).json({ error: 'Blood bank not found.' });
  if (bank.inventory[parsed.data.bloodGroup] < parsed.data.units) {
    return res.status(409).json({ error: `Insufficient ${parsed.data.bloodGroup} units in bank inventory.` });
  }
  return res.status(201).json({
    status: 'pending_clinical_crossmatch',
    message: `Blood request for ${parsed.data.units} unit(s) of ${parsed.data.bloodGroup} logged at ${bank.name}. Release requires authorized blood bank cross-match verification.`,
  });
});

// Additional Care Services & India ABDM Architecture Status
apiRouter.get('/services/overview', (req, res) => {
  const uid = req.auth!.uid;
  res.json({
    telemedicineStatus: store.featureFlags.telemedicineWebRTC
      ? 'configured'
      : 'awaiting_webrtc_signaling_integration',
    abdmStatus: {
      abdmSandboxEnabled: store.featureFlags.abdmSandboxBridge,
      abhaIntegration: 'disabled_awaiting_ndhm_sandbox_credentials',
      hfrRegistry: 'disabled_awaiting_credentials',
      hprRegistry: 'disabled_awaiting_credentials',
      fhirBundleReady: true,
    },
    insurancePolicies: store.insurancePolicies.filter((p) => p.patientUid === uid || isRoleAllowed(req.auth!.role, 'manage_super_admin')),
    homeHealthcare: store.homeHealthcareBookings.filter((h) => h.patientUid === uid || isRoleAllowed(req.auth!.role, 'manage_super_admin')),
    vaccinations: store.vaccinationRecords.filter((v) => v.patientUid === uid || isRoleAllowed(req.auth!.role, 'manage_super_admin')),
  });
});

apiRouter.post('/services/home-healthcare', (req, res) => {
  const schema = z.object({
    serviceType: z.enum(['Home Nursing', 'Physiotherapy', 'Home Sample Collection', 'Medical Equipment Rental']),
    itemOrVisitName: z.string().min(3).max(160),
    scheduledDate: z.string().min(4).max(32),
    feeInr: z.number().min(100).max(50000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Complete all home healthcare fields.' });

  const booking = {
    id: `hhc-${Date.now()}`,
    patientUid: req.auth!.uid,
    ...parsed.data,
    providerName: 'Prana Home Care & Mobility Network (Demo)',
    status: 'scheduled' as const,
  };
  store.homeHealthcareBookings.unshift(booking);
  store.invoices.unshift({
    id: `INV-${Date.now().toString().slice(-6)}`,
    patientUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    facilityName: booking.providerName,
    category: parsed.data.serviceType === 'Medical Equipment Rental' ? 'equipment_rental' : 'home_healthcare',
    description: `${parsed.data.serviceType}: ${parsed.data.itemOrVisitName}`,
    amountInr: parsed.data.feeInr,
    discountInr: 0,
    paidInr: 0,
    status: 'unpaid',
    paymentMode: 'cash_on_delivery',
    createdAt: new Date().toISOString(),
  });
  return res.status(201).json({ booking });
});

// Offline Billing (Strictly NO Online Payment Gateways)
apiRouter.get('/billing/invoices', (req, res) => {
  const canViewAll = isRoleAllowed(req.auth!.role, 'record_offline_payment');
  const invoices = canViewAll
    ? store.invoices
    : store.invoices.filter((i) => i.patientUid === req.auth!.uid);
  res.json({ invoices });
});

apiRouter.post('/billing/invoices/:id/record-offline', requirePermission('record_offline_payment'), (req, res) => {
  const schema = z.object({
    paidInr: z.number().positive(),
    paymentMode: z.enum(['pay_at_hospital', 'pay_at_pharmacy', 'pay_at_laboratory', 'cash_on_delivery', 'cash_counter']),
    discountInr: z.number().min(0).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid offline receipt details.' });

  const inv = store.invoices.find((i) => i.id === req.params.id);
  if (!inv) return res.status(404).json({ error: 'Invoice not found.' });

  inv.discountInr = parsed.data.discountInr;
  inv.paidInr += parsed.data.paidInr;
  inv.paymentMode = parsed.data.paymentMode;
  inv.confirmedBy = `${req.auth!.displayName} (${req.auth!.role})`;
  inv.receiptNumber = `RCPT-OFF-${Date.now().toString().slice(-5)}`;
  const netDue = Math.max(0, inv.amountInr - inv.discountInr);
  inv.status = inv.paidInr >= netDue ? 'paid_offline' : 'partially_paid';

  appendAuditLog(req.auth!.uid, req.auth!.role, 'RECORD_OFFLINE_RECEIPT', inv.id, 'allowed');
  return res.json({ invoice: inv });
});

// Analytics & Forecasting
apiRouter.get('/analytics/overview', (_req, res) => {
  const opdSeries = store.historicalDailyOpd.map((d) => d.opdVisits);
  const bedSeries = store.historicalDailyOpd.map((d) => d.bedOccupancyPct);
  const opdForecast = forecastMovingAverage(opdSeries, 4);
  const bedForecast = forecastMovingAverage(bedSeries, 4);

  res.json({
    historical: store.historicalDailyOpd,
    opdForecast,
    bedForecast,
    lastUpdatedAt: new Date().toISOString(),
    insufficientDataSample: forecastMovingAverage([14, 18], 4),
  });
});

// Super Admin Console
apiRouter.get('/admin/overview', requirePermission('manage_super_admin'), (_req, res) => {
  res.json({
    users: store.users,
    organizations: domainExtensions.organizations,
    providerApplications: store.providerApplications,
    featureFlags: store.featureFlags,
    auditLogs: store.auditLogs.slice(0, 60),
    supportTickets: domainExtensions.grievanceTickets,
    announcements: store.announcements,
    agents: AI_AGENT_REGISTRY,
  });
});

apiRouter.post('/admin/organizations', requirePermission('manage_super_admin'), (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(140),
    orgType: z.enum(['hospital', 'pharmacy', 'diagnostic_lab', 'blood_bank', 'ambulance_provider', 'home_care', 'insurance', 'platform']),
    city: z.string().min(2).max(80),
    state: z.string().min(2).max(80),
    registrationNumber: z.string().min(2).max(80),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid organization registration details.' });
  const org = {
    id: `org-${Date.now()}`,
    ...parsed.data,
    verified: true,
    active: true,
    isDemoSynthetic: true,
  };
  domainExtensions.organizations.unshift(org);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'CREATE_ORGANIZATION', org.id, 'allowed');
  return res.status(201).json({ organization: org });
});

apiRouter.patch('/admin/organizations/:id', requirePermission('manage_super_admin'), (req, res) => {
  const org = domainExtensions.organizations.find((o) => o.id === req.params.id);
  if (!org) return res.status(404).json({ error: 'Organization not found.' });
  if (typeof req.body?.verified === 'boolean') org.verified = req.body.verified;
  if (typeof req.body?.active === 'boolean') org.active = req.body.active;
  appendAuditLog(req.auth!.uid, req.auth!.role, 'UPDATE_ORGANIZATION', org.id, 'allowed');
  return res.json({ organization: org });
});

apiRouter.patch('/admin/applications/:id', requirePermission('manage_super_admin'), (req, res) => {
  const schema = z.object({ status: z.enum(['approved', 'rejected']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid decision.' });

  const app = store.providerApplications.find((a) => a.id === req.params.id);
  if (!app) return res.status(404).json({ error: 'Application not found.' });
  app.status = parsed.data.status;
  app.reviewedBy = req.auth!.displayName;
  appendAuditLog(req.auth!.uid, req.auth!.role, `PROVIDER_APP_${parsed.data.status.toUpperCase()}`, app.id, 'allowed');
  return res.json({ application: app });
});

apiRouter.patch('/admin/users/:uid/status', requirePermission('manage_super_admin'), (req, res) => {
  const schema = z.object({ status: z.enum(['active', 'suspended', 'deactivated']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid account status.' });
  const user = store.users.find((u) => u.uid === req.params.uid);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.status = parsed.data.status;
  appendAuditLog(req.auth!.uid, req.auth!.role, `USER_STATUS_${parsed.data.status.toUpperCase()}`, user.uid, 'allowed');
  return res.json({ user });
});

apiRouter.patch('/admin/users/:uid/roles', requirePermission('manage_super_admin'), (req, res) => {
  const validSet = new Set<UserRole>(ALL_USER_ROLES.map((r) => r.role));
  const rawRoles = Array.isArray(req.body?.roles) ? (req.body.roles as UserRole[]) : [];
  const filtered = rawRoles.filter((r) => validSet.has(r));
  if (filtered.length === 0) return res.status(400).json({ error: 'At least one valid role is required.' });
  const user = store.users.find((u) => u.uid === req.params.uid);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  user.roles = Array.from(new Set(filtered));
  user.role = user.roles[0];
  appendAuditLog(req.auth!.uid, req.auth!.role, 'ASSIGN_MULTI_ROLES', `${user.uid}:${user.roles.join(',')}`, 'allowed');
  return res.json({ user });
});

apiRouter.patch('/admin/feature-flags/:key', requirePermission('manage_super_admin'), (req, res) => {
  const key = req.params.key;
  if (!(key in store.featureFlags)) return res.status(404).json({ error: 'Feature flag not found.' });
  store.featureFlags[key] = !store.featureFlags[key];
  return res.json({ featureFlags: store.featureFlags });
});

apiRouter.post('/admin/announcements', requirePermission('manage_super_admin'), (req, res) => {
  const schema = z.object({ title: z.string().min(3).max(140), body: z.string().min(5).max(600) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid announcement.' });
  const ann = {
    id: `ann-${Date.now()}`,
    ...parsed.data,
    createdAt: new Date().toISOString(),
    audience: 'All Roles',
  };
  store.announcements.unshift(ann);
  return res.status(201).json({ announcement: ann });
});

// Multi-Agent AI Assistant Endpoints
apiRouter.get('/ai/agents', (_req, res) => {
  res.json({
    agents: AI_AGENT_REGISTRY,
    model: serverEnv.geminiChatModel,
    geminiConfigured: Boolean(serverEnv.geminiApiKey && serverEnv.geminiApiKey !== 'MY_GEMINI_API_KEY'),
  });
});

apiRouter.post('/ai/chat', async (req: Request, res: Response) => {
  const schema = z.object({
    message: z.string().min(1).max(3000),
    language: z.string().max(32).optional(),
    conversationId: z.string().max(128).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please enter a valid message.' });

  try {
    const result = await runMultiAgentOrchestration({
      message: parsed.data.message,
      language: parsed.data.language,
      conversationId: parsed.data.conversationId,
      auth: req.auth!,
    });
    return res.json(result);
  } catch (err) {
    return res.status(503).json({
      error: err instanceof Error ? err.message : 'AI Orchestrator could not complete the request.',
    });
  }
});

apiRouter.post('/ai/confirm-action', async (req, res) => {
  const schema = z.object({ actionId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Missing confirmation action ID.' });

  const action = store.pendingAIActions.find((a) => a.id === parsed.data.actionId && a.ownerUid === req.auth!.uid);
  if (!action) return res.status(404).json({ error: 'Pending AI action not found.' });
  if (action.executed) return res.status(409).json({ error: 'Action has already been confirmed.' });

  action.executed = true;
  if (action.actionType === 'book_appointment') {
    const doc = store.doctors.find((d) => d.id === action.payload.doctorId) || store.doctors[0];
    const apt = {
      id: `apt-${Date.now()}`,
      patientUid: req.auth!.uid,
      patientName: req.auth!.displayName,
      doctorId: doc.id,
      doctorName: doc.name,
      hospitalId: doc.hospitalId,
      hospitalName: doc.hospitalName,
      slot: String(action.payload.slot || doc.availableSlots[0]),
      consultationType: 'opd' as const,
      status: 'booked' as const,
      reason: String(action.payload.reason || 'Confirmed via Multi-Agent Assistant'),
      tokenNumber: `OPD-${String(store.queueTokens.length + 18).padStart(3, '0')}`,
      createdAt: new Date().toISOString(),
    };
    store.appointments.unshift(apt);
    return res.json({ confirmed: true, appointment: apt, message: `Appointment confirmed with ${doc.name} at ${apt.slot}.` });
  }

  if (action.actionType === 'request_ambulance') {
    const result = await createEmergencySosRequest({
      requesterUid: req.auth!.uid,
      requesterRole: req.auth!.role,
      isUnregisteredUser: false,
      requestedFor: 'self',
      patientName: req.auth!.displayName,
      emergencyCategory: 'general_emergency',
      severity: 'critical',
      city: String(action.payload.city || 'Bengaluru'),
      locationNote: String(action.payload.locationNote || 'Verified User Location'),
      lat: null,
      lng: null,
      accuracyMeters: null,
      locationSource: 'manual',
      notifyContactsAuthorized: true,
    });
    return res.json({
      confirmed: true,
      emergencyRequest: result.emergencyRequest,
      message: 'Emergency SOS activated and eligible ambulance operators alerted. Confirmed dispatch occurs when an operator accepts. Call 108/112 simultaneously.',
    });
  }

  return res.json({ confirmed: true, action });
});

apiRouter.post('/ai/analyze-report', async (req, res) => {
  const schema = z.object({ reportText: z.string().min(10).max(8000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide report text (minimum 10 characters).' });

  try {
    const analysis = await analyzeMedicalReportText({ reportText: parsed.data.reportText, auth: req.auth! });
    return res.json(analysis);
  } catch (err) {
    return res.status(503).json({ error: err instanceof Error ? err.message : 'Report analysis failed.' });
  }
});

apiRouter.post('/ai/submit-medical-image', (req, res) => {
  const schema = z.object({
    modality: z.enum(['Chest X-Ray', 'Dermatology Photo', 'Retinal Scan', 'Prescription Scan']),
    fileName: z.string().min(1).max(160),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    notes: z.string().max(600).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Only validated JPEG, PNG, or WebP medical images are accepted.' });
  }

  const visionConfigured = Boolean(serverEnv.medicalVisionApiUrl && serverEnv.medicalVisionApiKey);
  const submission = {
    id: `img-${Date.now()}`,
    patientUid: req.auth!.uid,
    modality: parsed.data.modality,
    fileName: parsed.data.fileName,
    notes: parsed.data.notes,
    modelStatus: visionConfigured
      ? 'routed_to_configured_vision_model'
      : 'no_validated_cv_model_configured_queued_for_clinician_review',
    clinicianReviewStatus: 'pending_clinician_review' as const,
    submittedAt: new Date().toISOString(),
  };
  store.medicalImageSubmissions.unshift(submission);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'MEDICAL_IMAGE_SUBMITTED', submission.id, 'allowed');

  return res.status(201).json({
    submission,
    sourceClassification: 'clinical_imaging_pending_review',
    message: visionConfigured
      ? 'Image validated and forwarded to configured medical imaging pipeline + clinician review.'
      : 'No external validated computer vision model is currently configured. Your image has been securely logged for qualified clinician review without fabricated automated findings.',
  });
});

// In-App Notification System (Non-PHI operational & care alerts)
apiRouter.get('/notifications', (req, res) => {
  const role = req.auth!.role;
  const uid = req.auth!.uid;
  const notifications: {
    id: string;
    category: 'appointment' | 'queue' | 'pharmacy' | 'emergency' | 'announcement';
    title: string;
    detail: string;
    timestamp: string;
  }[] = [];

  for (const apt of store.appointments.filter((a) => a.patientUid === uid && a.status !== 'cancelled').slice(0, 3)) {
    notifications.push({
      id: `notif-apt-${apt.id}`,
      category: 'appointment',
      title: `Upcoming Consultation (${apt.slot})`,
      detail: `${apt.doctorName} · ${apt.hospitalName} (${apt.tokenNumber || 'Desk token'})`,
      timestamp: apt.createdAt,
    });
  }

  for (const tok of store.queueTokens.filter((t) => (t.ownerUid === uid || isRoleAllowed(role, 'manage_queues')) && t.status === 'called').slice(0, 2)) {
    notifications.push({
      id: `notif-q-${tok.id}`,
      category: 'queue',
      title: `Queue Token Called: ${tok.tokenNumber}`,
      detail: `Proceed to ${tok.counterName}`,
      timestamp: tok.createdAt,
    });
  }

  if (isRoleAllowed(role, 'manage_pharmacy_inventory') || isRoleAllowed(role, 'manage_super_admin')) {
    const now = new Date();
    for (const batch of store.medicineBatches) {
      if (batch.recalled || new Date(batch.expiryDate) <= now) {
        notifications.push({
          id: `notif-exp-${batch.id}`,
          category: 'pharmacy',
          title: `Batch Blocked: ${batch.batchNumber}`,
          detail: `${batch.medicineName} (${batch.recalled ? 'Recalled' : 'Expired'})`,
          timestamp: now.toISOString(),
        });
      } else if (batch.availableQuantity - batch.reservedQuantity <= batch.lowStockThreshold) {
        notifications.push({
          id: `notif-low-${batch.id}`,
          category: 'pharmacy',
          title: `Low Stock Alert: ${batch.medicineName}`,
          detail: `Batch ${batch.batchNumber} has ${batch.availableQuantity - batch.reservedQuantity} units remaining`,
          timestamp: now.toISOString(),
        });
      }
    }
  }

  if (isRoleAllowed(role, 'manage_suppliers') || isRoleAllowed(role, 'manage_pharmacy_inventory')) {
    for (const pr of store.purchaseRequests.filter((p) => p.status !== 'received_confirmed').slice(0, 3)) {
      notifications.push({
        id: `notif-pr-${pr.id}`,
        category: 'pharmacy',
        title: `Supply Order ${pr.id} (${pr.status.replace('_', ' ')})`,
        detail: `${pr.itemName} × ${pr.quantity} · ${pr.requesterOrg}`,
        timestamp: pr.createdAt,
      });
    }
  }

  for (const er of store.emergencyRequests.filter((e) => !isTerminalEmergencyStatus(e.status)).slice(0, 2)) {
    notifications.push({
      id: `notif-emg-${er.id}`,
      category: 'emergency',
      title: `Active SOS (${er.status.replace(/_/g, ' ')}) · ${er.city}`,
      detail: `Target ED: ${er.targetHospitalName}`,
      timestamp: er.createdAt,
    });
  }

  for (const ann of store.announcements.slice(0, 3)) {
    notifications.push({
      id: `notif-ann-${ann.id}`,
      category: 'announcement',
      title: ann.title,
      detail: ann.body,
      timestamp: ann.createdAt,
    });
  }

  res.json({ notifications });
});

// Mount modular domain routers for all 28 dashboards
apiRouter.use(clinicalOpsRouter);
apiRouter.use(supplyDiagnosticsRouter);
apiRouter.use(servicesDomainRouter);
apiRouter.use(aiVisionAnalyticsRouter);


