import { create } from 'zustand';
import type { UserRole } from '../types/healthcare';
import type { SupportedLanguage } from '../locales/translations';

export type WorkspaceSection =
  | 'super_admin'
  | 'patient'
  | 'doctor'
  | 'hospital_os'
  | 'reception_opd'
  | 'nursing'
  | 'ipd_bed_icu'
  | 'operation_theatre'
  | 'hr_staff'
  | 'pharmacy_admin'
  | 'pharmacy'
  | 'suppliers'
  | 'diagnostic_lab'
  | 'diagnostics'
  | 'emergency_control_room'
  | 'ambulance_operator'
  | 'blood_bank'
  | 'insurance'
  | 'telemedicine'
  | 'home_healthcare'
  | 'equipment_rental'
  | 'vaccination'
  | 'billing'
  | 'ai_assistant'
  | 'medical_vision'
  | 'predictive_analytics'
  | 'maintenance_housekeeping'
  | 'support_grievance'
  // Legacy aliases preserved for backward-compatible links
  | 'queues'
  | 'emergency'
  | 'services'
  | 'analytics';

export const WORKSPACE_DASHBOARD_META: {
  id: WorkspaceSection;
  label: string;
  group:
    | 'Core Portals'
    | 'Hospital & Clinical'
    | 'Pharmacy & Supply'
    | 'Diagnostics & Blood'
    | 'Emergency Fleet'
    | 'Care Services'
    | 'Intelligence & AI'
    | 'Governance & Support';
  recommendedRole: UserRole;
  description: string;
}[] = [
  { id: 'super_admin', label: 'Super Admin', group: 'Governance & Support', recommendedRole: 'super_admin', description: 'Users, roles, organizations, verification & feature flags' },
  { id: 'patient', label: 'Patient', group: 'Core Portals', recommendedRole: 'patient', description: 'Health profile, discovery, appointments, EHR & SOS' },
  { id: 'doctor', label: 'Doctor', group: 'Core Portals', recommendedRole: 'doctor', description: 'Consultations, OPD queues, Rx, clinical summaries' },
  { id: 'hospital_os', label: 'Hospital Administration', group: 'Hospital & Clinical', recommendedRole: 'hospital_admin', description: 'Branches, departments, bed overview & analytics' },
  { id: 'reception_opd', label: 'Reception & OPD', group: 'Hospital & Clinical', recommendedRole: 'hospital_receptionist', description: 'Walk-ins, queue tokens, check-in & waiting display' },
  { id: 'nursing', label: 'Nursing', group: 'Hospital & Clinical', recommendedRole: 'nurse', description: 'Vitals charting, MAR, ward tasks & shift handover' },
  { id: 'ipd_bed_icu', label: 'IPD, Bed & ICU', group: 'Hospital & Clinical', recommendedRole: 'hospital_admin', description: '3D wards, ICU beds, admissions, transfers & discharge' },
  { id: 'operation_theatre', label: 'Operation Theatre', group: 'Hospital & Clinical', recommendedRole: 'hospital_staff', description: 'Surgery slots, safety checklists, sterilization & recovery' },
  { id: 'hr_staff', label: 'HR & Staff', group: 'Hospital & Clinical', recommendedRole: 'hospital_admin', description: 'Roster, attendance, credential expiry, leave & payroll prep' },
  { id: 'pharmacy_admin', label: 'Pharmacy Administration', group: 'Pharmacy & Supply', recommendedRole: 'pharmacy_admin', description: 'Catalogue, batches, POs, goods receipt & expiry alerts' },
  { id: 'pharmacy', label: 'Pharmacist & POS', group: 'Pharmacy & Supply', recommendedRole: 'pharmacist', description: 'Multi-item cart POS, QR scan, Rx verify & offline receipts' },
  { id: 'suppliers', label: 'Medical Supplier', group: 'Pharmacy & Supply', recommendedRole: 'medical_supplier', description: 'Wholesale catalogue, quotes, dispatches & invoices' },
  { id: 'diagnostic_lab', label: 'Diagnostic Laboratory', group: 'Diagnostics & Blood', recommendedRole: 'lab_admin', description: 'Packages, equipment calibration, report versions & lab billing' },
  { id: 'diagnostics', label: 'Laboratory Technician', group: 'Diagnostics & Blood', recommendedRole: 'lab_tech', description: 'Sample barcode queue, QC checks, results & submission' },
  { id: 'emergency_control_room', label: 'Emergency Control Room', group: 'Emergency Fleet', recommendedRole: 'super_admin', description: 'Live SOS telemetry, escalation & manual fleet dispatch' },
  { id: 'ambulance_operator', label: 'Ambulance Operator', group: 'Emergency Fleet', recommendedRole: 'ambulance_operator', description: 'Duty toggle, incoming SOS alerts, GPS & trip stages' },
  { id: 'blood_bank', label: 'Blood Bank', group: 'Diagnostics & Blood', recommendedRole: 'blood_bank_admin', description: 'Component stock, cold chain, donors & cross-match requests' },
  { id: 'insurance', label: 'Insurance', group: 'Care Services', recommendedRole: 'insurance_admin', description: 'Policies, cashless pre-auth, claims & offline settlement' },
  { id: 'telemedicine', label: 'Telemedicine', group: 'Care Services', recommendedRole: 'doctor', description: 'Virtual waiting room, consent-gated consult & clinical chat' },
  { id: 'home_healthcare', label: 'Home Healthcare', group: 'Care Services', recommendedRole: 'home_healthcare_provider', description: 'Home nursing, physio, sample collection & visit logs' },
  { id: 'equipment_rental', label: 'Medical Equipment Rental', group: 'Care Services', recommendedRole: 'patient', description: 'Oxygen, ventilators, rental bookings & return inspection' },
  { id: 'vaccination', label: 'Vaccination', group: 'Care Services', recommendedRole: 'hospital_staff', description: 'Vaccine lots, cold-chain logs, schedules & certificates' },
  { id: 'billing', label: 'Billing & Finance', group: 'Governance & Support', recommendedRole: 'hospital_admin', description: 'Offline counter billing, receipts, refunds & daily ledger' },
  { id: 'ai_assistant', label: 'Healthcare Multi-Agent AI', group: 'Intelligence & AI', recommendedRole: 'doctor', description: '26 agents, human approvals, token budget & execution logs' },
  { id: 'medical_vision', label: 'Medical Computer Vision', group: 'Intelligence & AI', recommendedRole: 'doctor', description: 'Image uploads, quality check, FastAPI ML proxy & sign-off' },
  { id: 'predictive_analytics', label: 'Predictive Analytics', group: 'Intelligence & AI', recommendedRole: 'hospital_admin', description: '11 clinical & operational forecasts with MAE/RMSE bands' },
  { id: 'maintenance_housekeeping', label: 'Maintenance & Housekeeping', group: 'Hospital & Clinical', recommendedRole: 'hospital_staff', description: 'Biomedical calibration, ward sanitization & waste logs' },
  { id: 'support_grievance', label: 'Support & Grievance', group: 'Governance & Support', recommendedRole: 'platform_admin', description: 'Patient grievances, SLA queues, escalations & resolutions' },
];

