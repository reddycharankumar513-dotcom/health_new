import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import gsap from 'gsap';
import {
  Activity,
  Ambulance,
  BarChart3,
  BedDouble,
  Bell,
  Bot,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Droplets,
  FlaskConical,
  HeartHandshake,
  Home,
  LineChart,
  LogIn,
  Menu,
  Microscope,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Pill,
  Radio,
  Receipt,
  Scan,
  Scissors,
  Search,
  ShieldCheck,
  ShoppingCart,
  Stethoscope,
  Sun,
  Syringe,
  TicketCheck,
  Truck,
  UserCircle2,
  UserCog,
  Users,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import {
  auth,
  signInWithGoogleAccount,
  testFirestoreConnection,
} from '../../services/firebase';
import { useAppStore, WORKSPACE_DASHBOARD_META, type WorkspaceSection } from '../../stores/appStore';
import { SUPPORTED_LANGUAGES } from '../../locales/translations';
import { ALL_USER_ROLES, type UserRole } from '../../types/healthcare';
import { AuthAccountModal } from '../shared/AuthAccountModal';
import { PatientDoctorPortal } from '../../features/patients/PatientDoctorPortal';
import { HospitalOpsPanel } from '../../features/hospitals/HospitalOpsPanel';
import { PharmacyDiagnosticsPanel } from '../../features/pharmacy/PharmacyDiagnosticsPanel';
import { EmergencyServicesBillingPanel } from '../../features/emergency/EmergencyServicesBillingPanel';
import { AmbulanceOperatorDashboard } from '../../features/emergency/AmbulanceOperatorDashboard';
import { EmergencyControlRoom } from '../../features/emergency/EmergencyControlRoom';
import { EmergencySosButton } from '../../features/emergency/GlobalSosTrigger';
import { AiAssistantWorkspace } from '../../features/ai-assistant/AiAssistantWorkspace';
import { AdminAnalyticsConsole } from '../../features/admin/AdminAnalyticsConsole';
import {
  HrStaffDashboard,
  IpdBedIcuDashboard,
  MaintenanceHousekeepingDashboard,
  NursingDashboard,
  OperationTheatreDashboard,
  ReceptionOpdDashboard,
} from '../../features/dashboards/HospitalClinicalDashboards';
import {
  DiagnosticLabAdminDashboard,
  PharmacistPosDashboard,
  PharmacyAdminDashboard,
} from '../../features/dashboards/PharmacySupplyLabDashboards';
import {
  BloodBankDashboard,
  EquipmentRentalDashboard,
  HomeHealthcareDashboard,
  InsuranceDashboard,
  SupportGrievanceDashboard,
  TelemedicineDashboard,
  VaccinationDashboard,
} from '../../features/dashboards/SpecializedCareDashboards';
import {
  MedicalVisionDashboard,
  PredictiveAnalyticsDashboard,
} from '../../features/dashboards/IntelligenceDashboards';

const SECTION_ICON_MAP: Record<WorkspaceSection, typeof Stethoscope> = {
  super_admin: ShieldCheck,
  patient: UserCircle2,
  doctor: Stethoscope,
  hospital_os: Building2,
  reception_opd: ClipboardList,
  nursing: Activity,
  ipd_bed_icu: BedDouble,
  operation_theatre: Scissors,
  hr_staff: Users,
  pharmacy_admin: Package,
  pharmacy: ShoppingCart,
  suppliers: Truck,
  diagnostic_lab: Microscope,
  diagnostics: FlaskConical,
  emergency_control_room: Radio,
  ambulance_operator: Ambulance,
  blood_bank: Droplets,
  insurance: ClipboardCheck,
  telemedicine: Video,
  home_healthcare: HeartHandshake,
  equipment_rental: Pill,
  vaccination: Syringe,
  billing: Receipt,
  ai_assistant: Bot,
  medical_vision: Scan,
  predictive_analytics: LineChart,
  maintenance_housekeeping: Wrench,
  support_grievance: TicketCheck,
  // Legacy aliases
  queues: ClipboardList,
  emergency: Ambulance,
  services: HeartHandshake,
  analytics: BarChart3,
};

export function WorkspaceLayout() {
  const qc = useQueryClient();
  const {
    theme,
    toggleTheme,
    language,
    setLanguage,
    demoRole,
    setDemoRole,
    firebaseUser,
    setFirebaseUser,
    setAuthReady,
    activeSection,
    setActiveSection,
    sidebarCollapsed,
    toggleSidebar,
    globalSearchQuery,
    setGlobalSearchQuery,
  } = useAppStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const mainRef = useRef<HTMLDivElement | null>(null);

  const { data: ecosystemStatus } = useQuery<{ demoMode: boolean }>({
    queryKey: ['ecosystem-status'],
    queryFn: () => apiRequest('/ecosystem/overview'),
  });
  const isAuthReadyForApi = Boolean(firebaseUser || ecosystemStatus?.demoMode !== false);

  const { data: notifData } = useQuery<{
    notifications: { id: string; category: string; title: string; detail: string; timestamp: string }[];
  }>({
    queryKey: ['notifications', demoRole, Boolean(firebaseUser)],
    queryFn: () => apiRequest('/notifications'),
    enabled: isAuthReadyForApi,
    retry: false,
  });

  useEffect(() => {
    qc.invalidateQueries({ refetchType: 'active' });
  }, [demoRole, qc]);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) {
        setFirebaseUser({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          emailVerified: user.emailVerified,
        });
      } else {
        setFirebaseUser(null);
      }
      setAuthReady(true);
      qc.invalidateQueries();
    });
    return () => unsub();
  }, [qc, setAuthReady, setFirebaseUser]);

  // Subtle GSAP transition on dashboard change (respects prefers-reduced-motion)
  useEffect(() => {
    if (!mainRef.current) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    gsap.fromTo(
      mainRef.current,
      { opacity: 0.72, y: 6 },
      { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform' }
    );
  }, [activeSection]);

  const handleGoogleSignIn = async () => {
    setAuthNotice(null);
    try {
      await signInWithGoogleAccount();
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Google Sign-In could not complete.');
    }
  };

  const filteredDashboards = useMemo(() => {
    const q = globalSearchQuery.trim().toLowerCase();
    if (!q) return WORKSPACE_DASHBOARD_META;
    return WORKSPACE_DASHBOARD_META.filter(
      (d) =>
        d.label.toLowerCase().includes(q) ||
        d.group.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q)
    );
  }, [globalSearchQuery]);

  const groupedDashboards = useMemo(() => {
    const groups = new Map<string, typeof WORKSPACE_DASHBOARD_META>();
    for (const item of filteredDashboards) {
      const arr = groups.get(item.group) || [];
      arr.push(item);
      groups.set(item.group, arr);
    }
    return Array.from(groups.entries());
  }, [filteredDashboards]);

  const currentNav =
    WORKSPACE_DASHBOARD_META.find((n) => n.id === activeSection) ||
    ({
      id: activeSection,
      label: activeSection.replace(/_/g, ' '),
      group: 'Workspace',
      description: '',
    } as const);

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex flex-col h-full">
      <div className="px-3 h-16 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 gap-2">
        <Link to="/" className="flex items-center gap-2 font-bold text-sm text-[#071A2B] dark:text-white min-w-0">
          <Activity className="w-5 h-5 text-[#0B4D8C] dark:text-sky-400 shrink-0" />
          {!collapsed && <span className="truncate">Bharat HealthConnect</span>}
        </Link>
        <button
          type="button"
          onClick={toggleSidebar}
          className="hidden lg:inline-flex p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {!collapsed && (
        <div className="px-3 pt-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="search"
              value={globalSearchQuery}
              onChange={(e) => setGlobalSearchQuery(e.target.value)}
              placeholder="Find any of 28 dashboards..."
              aria-label="Filter 28 dashboards"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#0B4D8C] dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        {groupedDashboards.map(([groupName, items]) => (
          <div key={groupName} className="space-y-0.5">
            {!collapsed && (
              <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {groupName}
              </p>
            )}
            {items.map((item) => {
              const Icon = SECTION_ICON_MAP[item.id] || Activity;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => {
                    setActiveSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold rounded-lg transition-colors text-left ${
                    active
                      ? 'bg-[#0B4D8C] text-white dark:bg-sky-600'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1.5">
          <p className="font-semibold text-[#071A2B] dark:text-slate-200">28-Role Ecosystem Active</p>
          <p>Offline billing & synthetic sandbox data enabled. No online payment gateways.</p>
          <div className="flex items-center justify-between pt-1">
            <Link
              to="/"
              className="inline-flex items-center gap-1 font-semibold text-[#0B4D8C] dark:text-sky-400 hover:underline"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Landing</span>
            </Link>
            <Link
              to="/emergency"
              className="inline-flex items-center gap-1 font-semibold text-[#DC2626] hover:underline"
            >
              <Ambulance className="w-3.5 h-3.5" />
              <span>Public SOS</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F8FC] dark:bg-[#071A2B] text-[#071A2B] dark:text-slate-100 flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[272px]'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-full bg-white dark:bg-slate-900 h-full shadow-xl z-10">
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open workspace navigation"
              className="lg:hidden p-1.5 sm:p-2 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="hidden sm:block text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                {currentNav.group} · 28 Role Dashboards
              </p>
              <h1 className="text-sm sm:text-base font-bold truncate capitalize">{currentNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <EmergencySosButton className="hidden sm:inline-flex" />

            {/* Sandbox 18-Role Switcher */}
            <div className="hidden sm:flex items-center gap-1.5">
              <label htmlFor="sandbox-role-select" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Role:
              </label>
              <select
                id="sandbox-role-select"
                value={demoRole}
                onChange={(e) => {
                  setDemoRole(e.target.value as UserRole);
                }}
                aria-label="Switch synthetic sandbox role"
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 max-w-[170px]"
              >
                {ALL_USER_ROLES.map((item) => (
                  <option key={item.role} value={item.role}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as typeof language)}
              aria-label="Select workspace language"
              className="hidden md:block px-2 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Open platform notifications"
                className="relative p-1.5 sm:p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#0B4D8C]"
              >
                <Bell className="w-4 h-4" />
                {(notifData?.notifications?.length || 0) > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {notifData!.notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl z-50 p-3 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <span className="text-xs font-bold">Notifications (Non-PHI Alerts)</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white">
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-2">
                    {(notifData?.notifications || []).length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">No active notifications.</p>
                    ) : (
                      (notifData?.notifications || []).map((n) => (
                        <div key={n.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 text-xs space-y-0.5">
                          <p className="font-semibold text-[#071A2B] dark:text-white">{n.title}</p>
                          <p className="text-slate-600 dark:text-slate-300">{n.detail}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="p-1.5 sm:p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#0B4D8C]"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setAccountModalOpen(true)}
              aria-label="Account verification and security"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#0B4D8C]"
            >
              <UserCog className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{firebaseUser ? 'Account' : 'Auth & MFA'}</span>
            </button>

            {!firebaseUser && (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                aria-label="Google Sign-In"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B4D8C] text-white hover:bg-[#083B6C] whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Google Sign-In</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile Role Switcher Bar */}
        <div className="sm:hidden px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-500">Sandbox Role</span>
          <select
            value={demoRole}
            onChange={(e) => {
              setDemoRole(e.target.value as UserRole);
            }}
            aria-label="Mobile sandbox role switcher"
            className="flex-1 px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            {ALL_USER_ROLES.map((item) => (
              <option key={item.role} value={item.role}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        {ecosystemStatus?.demoMode === false && !firebaseUser && (
          <div className="mx-4 lg:mx-6 mt-4 p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-blue-900 dark:text-blue-200">
              <p className="font-semibold">Authentication Required on Live Deployment</p>
              <p className="mt-0.5">Sign in with Google to access patient records, appointments, pharmacy orders, and operational consoles.</p>
            </div>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0B4D8C] text-white hover:bg-[#083B6C] shrink-0 self-start sm:self-center"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In with Google</span>
            </button>
          </div>
        )}

        {authNotice && (
          <div className="mx-4 lg:mx-6 mt-4 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
            {authNotice}
          </div>
        )}

        <main ref={mainRef} className="flex-1 p-4 pb-24 lg:p-6 lg:pb-24 max-w-[1440px] w-full mx-auto">
          {activeSection === 'super_admin' && <AdminAnalyticsConsole mode="admin" />}
          {activeSection === 'patient' && <PatientDoctorPortal mode="patient" />}
          {activeSection === 'doctor' && <PatientDoctorPortal mode="doctor" />}
          {activeSection === 'hospital_os' && <HospitalOpsPanel key="hospital_os" defaultTab="beds" />}
          {activeSection === 'reception_opd' && <ReceptionOpdDashboard />}
          {activeSection === 'nursing' && <NursingDashboard />}
          {activeSection === 'ipd_bed_icu' && <IpdBedIcuDashboard />}
          {activeSection === 'operation_theatre' && <OperationTheatreDashboard />}
          {activeSection === 'hr_staff' && <HrStaffDashboard />}
          {activeSection === 'pharmacy_admin' && <PharmacyAdminDashboard />}
          {activeSection === 'pharmacy' && <PharmacistPosDashboard />}
          {activeSection === 'suppliers' && <PharmacyDiagnosticsPanel key="suppliers" mode="suppliers" />}
          {activeSection === 'diagnostic_lab' && <DiagnosticLabAdminDashboard />}
          {activeSection === 'diagnostics' && <PharmacyDiagnosticsPanel key="diagnostics" mode="diagnostics" />}
          {activeSection === 'emergency_control_room' && <EmergencyControlRoom />}
          {activeSection === 'ambulance_operator' && <AmbulanceOperatorDashboard />}
          {activeSection === 'blood_bank' && <BloodBankDashboard />}
          {activeSection === 'insurance' && <InsuranceDashboard />}
          {activeSection === 'telemedicine' && <TelemedicineDashboard />}
          {activeSection === 'home_healthcare' && <HomeHealthcareDashboard />}
          {activeSection === 'equipment_rental' && <EquipmentRentalDashboard />}
          {activeSection === 'vaccination' && <VaccinationDashboard />}
          {activeSection === 'billing' && <EmergencyServicesBillingPanel mode="billing" />}
          {activeSection === 'ai_assistant' && <AiAssistantWorkspace />}
          {activeSection === 'medical_vision' && <MedicalVisionDashboard />}
          {activeSection === 'predictive_analytics' && <PredictiveAnalyticsDashboard />}
          {activeSection === 'maintenance_housekeeping' && <MaintenanceHousekeepingDashboard />}
          {activeSection === 'support_grievance' && <SupportGrievanceDashboard />}
          {/* Backward-compatible aliases */}
          {activeSection === 'queues' && <HospitalOpsPanel key="queues" defaultTab="queues" />}
          {activeSection === 'emergency' && <EmergencyServicesBillingPanel mode="emergency" />}
          {activeSection === 'services' && <EmergencyServicesBillingPanel mode="services" />}
          {activeSection === 'analytics' && <AdminAnalyticsConsole mode="analytics" />}
        </main>
      </div>

      {/* Floating Mobile Emergency SOS Button */}
      <EmergencySosButton variant="floating" />

      {/* Floating AI Assistant Quick-Jump Button */}
      {activeSection !== 'ai_assistant' && (
        <button
          type="button"
          onClick={() => setActiveSection('ai_assistant')}
          aria-label="Open 26-Agent AI Assistant"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#071A2B] dark:bg-[#0B4D8C] text-white text-xs font-semibold shadow-lg border border-slate-700 hover:scale-[1.02] transition-transform"
        >
          <Bot className="w-4 h-4 text-[#22D3EE]" />
          <span>AI Assistant</span>
        </button>
      )}

      <AuthAccountModal open={accountModalOpen} onOpenChange={setAccountModalOpen} />
    </div>
  );
}
