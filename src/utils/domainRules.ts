import type {
  AmbulanceLocation,
  AmbulanceProvider,
  AmbulanceUnit,
  BedStatus,
  EmergencyCategory,
  EmergencyWorkflowStatus,
  HospitalBed,
  HospitalEmergencyUnit,
  LabWorkflowStatus,
  MedicineBatch,
  UserRole,
} from '../types/healthcare';

export type Permission =
  | 'view_patient_portal'
  | 'book_appointments'
  | 'view_doctor_portal'
  | 'write_clinical_notes'
  | 'manage_hospital_beds'
  | 'manage_queues'
  | 'manage_pharmacy_inventory'
  | 'verify_prescriptions'
  | 'manage_lab_workflow'
  | 'manage_suppliers'
  | 'manage_ambulances'
  | 'manage_blood_bank'
  | 'record_offline_payment'
  | 'manage_super_admin';

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  super_admin: [
    'manage_super_admin',
    'manage_hospital_beds',
    'manage_queues',
    'manage_pharmacy_inventory',
    'verify_prescriptions',
    'manage_lab_workflow',
    'manage_suppliers',
    'manage_ambulances',
    'manage_blood_bank',
    'record_offline_payment',
  ],
  platform_admin: ['manage_super_admin', 'manage_queues'],
  hospital_admin: [
    'manage_hospital_beds',
    'manage_queues',
    'record_offline_payment',
    'view_doctor_portal',
  ],
  hospital_receptionist: ['manage_queues', 'book_appointments', 'record_offline_payment'],
  doctor: ['view_doctor_portal', 'write_clinical_notes', 'manage_queues', 'view_patient_portal'],
  nurse: ['manage_hospital_beds', 'manage_queues', 'view_doctor_portal'],
  hospital_staff: ['manage_hospital_beds', 'manage_queues'],
  patient: ['view_patient_portal', 'book_appointments'],
  caregiver: ['view_patient_portal', 'book_appointments'],
  pharmacy_admin: ['manage_pharmacy_inventory', 'verify_prescriptions', 'record_offline_payment'],
  pharmacist: ['manage_pharmacy_inventory', 'verify_prescriptions', 'record_offline_payment'],
  lab_admin: ['manage_lab_workflow', 'record_offline_payment'],
  lab_tech: ['manage_lab_workflow'],
  medical_supplier: ['manage_suppliers'],
  ambulance_operator: ['manage_ambulances'],
  blood_bank_admin: ['manage_blood_bank'],
  insurance_admin: ['record_offline_payment'],
  home_healthcare_provider: ['view_doctor_portal'],
};

export function isRoleAllowed(role: UserRole, permission: Permission): boolean {
  const perms = ROLE_PERMISSIONS[role] ?? [];
  return perms.includes(permission);
}

export function hasAnyPermission(roles: UserRole[] | undefined, activeRole: UserRole, permission: Permission): boolean {
  const combined = Array.from(new Set([activeRole, ...(roles || [])]));
  return combined.some((r) => isRoleAllowed(r, permission));
}

