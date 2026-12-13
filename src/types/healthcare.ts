export type UserRole =
  | 'super_admin'
  | 'platform_admin'
  | 'hospital_admin'
  | 'hospital_receptionist'
  | 'doctor'
  | 'nurse'
  | 'hospital_staff'
  | 'patient'
  | 'caregiver'
  | 'pharmacy_admin'
  | 'pharmacist'
  | 'lab_admin'
  | 'lab_tech'
  | 'medical_supplier'
  | 'ambulance_operator'
  | 'blood_bank_admin'
  | 'insurance_admin'
  | 'home_healthcare_provider';

export const ALL_USER_ROLES: { role: UserRole; label: string; group: 'Administration' | 'Clinical' | 'Patient & Family' | 'Retail & Lab' | 'Emergency & Services' }[] = [
  { role: 'patient', label: 'Patient', group: 'Patient & Family' },
  { role: 'caregiver', label: 'Caregiver', group: 'Patient & Family' },
  { role: 'doctor', label: 'Doctor', group: 'Clinical' },
  { role: 'nurse', label: 'Nurse', group: 'Clinical' },
  { role: 'hospital_admin', label: 'Hospital Administrator', group: 'Clinical' },
  { role: 'hospital_receptionist', label: 'Hospital Receptionist', group: 'Clinical' },
  { role: 'hospital_staff', label: 'Hospital Staff', group: 'Clinical' },
  { role: 'pharmacy_admin', label: 'Pharmacy Administrator', group: 'Retail & Lab' },
  { role: 'pharmacist', label: 'Pharmacist', group: 'Retail & Lab' },
  { role: 'lab_admin', label: 'Laboratory Administrator', group: 'Retail & Lab' },
  { role: 'lab_tech', label: 'Laboratory Technician', group: 'Retail & Lab' },
  { role: 'medical_supplier', label: 'Medical Supplier', group: 'Retail & Lab' },
  { role: 'ambulance_operator', label: 'Ambulance Operator', group: 'Emergency & Services' },
  { role: 'blood_bank_admin', label: 'Blood Bank Administrator', group: 'Emergency & Services' },
  { role: 'insurance_admin', label: 'Insurance Administrator', group: 'Emergency & Services' },
  { role: 'home_healthcare_provider', label: 'Home Healthcare Provider', group: 'Emergency & Services' },
  { role: 'platform_admin', label: 'Platform Administrator', group: 'Administration' },
  { role: 'super_admin', label: 'Super Administrator', group: 'Administration' },
];

export type AccountStatus = 'active' | 'pending_verification' | 'suspended' | 'deactivated';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  roles?: UserRole[];
  organizationId?: string;
  status: AccountStatus;
  city: string;
  pinCode: string;
  isDemoSynthetic?: boolean;
}

export interface ProviderApplication {
  id: string;
  applicantUid: string;
  applicantName: string;
  requestedRole: UserRole;
  organizationName: string;
  registrationNumber: string;
  city: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedBy?: string;
}

export interface Hospital {
  id: string;
  name: string;
  city: string;
  state: string;
  pinCode: string;
  type: 'Multi-Specialty' | 'Tertiary Care' | 'Community Health' | 'Specialty Clinic';
  emergencyAvailable: boolean;
  verified: boolean;
  branches: string[];
  departments: string[];
  phone: string;
  abdmHfrStatus: 'awaiting_credentials';
  isDemoSynthetic: boolean;
}

export interface Doctor {
  id: string;
  name: string;
  specialty: string;
  qualification: string;
  hospitalId: string;
  hospitalName: string;
  city: string;
  experienceYears: number;
  consultationFeeInr: number;
  availableSlots: string[];
  telemedicineEnabled: boolean;
  languages: string[];
  verified: boolean;
  isDemoSynthetic: boolean;
}

export type AppointmentStatus = 'booked' | 'checked_in' | 'in_consultation' | 'completed' | 'cancelled';