interface AppState {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  demoRole: UserRole;
  assignedRoles: UserRole[];
  setDemoRole: (role: UserRole) => void;
  setAssignedRoles: (roles: UserRole[]) => void;
  activeOrganizationId: string;
  setActiveOrganizationId: (orgId: string) => void;
  firebaseUser: { uid: string; email: string | null; displayName: string | null; emailVerified: boolean } | null;
  setFirebaseUser: (user: AppState['firebaseUser']) => void;
  authReady: boolean;
  setAuthReady: (ready: boolean) => void;
  activeSection: WorkspaceSection;
  setActiveSection: (section: WorkspaceSection) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  globalSearchQuery: string;
  setGlobalSearchQuery: (q: string) => void;
  aiDrawerOpen: boolean;
  setAiDrawerOpen: (open: boolean) => void;
  sosModalOpen: boolean;
  setSosModalOpen: (open: boolean) => void;
  sosAutoTriggerSeq: number;
  triggerSosActivation: () => void;
  activeSosRequestId: string | null;
  setActiveSosRequestId: (id: string | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  theme: 'light',
  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'light' ? 'dark' : 'light';
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
      return { theme: next };
    }),
  language: 'English',
  setLanguage: (language) => set({ language }),
  demoRole: 'patient',
  assignedRoles: ['patient'],
  setDemoRole: (demoRole) => set({ demoRole }),
  setAssignedRoles: (assignedRoles) => set({ assignedRoles }),
  activeOrganizationId: 'hosp-aiims-del',
  setActiveOrganizationId: (activeOrganizationId) => set({ activeOrganizationId }),
  firebaseUser: null,
  setFirebaseUser: (firebaseUser) => set({ firebaseUser }),
  authReady: false,
  setAuthReady: (authReady) => set({ authReady }),
  activeSection: 'patient',
  setActiveSection: (activeSection) => set({ activeSection }),
  sidebarCollapsed: false,
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  globalSearchQuery: '',
  setGlobalSearchQuery: (globalSearchQuery) => set({ globalSearchQuery }),
  aiDrawerOpen: false,
  setAiDrawerOpen: (aiDrawerOpen) => set({ aiDrawerOpen }),
  sosModalOpen: false,
  setSosModalOpen: (sosModalOpen) => set({ sosModalOpen }),
  sosAutoTriggerSeq: 0,
  triggerSosActivation: () =>
    set((state) => ({
      sosModalOpen: true,
      sosAutoTriggerSeq: state.sosAutoTriggerSeq + 1,
    })),
  activeSosRequestId: null,
  setActiveSosRequestId: (activeSosRequestId) => set({ activeSosRequestId }),
}));