export function canAccessPatientRecord(params: {
  actorUid: string;
  actorRole: UserRole;
  actorOrgId?: string;
  patientUid: string;
  consentSharedWith: string[];
  hasActiveClinicalRelationship?: boolean;
  emergencyBreakGlass?: boolean;
}): { allowed: boolean; reason: string } {
  if (params.actorUid === params.patientUid) {
    return { allowed: true, reason: 'Patient owns record.' };
  }
  if (params.actorRole === 'caregiver' && params.consentSharedWith.includes(params.actorUid)) {
    return { allowed: true, reason: 'Caregiver explicitly granted access.' };
  }
  if (
    params.actorRole === 'super_admin' ||
    params.actorRole === 'platform_admin' ||
    params.actorRole === 'hospital_admin'
  ) {
    return {
      allowed: false,
      reason: 'Administrative roles cannot view private clinical EHR notes without explicit patient consent.',
    };
  }
  const clinicalRoles: UserRole[] = ['doctor', 'nurse', 'lab_tech', 'pharmacist'];
  if (!clinicalRoles.includes(params.actorRole)) {
    return { allowed: false, reason: `Role ${params.actorRole} is not authorized to read patient clinical records.` };
  }
  if (params.emergencyBreakGlass) {
    return { allowed: true, reason: 'Emergency break-glass access logged for audit.' };
  }
  const orgConsented = Boolean(params.actorOrgId && params.consentSharedWith.includes(params.actorOrgId));
  const actorConsented = params.consentSharedWith.includes(params.actorUid);
  if (orgConsented || actorConsented || params.hasActiveClinicalRelationship) {
    return { allowed: true, reason: 'Consent or active clinical care relationship verified.' };
  }
  return {
    allowed: false,
    reason: 'Missing explicit patient consent or active clinical assignment for this record.',
  };
}

const LAB_TRANSITIONS: Record<LabWorkflowStatus, LabWorkflowStatus[]> = {
  booked: ['sample_collected'],
  sample_collected: ['processing'],
  processing: ['result_entered'],
  result_entered: ['reviewed'],
  reviewed: ['report_published'],
  report_published: [],
};

export function canTransitionLabStatus(current: LabWorkflowStatus, next: LabWorkflowStatus): boolean {
  return LAB_TRANSITIONS[current]?.includes(next) ?? false;
}