export interface Appointment {
  id: string;
  patientUid: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  hospitalId: string;
  hospitalName: string;
  slot: string;
  consultationType: 'opd' | 'telemedicine' | 'follow_up';
  status: AppointmentStatus;
  reason: string;
  tokenNumber?: string;
  createdAt: string;
}

export type QueueDepartment = 'Registration' | 'OPD Consultation' | 'Diagnostics' | 'Pharmacy' | 'Billing' | 'Emergency';
export type QueueStatus = 'waiting' | 'called' | 'in_service' | 'completed' | 'missed' | 'cancelled';

export interface QueueToken {
  id: string;
  ownerUid: string;
  patientName: string;
  hospitalId: string;
  hospitalName: string;
  department: QueueDepartment;
  tokenNumber: string;
  priority: 'standard' | 'senior' | 'urgent_clinical';
  status: QueueStatus;
  counterName: string;
  createdAt: string;
}

export type WardType = 'general' | 'private' | 'icu' | 'emergency';
export type BedStatus = 'available' | 'occupied' | 'reserved' | 'cleaning' | 'maintenance';

export interface HospitalBed {
  id: string;
  hospitalId: string;
  wardName: string;
  bedCode: string;
  wardType: WardType;
  status: BedStatus;
  patientName?: string;
  patientUid?: string;
  admittedAt?: string;
  dailyRateInr: number;
  version: number;
}

export interface SurgerySchedule {
  id: string;
  hospitalId: string;
  theatreName: string;
  procedureName: string;
  patientName: string;
  surgeonName: string;
  anesthetistName: string;
  scheduledTime: string;
  checklistCompleted: boolean;
  status: 'scheduled' | 'in_progress' | 'completed';
}

export interface NursingTask {
  id: string;
  wardName: string;
  bedCode: string;
  patientName: string;
  taskTitle: string;
  assignedNurse: string;
  dueTime: string;
  completed: boolean;
}

export interface HousekeepingTask {
  id: string;
  areaName: string;
  taskType: 'room_cleaning' | 'bed_sanitization' | 'bio_waste' | 'equipment_maintenance';
  assignedStaff: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface Medicine {
  id: string;
  name: string;
  genericName: string;
  manufacturer: string;
  category: string;
  requiresPrescription: boolean;
  unitLabel: string;
}

export interface MedicineBatch {
  id: string;
  pharmacyId: string;
  pharmacyName: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  qrCodeValue: string;
  mfgDate: string;
  expiryDate: string;
  supplierName: string;
  purchasePriceInr: number;
  sellingPriceInr: number;
  availableQuantity: number;
  reservedQuantity: number;
  lowStockThreshold: number;
  recalled: boolean;
}

export interface Pharmacy {
  id: string;
  name: string;
  city: string;
  pinCode: string;
  operatingHours: string;
  distanceKm: number;
  deliveryAvailable: boolean;
  verified: boolean;
}

export interface PharmacyOrder {
  id: string;
  patientUid: string;
  patientName: string;
  pharmacyId: string;
  pharmacyName: string;
  batchId: string;
  medicineName: string;
  quantity: number;
  totalInr: number;
  requiresPrescription: boolean;
  pharmacistVerified: boolean;
  prescriptionRef?: string;
  status: 'pending_verification' | 'confirmed' | 'ready_for_pickup' | 'delivered' | 'cancelled' | 'rejected';
  paymentMethod: 'pay_at_pharmacy' | 'cash_on_delivery';
  createdAt: string;
}

export interface PurchaseRequest {
  id: string;
  requesterOrg: string;
  supplierName: string;
  itemName: string;
  quantity: number;
  estimatedTotalInr: number;
  status: 'requested' | 'quoted' | 'ordered' | 'dispatched' | 'received_confirmed';
  createdAt: string;
}

export type LabWorkflowStatus =
  | 'booked'
  | 'sample_collected'
  | 'processing'
  | 'result_entered'
  | 'reviewed'
  | 'report_published';

export interface DiagnosticTest {
  id: string;
  labId: string;
  labName: string;
  name: string;
  category: string;
  priceInr: number;
  turnaroundHours: number;
  homeCollectionAvailable: boolean;
  sampleType: string;
}

export interface LabBooking {
  id: string;
  patientUid: string;
  patientName: string;
  labId: string;
  labName: string;
  testId: string;
  testName: string;
  sampleBarcode: string;
  homeCollection: boolean;
  status: LabWorkflowStatus;
  resultSummary?: string;
  reportVersion: number;
  publishedAt?: string;
  createdAt: string;
}

export interface MedicalRecord {
  id: string;
  patientUid: string;
  recordType: 'consultation' | 'prescription' | 'lab_report' | 'vaccination' | 'discharge_summary' | 'medical_image';
  title: string;
  summary: string;
  clinicianName: string;
  verifiedByClinician: boolean;
  date: string;
  consentSharedWith: string[];
}

export interface FamilyMember {
  id: string;
  ownerUid: string;
  name: string;
  relation: string;
  age: number;
  bloodGroup: string;
  caregiverAccessGranted: boolean;
}

export type EmergencyWorkflowStatus =
  | 'sos_activated'
  | 'location_captured'
  | 'searching_ambulances'
  | 'providers_alerted'
  | 'ambulance_assigned'
  | 'en_route'
  | 'arrived_at_pickup'
  | 'patient_transport'
  | 'hospital_arrival'
  | 'completed'
  | 'cancelled'
  | 'location_unavailable'
  | 'dispatch_failure'
  | 'no_ambulance_available';

export type EmergencyCategory =
  | 'cardiac'
  | 'trauma'
  | 'neuro_stroke'
  | 'respiratory'
  | 'obstetric'
  | 'general_emergency';

export type RoutesApiStatus = 'ok' | 'unavailable' | 'quota_exceeded' | 'unconfigured' | 'pending';

export interface EmergencyRequest {
  id: string;
  idempotencyKey?: string;
  requesterUid: string;
  isUnregisteredUser?: boolean;
  requestedFor: 'self' | 'other';
  patientName: string;
  relationshipNote?: string;
  contactPhone?: string;
  emergencyCategory: EmergencyCategory;
  severity: 'critical' | 'urgent';
  city: string;
  locationNote: string;
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  locationSource: 'gps' | 'manual';
  locationAvailable: boolean;
  status: EmergencyWorkflowStatus;
  ambulanceId?: string;
  providerId?: string;
  driverId?: string;
  driverName?: string;
  assignedCallSign?: string;
  targetHospitalId?: string;
  targetHospitalName: string;
  hospitalSelectionReason?: string;
  hospitalAcknowledged?: boolean;
  hospitalAckBy?: string;
  hospitalAckAt?: string;
  etaMinutes?: number | null;
  distanceMeters?: number | null;
  routesApiStatus?: RoutesApiStatus;
  routeEncodedPolyline?: string;
  shareToken: string;
  trackingSecret?: string;
  shareExpiresAt: string;
  locationSharingActive: boolean;
  notifyContactsAuthorized?: boolean;
  cancelReason?: string;
  graceExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface AmbulanceProvider {
  id: string;
  name: string;
  city: string;
  registrationNumber: string;
  verified: boolean;
  online: boolean;
  dispatchPhone: string;
  isDemoSynthetic: boolean;
}

export interface AmbulanceUnit {
  id: string;
  providerId: string;
  callSign: string;
  providerName: string;
  city: string;
  vehicleType: 'ALS (ICU)' | 'BLS' | 'Patient Transport';
  capabilities: string[];
  equipmentSummary: string;
  driverId: string;
  driverName: string;
  driverPhone?: string;
  verified: boolean;
  online: boolean;
  status: 'available' | 'alerted' | 'assigned' | 'en_route' | 'offline';
  baseLat: number;
  baseLng: number;
  isDemoSynthetic?: boolean;
}

export interface AmbulanceDriver {
  id: string;
  providerId: string;
  ambulanceId: string;
  name: string;
  licenseNumber: string;
  phone: string;
  onDuty: boolean;
  verified: boolean;
  isDemoSynthetic: boolean;
}

export interface AmbulanceLocation {
  id: string;
  ambulanceId: string;
  requestId?: string | null;
  lat: number;
  lng: number;
  accuracyMeters: number;
  headingDeg?: number;
  speedKmh?: number;
  sharingActive: boolean;
  updatedAt: string;
}

export interface DispatchAttempt {
  id: string;
  requestId: string;
  ambulanceId: string;
  providerId: string;
  callSign: string;
  vehicleType: 'ALS (ICU)' | 'BLS' | 'Patient Transport';
  driverName: string;
  priorityRank: number;
  distanceKm: number | null;
  estimatedMinutes: number | null;
  routesApiStatus: RoutesApiStatus;
  status: 'alerted' | 'accepted' | 'declined' | 'timed_out' | 'superseded' | 'escalated';
  declineReason?: string;
  alertedAt: string;
  respondedAt?: string;
}

export interface AmbulanceAssignment {
  id: string;
  requestId: string;
  ambulanceId: string;
  providerId: string;
  driverId: string;
  driverName: string;
  callSign: string;
  assignedBy: 'auto_operator_accept' | 'control_room_manual';
  assignedAt: string;
  lockToken: string;
}

export interface AmbulanceTrip {
  id: string;
  requestId: string;
  ambulanceId: string;
  driverId: string;
  pickupLocationNote: string;
  pickupLat: number | null;
  pickupLng: number | null;
  hospitalId: string;
  hospitalName: string;
  hospitalLat: number;
  hospitalLng: number;
  stage: 'assigned' | 'en_route' | 'arrived_at_pickup' | 'patient_transport' | 'hospital_arrival' | 'completed' | 'cancelled';
  startedAt: string;
  arrivedPickupAt?: string;
  transportStartedAt?: string;
  hospitalArrivedAt?: string;
  completedAt?: string;
}

export interface EmergencyContact {
  id: string;
  ownerUid: string;
  name: string;
  relation: string;
  phone: string;
  notifyOnSos: boolean;
  preferredChannel: 'sms_and_push' | 'push' | 'sms';
  authorizedForEmergencyShare: boolean;
}

export interface HospitalEmergencyUnit {
  id: string;
  hospitalId: string;
  hospitalName: string;
  city: string;
  lat: number;
  lng: number;
  traumaLevel: 'Level 1' | 'Level 2' | 'Stabilization';
  specialties: EmergencyCategory[];
  availableEmergencyBeds: number;
  availableIcuBeds: number;
  ventilatorBeds: number;
  verifiedAvailability: boolean;
  acceptingIncoming: boolean;
  lastAckAt?: string;
  updatedAt: string;
  isDemoSynthetic: boolean;
}

export interface EmergencyNotification {
  id: string;
  requestId: string;
  recipientType: 'ambulance_operator' | 'hospital_ed' | 'emergency_contact' | 'control_room';
  recipientLabel: string;
  channel: 'in_app_audio' | 'push' | 'sms_webhook';
  deliveryStatus: 'sent' | 'acknowledged' | 'queued' | 'skipped_unconfigured' | 'failed';
  messageSummary: string;
  shareUrl?: string;
  createdAt: string;
}

export interface EmergencyAuditLog {
  id: string;
  requestId: string;
  actorUid: string;
  actorRole: string;
  eventType: string;
  detail: string;
  timestamp: string;
}

export interface RouteEstimateResult {
  routesApiStatus: RoutesApiStatus;
  etaMinutes: number | null;
  distanceMeters: number | null;
  encodedPolyline?: string;
  haversineDistanceKm: number | null;
  quotaExceeded: boolean;
  message: string;
}

export interface BloodBank {
  id: string;
  name: string;
  city: string;
  verified: boolean;
  inventory: Record<'A+' | 'A-' | 'B+' | 'B-' | 'O+' | 'O-' | 'AB+' | 'AB-', number>;
}

export interface OfflineInvoice {
  id: string;
  patientUid: string;
  patientName: string;
  facilityName: string;
  category: 'consultation' | 'diagnostic' | 'admission' | 'pharmacy' | 'home_healthcare' | 'equipment_rental';
  description: string;
  amountInr: number;
  discountInr: number;
  paidInr: number;
  status: 'unpaid' | 'partially_paid' | 'paid_offline' | 'cancelled' | 'refund_recorded';
  paymentMode: 'pay_at_hospital' | 'pay_at_pharmacy' | 'pay_at_laboratory' | 'cash_on_delivery' | 'cash_counter';
  receiptNumber?: string;
  confirmedBy?: string;
  createdAt: string;
}

export interface InsurancePolicy {
  id: string;
  patientUid: string;
  providerName: string;
  policyNumber: string;
  coverageLimitInr: number;
  status: 'active_unverified_external' | 'claim_submitted' | 'under_review';
  verificationNote: string;
}

export interface HomeHealthcareServiceBooking {
  id: string;
  patientUid: string;
  serviceType: 'Home Nursing' | 'Physiotherapy' | 'Home Sample Collection' | 'Medical Equipment Rental';
  itemOrVisitName: string;
  providerName: string;
  scheduledDate: string;
  feeInr: number;
  status: 'scheduled' | 'in_progress' | 'completed';
}

export interface VaccinationRecord {
  id: string;
  patientUid: string;
  vaccineName: string;
  doseNumber: string;
  centerName: string;
  administeredDate: string;
  nextDueDate?: string;
  status: 'administered' | 'scheduled';
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actorUid: string;
  actorRole: UserRole;
  action: string;
  resource: string;
  outcome: 'allowed' | 'denied' | 'warning';
}

export interface AIAgentDefinition {
  id: string;
  name: string;
  specialty: string;
  description: string;
  version: string;
  timeoutMs: number;
  allowedTools: string[];
  requiredRoles: UserRole[] | 'all_authenticated';
  enabled: boolean;
}

export interface AIAgentExecutionStep {
  agentId: string;
  agentName: string;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  detail: string;
  durationMs: number;
}

export interface AIStructuredCard {
  type: 'emergency_alert' | 'doctor_list' | 'appointment_draft' | 'medicine_stock' | 'lab_tests' | 'hospital_ops' | 'report_summary' | 'image_submission';
  title: string;
  payload: Record<string, unknown>;
  requiresConfirmation?: boolean;
  confirmationActionId?: string;
}

export type SourceClassification =
  | 'verified_platform_data'
  | 'retrieved_medical_knowledge'
  | 'ai_general_info'
  | 'clinical_imaging_pending_review';

export interface AIChatResponse {
  conversationId: string;
  reply: string;
  sourceClassification: SourceClassification;
  emergencyDetected: boolean;
  agentsExecuted: AIAgentExecutionStep[];
  structuredCards: AIStructuredCard[];
  citations: { title: string; source: string; updatedAt: string }[];
  disclaimer: string;
}

export interface Organization {
  id: string;
  name: string;
  orgType: 'hospital' | 'pharmacy' | 'diagnostic_lab' | 'blood_bank' | 'ambulance_provider' | 'home_care' | 'insurance' | 'platform';
  city: string;
  state: string;
  registrationNumber: string;
  verified: boolean;
  active: boolean;
  isDemoSynthetic: boolean;
}

export interface StaffMember {
  id: string;
  uid?: string;
  organizationId: string;
  name: string;
  role: UserRole;
  department: string;
  shift: 'Morning (07:00-15:00)' | 'Afternoon (14:00-22:00)' | 'Night (22:00-07:00)';
  credentialNumber: string;
  credentialExpiry: string;
  attendanceStatus: 'on_duty' | 'off_duty' | 'on_leave';
  workloadPatients: number;
  basePayInr: number;
}

export interface LeaveRequest {
  id: string;
  staffId: string;
  staffName: string;
  department: string;
  fromDate: string;
  toDate: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface PatientVital {
  id: string;
  patientUid: string;
  patientName: string;
  bedCode?: string;
  bpSystolic: number;
  bpDiastolic: number;
  pulseBpm: number;
  spo2Percent: number;
  tempCelsius: number;
  recordedBy: string;
  recordedAt: string;
  escalationFlag: boolean;
}

export interface MedicationAdministrationRecord {
  id: string;
  patientUid: string;
  patientName: string;
  bedCode: string;
  medicationName: string;
  dose: string;
  scheduledTime: string;
  status: 'due' | 'administered' | 'held';
  administeredBy?: string;
  administeredAt?: string;
}

export interface NursingHandover {
  id: string;
  wardName: string;
  fromShift: string;
  toShift: string;
  nurseName: string;
  criticalNotes: string;
  createdAt: string;
}

export interface OtSterilizationLog {
  id: string;
  theatreName: string;
  cycleNumber: string;
  method: 'Autoclave Steam' | 'Ethylene Oxide' | 'Plasma H2O2';
  completedBy: string;
  verified: boolean;
  completedAt: string;
}

export interface PharmacyGoodsReceipt {
  id: string;
  poId: string;
  pharmacyId: string;
  supplierName: string;
  itemName: string;
  batchNumber: string;
  receivedQty: number;
  damagedQty: number;
  receivedBy: string;
  receivedAt: string;
}

export interface LabQualityControl {
  id: string;
  labId: string;
  analyzerName: string;
  controlLevel: 'Level 1 Normal' | 'Level 2 Abnormal';
  passed: boolean;
  calibrationDue: string;
  checkedBy: string;
  checkedAt: string;
}

export type BloodGroupType = 'A+' | 'A-' | 'B+' | 'B-' | 'O+' | 'O-' | 'AB+' | 'AB-';
export type BloodComponentType = 'Whole Blood' | 'Packed RBC' | 'Platelets' | 'Fresh Frozen Plasma';

export interface BloodComponentUnit {
  id: string;
  bloodBankId: string;
  bloodBankName: string;
  bloodGroup: BloodGroupType;
  component: BloodComponentType;
  unitsAvailable: number;
  storageTempCelsius: number;
  expiryDate: string;
  screeningStatus: 'verified_negative' | 'pending_screening';
}

export interface BloodDonor {
  id: string;
  name: string;
  bloodGroup: BloodGroupType;
  city: string;
  lastDonationDate: string;
  eligibleToDonate: boolean;
  nextAppointmentDate?: string;
}

export interface BloodAllocationRequest {
  id: string;
  hospitalName: string;
  patientName: string;
  bloodGroup: BloodGroupType;
  component: BloodComponentType;
  unitsRequested: number;
  urgency: 'routine' | 'emergency';
  crossMatchStatus: 'pending' | 'compatible_allocated' | 'rejected';
  createdAt: string;
}

export interface InsuranceClaim {
  id: string;
  policyId: string;
  patientUid: string;
  patientName: string;
  hospitalName: string;
  claimType: 'cashless_preauth' | 'reimbursement';
  claimedAmountInr: number;
  approvedAmountInr: number;
  supportingDocRef: string;
  externalVerificationState: 'unverified_external';
  status: 'submitted' | 'under_review' | 'approved_internal_record' | 'settled_offline' | 'rejected';
  createdAt: string;
}

export interface TelemedicineMessage {
  id: string;
  appointmentId: string;
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  message: string;
  createdAt: string;
}

export interface EquipmentAsset {
  id: string;
  name: string;
  category: 'Oxygen Concentrator' | 'Portable Ventilator' | 'Wheelchair' | 'Patient Monitor' | 'Hospital Bed';
  dailyRateInr: number;
  availableUnits: number;
  totalUnits: number;
  city: string;
  maintenanceDueDate: string;
}

export interface EquipmentRentalBooking {
  id: string;
  assetId: string;
  assetName: string;
  patientUid: string;
  patientName: string;
  durationDays: number;
  totalFeeInr: number;
  status: 'reserved' | 'out_for_delivery' | 'active_rental' | 'returned_inspected' | 'cancelled';
  returnConditionNote?: string;
  createdAt: string;
}

export interface VaccineInventoryLot {
  id: string;
  centerName: string;
  vaccineName: string;
  batchNumber: string;
  dosesAvailable: number;
  coldChainTempC: number;
  expiryDate: string;
}

export interface MaintenanceWorkOrder {
  id: string;
  organizationId: string;
  assetOrArea: string;
  workType: 'biomedical_calibration' | 'preventive_maintenance' | 'ward_sanitization' | 'bio_waste_disposal';
  priority: 'routine' | 'urgent';
  assignedStaff: string;
  dueDate: string;
  status: 'open' | 'in_progress' | 'completed';
}

export interface SupportTicket {
  id: string;
  reporterUid: string;
  reporterName: string;
  reporterRole: UserRole;
  category: 'appointment' | 'billing' | 'emergency_feedback' | 'technical' | 'grievance';
  priority: 'low' | 'medium' | 'high' | 'critical';
  subject: string;
  description: string;
  slaHours: number;
  assignedTo: string;
  status: 'open' | 'in_progress' | 'escalated' | 'resolved';
  resolutionNote?: string;
  createdAt: string;
}

export interface MedicalImageSubmission {
  id: string;
  patientUid: string;
  patientName: string;
  modality: 'Chest X-Ray' | 'MRI Brain' | 'CT Thorax' | 'Dermatology Photo' | 'Retinal Fundus' | 'Pathology Slide';
  fileName: string;
  fileSizeKb: number;
  widthPx?: number;
  heightPx?: number;
  qualityCheckStatus: 'passed_resolution_check' | 'low_resolution_warning';
  visionServiceStatus: 'ml_service_result' | 'awaiting_clinical_validation_and_external_endpoint';
  modelSummary: string;
  validationStatus: 'unvalidated_research_demo' | 'awaiting_clinical_validation';
  clinicianReviewStatus: 'pending_review' | 'clinician_verified' | 'rejected_retake';
  clinicianNotes?: string;
  reviewedBy?: string;
  createdAt: string;
}

export interface AIWorkflowExecutionLog {
  id: string;
  conversationId: string;
  actorUid: string;
  actorRole: UserRole;
  agentsInvoked: string[];
  estimatedTokens: number;
  estimatedCostUsd: number;
  status: 'completed' | 'blocked_safety' | 'budget_throttled';
  approvalRequired: boolean;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  approvalSummary?: string;
  timestamp: string;
}

export interface PredictiveMetricForecast {
  metricKey:
    | 'patient_admissions'
    | 'bed_occupancy'
    | 'icu_demand'
    | 'medicine_demand'
    | 'medicine_shortages'
    | 'expiry_losses'
    | 'appointment_no_shows'
    | 'queue_waiting_time'
    | 'diagnostic_demand'
    | 'staff_workload'
    | 'ambulance_demand';
  label: string;
  unit: string;
  sufficientData: boolean;
  mae: number | null;
  rmse: number | null;
  modelName: string;
  note: string;
  series: { label: string; actual: number | null; forecast: number | null; lowerBound: number | null; upperBound: number | null }[];
}