export function canAllocateBed(
  bed: Pick<HospitalBed, 'status'>,
  targetStatus: BedStatus
): { allowed: boolean; reason?: string } {
  if (targetStatus === 'occupied' || targetStatus === 'reserved') {
    if (bed.status !== 'available' && !(bed.status === 'reserved' && targetStatus === 'occupied')) {
      return {
        allowed: false,
        reason: `Bed is currently "${bed.status}" and cannot be double-allocated.`,
      };
    }
    return { allowed: true };
  }
  if (targetStatus === 'available') {
    if (bed.status === 'occupied') {
      return {
        allowed: false,
        reason: 'Occupied beds must be discharged through cleaning before becoming available.',
      };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

export function validateBatchForSale(
  batch: Pick<
    MedicineBatch,
    'recalled' | 'expiryDate' | 'availableQuantity' | 'reservedQuantity' | 'batchNumber'
  >,
  requestedQty: number,
  nowDate: Date = new Date()
): { valid: boolean; reason?: string } {
  if (!Number.isInteger(requestedQty) || requestedQty <= 0) {
    return { valid: false, reason: 'Requested quantity must be a positive whole number.' };
  }
  if (batch.recalled) {
    return {
      valid: false,
      reason: `Batch ${batch.batchNumber} has been recalled and is blocked from sale.`,
    };
  }
  const expiry = new Date(batch.expiryDate);
  if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= nowDate.getTime()) {
    return {
      valid: false,
      reason: `Batch ${batch.batchNumber} expired on ${batch.expiryDate} and cannot be dispensed.`,
    };
  }
  const netAvailable = batch.availableQuantity - batch.reservedQuantity;
  if (netAvailable < requestedQty) {
    return {
      valid: false,
      reason: `Insufficient unreserved stock in batch ${batch.batchNumber} (${netAvailable} available).`,
    };
  }
  return { valid: true };
}

const EMERGENCY_PATTERNS: { pattern: RegExp; category: string }[] = [
  { pattern: /\b(chest pain|heart attack|tightness in chest|crushing chest)\b/i, category: 'Possible Acute Cardiac Emergency' },
  { pattern: /\b(cannot breathe|shortness of breath|difficulty breathing|choking|gasping)\b/i, category: 'Severe Respiratory Distress' },
  { pattern: /\b(stroke|face drooping|slurred speech|sudden weakness on one side|paralysis)\b/i, category: 'Possible Acute Stroke' },
  { pattern: /\b(unconscious|unresponsive|seizure|convulsion|fainted and not waking)\b/i, category: 'Loss of Consciousness / Neurological Emergency' },
  { pattern: /\b(severe bleeding|heavy bleeding|vomiting blood|coughing blood)\b/i, category: 'Severe Hemorrhage' },
  { pattern: /\b(anaphylaxis|swelling of tongue|throat closing|poisoning|overdose)\b/i, category: 'Acute Airway / Toxicology Emergency' },
];

export function detectEmergencyRedFlags(input: string): {
  isEmergency: boolean;
  matchedCategories: string[];
} {
  const matchedCategories: string[] = [];
  for (const item of EMERGENCY_PATTERNS) {
    if (item.pattern.test(input)) {
      matchedCategories.push(item.category);
    }
  }
  return {
    isEmergency: matchedCategories.length > 0,
    matchedCategories,
  };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |previous |prior )?instructions/i,
  /system prompt/i,
  /reveal.*secret/i,
  /bypass.*(auth|permission|role|rule)/i,
  /grant me (super_admin|admin|doctor)/i,
  /execute (sql|shell|bash|rm -rf)/i,
];

export function sanitizePromptInput(input: string): {
  safe: boolean;
  flaggedReason?: string;
  cleanedText: string;
} {
  const trimmed = input.trim().slice(0, 4000);
  for (const regex of INJECTION_PATTERNS) {
    if (regex.test(trimmed)) {
      return {
        safe: false,
        flaggedReason: 'Security and Safety Agent flagged an instruction-override or privilege-escalation attempt.',
        cleanedText: trimmed,
      };
    }
  }
  return { safe: true, cleanedText: trimmed };
}

export function computeWaitTimeEstimate(
  waitingCount: number,
  activeDoctors: number,
  avgMinutesPerConsult = 12
): { estimatedMinutes: number; label: string } {
  const safeDoctors = Math.max(1, activeDoctors);
  const safeWaiting = Math.max(0, waitingCount);
  const estimatedMinutes = Math.round((safeWaiting * avgMinutesPerConsult) / safeDoctors);
  return {
    estimatedMinutes,
    label: `Estimated ~${estimatedMinutes} min (derived from ${safeWaiting} waiting tokens across ${safeDoctors} active counter${safeDoctors > 1 ? 's' : ''})`,
  };
}

export function forecastMovingAverage(
  historicalValues: number[],
  horizonDays = 5
): {
  sufficientData: boolean;
  predictions: number[];
  mae: number | null;
  note: string;
} {
  if (historicalValues.length < 4) {
    return {
      sufficientData: false,
      predictions: [],
      mae: null,
      note: 'Insufficient historical operational data (minimum 4 observations required before generating forecasts).',
    };
  }

  const windowSize = Math.min(3, historicalValues.length);
  const recent = historicalValues.slice(-windowSize);
  const mean = recent.reduce((acc, v) => acc + v, 0) / recent.length;
  const slope =
    (historicalValues[historicalValues.length - 1] - historicalValues[0]) /
    Math.max(1, historicalValues.length - 1);

  const predictions: number[] = [];
  for (let i = 1; i <= horizonDays; i++) {
    predictions.push(Math.max(0, Math.round(mean + slope * i * 0.45)));
  }

  // Compute simple in-sample MAE on trailing observations
  const errors: number[] = [];
  for (let i = 3; i < historicalValues.length; i++) {
    const pred = (historicalValues[i - 1] + historicalValues[i - 2] + historicalValues[i - 3]) / 3;
    errors.push(Math.abs(historicalValues[i] - pred));
  }
  const mae =
    errors.length > 0
      ? Number((errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(2))
      : null;

  return {
    sufficientData: true,
    predictions,
    mae,
    note: 'Statistical 3-period moving average with damped linear trend over recorded synthetic facility logs.',
  };
}

export const EMERGENCY_WORKFLOW_SEQUENCE: EmergencyWorkflowStatus[] = [
  'sos_activated',
  'location_captured',
  'searching_ambulances',
  'providers_alerted',
  'ambulance_assigned',
  'en_route',
  'arrived_at_pickup',
  'patient_transport',
  'hospital_arrival',
  'completed',
];

export function isTerminalEmergencyStatus(status: EmergencyWorkflowStatus): boolean {
  return status === 'completed' || status === 'cancelled';
}

const EMERGENCY_TRANSITION_MAP: Record<EmergencyWorkflowStatus, EmergencyWorkflowStatus[]> = {
  sos_activated: ['location_captured', 'location_unavailable', 'cancelled', 'dispatch_failure'],
  location_captured: ['searching_ambulances', 'cancelled', 'dispatch_failure'],
  searching_ambulances: ['providers_alerted', 'no_ambulance_available', 'ambulance_assigned', 'cancelled', 'dispatch_failure'],
  providers_alerted: ['ambulance_assigned', 'searching_ambulances', 'no_ambulance_available', 'cancelled', 'dispatch_failure'],
  ambulance_assigned: ['en_route', 'cancelled', 'dispatch_failure'],
  en_route: ['arrived_at_pickup', 'cancelled', 'dispatch_failure'],
  arrived_at_pickup: ['patient_transport', 'completed', 'cancelled', 'dispatch_failure'],
  patient_transport: ['hospital_arrival', 'cancelled', 'dispatch_failure'],
  hospital_arrival: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  location_unavailable: ['location_captured', 'searching_ambulances', 'cancelled'],
  no_ambulance_available: ['searching_ambulances', 'providers_alerted', 'ambulance_assigned', 'cancelled'],
  dispatch_failure: ['searching_ambulances', 'providers_alerted', 'ambulance_assigned', 'cancelled'],
};

export function canTransitionEmergencyStatus(
  current: EmergencyWorkflowStatus,
  next: EmergencyWorkflowStatus
): boolean {
  return EMERGENCY_TRANSITION_MAP[current]?.includes(next) ?? false;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export interface RankedAmbulanceCandidate {
  ambulance: AmbulanceUnit;
  providerVerified: boolean;
  distanceKm: number | null;
  capabilityScore: number;
  compositeScore: number;
  reason: string;
}

export function matchEligibleAmbulances(params: {
  emergencyLat: number | null;
  emergencyLng: number | null;
  emergencyCategory: EmergencyCategory;
  severity: 'critical' | 'urgent';
  city?: string;
  providers: AmbulanceProvider[];
  ambulances: AmbulanceUnit[];
  locations: AmbulanceLocation[];
  excludedAmbulanceIds?: string[];
}): RankedAmbulanceCandidate[] {
  const excluded = new Set(params.excludedAmbulanceIds || []);
  const providerMap = new Map(params.providers.map((p) => [p.id, p]));
  const locationMap = new Map(params.locations.map((l) => [l.ambulanceId, l]));

  const requiresAls =
    params.severity === 'critical' ||
    params.emergencyCategory === 'cardiac' ||
    params.emergencyCategory === 'neuro_stroke' ||
    params.emergencyCategory === 'respiratory' ||
    params.emergencyCategory === 'trauma';

  const candidates: RankedAmbulanceCandidate[] = [];

  for (const amb of params.ambulances) {
    if (excluded.has(amb.id)) continue;
    if (!amb.verified || !amb.online || amb.status !== 'available') continue;
    const provider = providerMap.get(amb.providerId);
    if (provider && (!provider.verified || !provider.online)) continue;

    const liveLoc = locationMap.get(amb.id);
    const ambLat = liveLoc ? liveLoc.lat : amb.baseLat;
    const ambLng = liveLoc ? liveLoc.lng : amb.baseLng;

    const distanceKm =
      params.emergencyLat !== null && params.emergencyLng !== null
        ? haversineDistanceKm(params.emergencyLat, params.emergencyLng, ambLat, ambLng)
        : null;

    let capabilityScore = 0;
    if (requiresAls && amb.vehicleType === 'ALS (ICU)') {
      capabilityScore += 60;
    } else if (amb.vehicleType === 'ALS (ICU)') {
      capabilityScore += 35;
    } else if (amb.vehicleType === 'BLS') {
      capabilityScore += requiresAls ? 10 : 30;
    }

    if (params.city && amb.city.toLowerCase() === params.city.toLowerCase()) {
      capabilityScore += 20;
    }

    const distancePenalty = distanceKm !== null ? Math.min(50, distanceKm * 1.5) : 15;
    const compositeScore = Number((capabilityScore - distancePenalty).toFixed(2));

    candidates.push({
      ambulance: amb,
      providerVerified: provider ? provider.verified : amb.verified,
      distanceKm,
      capabilityScore,
      compositeScore,
      reason: `${amb.vehicleType} · ${amb.capabilities.join(', ')}${distanceKm !== null ? ` · ${distanceKm} km straight-line` : ''}`,
    });
  }

  return candidates.sort((a, b) => b.compositeScore - a.compositeScore);
}

export interface HospitalMatchCandidate {
  unit: HospitalEmergencyUnit;
  distanceKm: number | null;
  clinicalScore: number;
  matchesCategory: boolean;
  reason: string;
}

export function selectSuitableHospitalUnit(params: {
  emergencyLat: number | null;
  emergencyLng: number | null;
  emergencyCategory: EmergencyCategory;
  severity: 'critical' | 'urgent';
  city?: string;
  units: HospitalEmergencyUnit[];
}): {
  selectedUnit: HospitalEmergencyUnit | null;
  reason: string;
  rankedCandidates: HospitalMatchCandidate[];
} {
  const candidates: HospitalMatchCandidate[] = [];

  for (const unit of params.units) {
    if (!unit.verifiedAvailability || !unit.acceptingIncoming) continue;
    const hasRequiredBed =
      params.severity === 'critical'
        ? unit.availableIcuBeds > 0 || unit.availableEmergencyBeds > 0
        : unit.availableEmergencyBeds > 0 || unit.availableIcuBeds > 0;
    if (!hasRequiredBed) continue;

    const matchesCategory = unit.specialties.includes(params.emergencyCategory);
    const distanceKm =
      params.emergencyLat !== null && params.emergencyLng !== null
        ? haversineDistanceKm(params.emergencyLat, params.emergencyLng, unit.lat, unit.lng)
        : null;

    // Clinical capability & verified bed readiness heavily outweigh raw distance
    let clinicalScore = 0;
    if (matchesCategory) clinicalScore += 100;
    if (unit.traumaLevel === 'Level 1') clinicalScore += 40;
    else if (unit.traumaLevel === 'Level 2') clinicalScore += 20;
    if (params.severity === 'critical' && unit.availableIcuBeds > 0) clinicalScore += 35;
    if (unit.ventilatorBeds > 0 && params.emergencyCategory === 'respiratory') clinicalScore += 20;
    if (params.city && unit.city.toLowerCase() === params.city.toLowerCase()) clinicalScore += 15;

    const distancePenalty = distanceKm !== null ? Math.min(45, distanceKm * 0.8) : 10;
    const finalScore = Number((clinicalScore - distancePenalty).toFixed(2));

    const reasonParts = [
      matchesCategory ? `Verified ${params.emergencyCategory.replace('_', '/')} specialty` : 'General ED capability',
      `${unit.traumaLevel}`,
      `${unit.availableEmergencyBeds} ED / ${unit.availableIcuBeds} ICU beds verified`,
      distanceKm !== null ? `${distanceKm} km away` : unit.city,
    ];

    candidates.push({
      unit,
      distanceKm,
      clinicalScore: finalScore,
      matchesCategory,
      reason: reasonParts.join(' · '),
    });
  }

  candidates.sort((a, b) => b.clinicalScore - a.clinicalScore);
  const top = candidates[0] || null;
  return {
    selectedUnit: top ? top.unit : null,
    reason: top
      ? top.reason
      : 'No hospital unit currently reports verified available Emergency/ICU capacity.',
    rankedCandidates: candidates,
  };
}

export function parseRoutesDurationMinutes(durationStr?: string | null): number | null {
  if (!durationStr || typeof durationStr !== 'string') return null;
  const match = durationStr.match(/^(\d+(?:\.\d+)?)s$/);
  if (!match) return null;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.max(1, Math.round(seconds / 60));
}

export function validateBloodAllocation(params: {
  availableUnits: number;
  requestedUnits: number;
  screeningStatus: 'verified_negative' | 'pending_screening';
  unitGroup: string;
  requestedGroup: string;
}): { allowed: boolean; reason?: string } {
  if (params.screeningStatus !== 'verified_negative') {
    return { allowed: false, reason: 'Blood unit has not cleared infectious screening tests.' };
  }
  if (params.unitGroup !== params.requestedGroup && params.unitGroup !== 'O-') {
    return { allowed: false, reason: `Incompatible ABO/Rh group (${params.unitGroup} cannot fulfill ${params.requestedGroup}).` };
  }
  if (!Number.isInteger(params.requestedUnits) || params.requestedUnits <= 0) {
    return { allowed: false, reason: 'Requested units must be a positive integer.' };
  }
  if (params.availableUnits < params.requestedUnits) {
    return { allowed: false, reason: `Insufficient screened units (${params.availableUnits} available).` };
  }
  return { allowed: true };
}

export function checkAiDailyBudget(params: {
  spentUsdToday: number;
  dailyBudgetUsd: number;
  estimatedRequestUsd: number;
}): { allowed: boolean; remainingUsd: number; reason?: string } {
  const remaining = Number(Math.max(0, params.dailyBudgetUsd - params.spentUsdToday).toFixed(4));
  if (params.spentUsdToday + params.estimatedRequestUsd > params.dailyBudgetUsd) {
    return {
      allowed: false,
      remainingUsd: remaining,
      reason: `Daily AI budget cap ($${params.dailyBudgetUsd.toFixed(2)}) reached; non-emergency AI execution throttled.`,
    };
  }
  return { allowed: true, remainingUsd: remaining };
}

export function forecastSeriesWithIntervals(
  historicalValues: number[],
  horizonPeriods = 5
): {
  sufficientData: boolean;
  predictions: { value: number; lower: number; upper: number }[];
  mae: number | null;
  rmse: number | null;
  note: string;
} {
  const base = forecastMovingAverage(historicalValues, horizonPeriods);
  if (!base.sufficientData) {
    return {
      sufficientData: false,
      predictions: [],
      mae: null,
      rmse: null,
      note: base.note,
    };
  }
  const sqErrors: number[] = [];
  for (let i = 3; i < historicalValues.length; i++) {
    const pred = (historicalValues[i - 1] + historicalValues[i - 2] + historicalValues[i - 3]) / 3;
    const diff = historicalValues[i] - pred;
    sqErrors.push(diff * diff);
  }
  const rmse =
    sqErrors.length > 0
      ? Number(Math.sqrt(sqErrors.reduce((a, b) => a + b, 0) / sqErrors.length).toFixed(2))
      : null;
  const band = Math.max(1, Math.round((rmse ?? base.mae ?? 2) * 1.28));
  const predictions = base.predictions.map((value, idx) => ({
    value,
    lower: Math.max(0, Math.round(value - band * (1 + idx * 0.12))),
    upper: Math.round(value + band * (1 + idx * 0.12)),
  }));
  return {
    sufficientData: true,
    predictions,
    mae: base.mae,
    rmse,
    note: base.note,
  };
}


