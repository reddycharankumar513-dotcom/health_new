import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Ambulance,
  ArrowRight,
  Building2,
  ChevronDown,
  FlaskConical,
  HeartPulse,
  Moon,
  PhoneCall,
  Pill,
  Search,
  ShieldCheck,
  Stethoscope,
  Sun,
} from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { SUPPORTED_LANGUAGES, UI_LABELS } from '../locales/translations';
import { EmergencySosButton } from '../features/emergency/GlobalSosTrigger';
import type { Doctor, Hospital, Pharmacy } from '../types/healthcare';

const HealthcareHeroScene = lazy(() =>
  import('../components/three/HealthcareHeroScene').then((m) => ({ default: m.HealthcareHeroScene }))
);

interface EcosystemOverview {
  demoMode: boolean;
  counts: {
    hospitals: number;
    doctors: number;
    pharmacies: number;
    diagnosticTests: number;
    bloodBanks: number;
    availableBeds: number;
    totalBeds: number;
    activeAgents: number;
  };
  hospitals: Hospital[];
  doctors: Doctor[];
  pharmacies: Pharmacy[];
}

const FAQS = [
  {
    q: 'How are appointments, pharmacy orders, and diagnostic tests settled?',
    a: 'Bharat HealthConnect uses offline and pay-at-facility billing only. Invoices are generated immediately and settled at the hospital counter, pharmacy desk, diagnostic lab, or via cash-on-delivery without any online payment gateway.',
  },
  {
    q: 'Does the Multi-Agent AI Assistant issue medical diagnoses?',
    a: 'No. Symptom Assessment and Medical Report Analyzer agents provide informational explanations with explicit uncertainty and highlight values outside supplied reference ranges. Clinical diagnoses and prescriptions are finalized exclusively by verified clinicians.',
  },
  {
    q: 'How does Bharat HealthConnect protect patient medical records and PII?',
    a: 'User PII is isolated in owner-scoped private records, clinical documents enforce consent and role-based access rules, and emergency red flags are handled by deterministic triage rules prior to AI orchestration.',
  },
  {
    q: 'Are ABHA / ABDM and external computer vision models active in this preview?',
    a: 'Architecture interfaces are prepared for ABDM, HFR, HPR, FHIR exchange, and external medical imaging endpoints, and remain explicitly disabled until official sandbox credentials and clinical approvals are configured.',
  },
];

export function LandingPage() {
  const navigate = useNavigate();
  const { theme, toggleTheme, language, setLanguage, setActiveSection } = useAppStore();
  const labels = UI_LABELS[language];

  const [searchQuery, setSearchQuery] = useState('');
  const [directoryTab, setDirectoryTab] = useState<'doctors' | 'hospitals' | 'pharmacies'>('doctors');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [supportForm, setSupportForm] = useState({ submitterName: '', email: '', subject: '' });
  const [supportStatus, setSupportStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: overview, isLoading } = useQuery<EcosystemOverview>({
    queryKey: ['ecosystem-overview'],
    queryFn: async () => {
      const r = await fetch('/api/v1/ecosystem/overview');
      if (!r.ok) throw new Error('Failed to load ecosystem directory');
      return r.json();
    },
  });

  const handleLaunchWorkspace = (section: Parameters<typeof setActiveSection>[0]) => {
    setActiveSection(section);
    navigate('/app');
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupportStatus(null);
    try {
      const r = await fetch('/api/v1/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(supportForm),
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error || 'Submission failed');
      setSupportStatus({ type: 'ok', text: `Support ticket ${json.ticket.id} logged successfully.` });
      setSupportForm({ submitterName: '', email: '', subject: '' });
    } catch (err) {
      setSupportStatus({ type: 'err', text: err instanceof Error ? err.message : 'Unable to submit ticket.' });
    }
  };

  const qLower = searchQuery.trim().toLowerCase();
  const filteredDoctors = (overview?.doctors || []).filter(
    (d) => !qLower || d.name.toLowerCase().includes(qLower) || d.specialty.toLowerCase().includes(qLower) || d.city.toLowerCase().includes(qLower)
  );
  const filteredHospitals = (overview?.hospitals || []).filter(
    (h) => !qLower || h.name.toLowerCase().includes(qLower) || h.city.toLowerCase().includes(qLower) || h.pinCode.includes(qLower)
  );
  const filteredPharmacies = (overview?.pharmacies || []).filter(
    (p) => !qLower || p.name.toLowerCase().includes(qLower) || p.city.toLowerCase().includes(qLower) || p.pinCode.includes(qLower)
  );

  return (
    <div className="min-h-screen bg-[#F4F8FC] dark:bg-[#071A2B] text-[#071A2B] dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-[#071A2B]/95">
        <div className="max-w-[1320px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          <a
            href="#top"
            className="text-sm sm:text-lg font-bold tracking-tight text-[#071A2B] dark:text-white truncate min-w-0 font-display"
          >
            Bharat HealthConnect
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#directories" className="hover:text-[#2563EB] dark:hover:text-[#22D3EE] transition-colors whitespace-nowrap shrink-0">
              Directories
            </a>
            <a href="#hospital-os" className="hover:text-[#2563EB] dark:hover:text-[#22D3EE] transition-colors whitespace-nowrap shrink-0">
              Hospital OS
            </a>
            <a href="#ai-assistant" className="hover:text-[#2563EB] dark:hover:text-[#22D3EE] transition-colors whitespace-nowrap shrink-0">
              AI Assistant
            </a>
            <a href="#emergency" className="hover:text-[#2563EB] dark:hover:text-[#22D3EE] transition-colors whitespace-nowrap shrink-0">
              Emergency
            </a>
            <a href="#faq" className="hover:text-[#2563EB] dark:hover:text-[#22D3EE] transition-colors whitespace-nowrap shrink-0">
              FAQ
            </a>
          </nav>

          <div className="shrink-0 flex items-center gap-1.5 sm:gap-2.5">
            <EmergencySosButton />
            <button
              type="button"
              onClick={() => handleLaunchWorkspace('patient')}
              className="px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              {labels.openPlatform}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Split Section */}
      <main id="top">
        <section className="max-w-[1320px] mx-auto px-6 pt-8 pb-12">
          {/* Subtle utility toolbar inside Hero (outside header) */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-200/70 dark:border-slate-800/80 mb-8">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {labels.tagline}
              <span className="mx-2 text-slate-400">·</span>
              <a href="/emergency" className="font-semibold text-[#DC2626] hover:underline">
                Public Emergency Portal (/emergency)
              </a>
            </p>
            <div className="flex items-center gap-3">
              <label htmlFor="landing-lang" className="sr-only">Select language</label>
              <select
                id="landing-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as typeof language)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#2563EB] transition-colors"
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-6">
              <h1 className="text-[clamp(2.15rem,3.6vw,3.35rem)] font-bold leading-[1.12] tracking-tight text-[#071A2B] dark:text-white">
                {labels.heroTitle}
              </h1>
              <p className="text-base md:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                {labels.heroSubtitle}
              </p>

              {/* Unified Search Bar */}
              <div className="flex flex-col sm:flex-row gap-2 p-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm">
                <div className="flex items-center gap-2.5 flex-1 px-3">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={labels.searchPlaceholder}
                    aria-label="Search doctors, hospitals, pharmacies, or labs"
                    className="w-full py-2 text-sm bg-transparent text-[#071A2B] dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
                <a
                  href="#directories"
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-[#0D9488] rounded-lg hover:bg-teal-700 transition-colors text-center whitespace-nowrap shrink-0"
                >
                  Search Network
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <EmergencySosButton variant="hero" />
                <button
                  type="button"
                  onClick={() => handleLaunchWorkspace('patient')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Enter Healthcare Workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleLaunchWorkspace('ai_assistant')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#071A2B] dark:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-[#0D9488] transition-colors whitespace-nowrap shrink-0"
                >
                  <HeartPulse className="w-4 h-4 text-[#0D9488]" />
                  <span>Open AI Assistant</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <Suspense
                fallback={
                  <div className="w-full h-[440px] lg:h-[520px] rounded-2xl bg-[#071A2B] flex items-center justify-center text-slate-300 text-sm">
                    Initializing 3D Healthcare Ecosystem...
                  </div>
                }
              >
                <HealthcareHeroScene />
              </Suspense>
            </div>
          </div>

          {/* Live Platform Database Metrics Strip */}
          <div className="mt-10 grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'Verified Hospitals (Demo)', value: overview?.counts.hospitals ?? '—' },
              { label: 'Active Specialists', value: overview?.counts.doctors ?? '—' },
              { label: 'Available Ward Beds', value: overview ? `${overview.counts.availableBeds} / ${overview.counts.totalBeds}` : '—' },
              { label: 'Specialized AI Agents', value: overview?.counts.activeAgents ?? '—' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800"
              >
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#071A2B] dark:text-white">
                  {isLoading ? '...' : stat.value}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Healthcare Service Categories */}
        <section className="max-w-[1320px] mx-auto px-6 py-12 border-t border-slate-200/70 dark:border-slate-800">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight">Unified Healthcare Modules</h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
                Every clinical, pharmacy, laboratory, and emergency workflow runs on shared authorization and persistent records.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: Stethoscope,
                title: 'Patient & Doctor Portals',
                desc: 'OPD bookings, digital tokens, prescriptions, family consent, and clinical notes.',
                target: 'patient' as const,
              },
              {
                icon: Building2,
                title: 'Hospital Operating System',
                desc: '3D bed allocation, OPD/IPD admissions, Operation Theatre, nursing & housekeeping.',
                target: 'hospital_os' as const,
              },
              {
                icon: Pill,
                title: 'Pharmacy & QR Inventory',
                desc: 'Price comparison, schedule-H verification, batch QR scanning & expiry blocking.',
                target: 'pharmacy' as const,
              },
              {
                icon: FlaskConical,
                title: 'Diagnostic LIMS',
                desc: 'Home sample collection, barcode tracking, result entry & versioned lab reports.',
                target: 'diagnostics' as const,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.title}
                  type="button"
                  onClick={() => handleLaunchWorkspace(card.target)}
                  className="text-left p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors flex flex-col justify-between gap-4"
                >
                  <div>
                    <Icon className="w-6 h-6 text-[#2563EB] dark:text-[#22D3EE]" />
                    <h3 className="mt-3 text-base font-semibold text-[#071A2B] dark:text-white">{card.title}</h3>
                    <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{card.desc}</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE]">
                    Open Module <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Verified Provider Directory + Architectural Facility Photography */}
        <section id="directories" className="max-w-[1320px] mx-auto px-6 py-12 border-t border-slate-200/70 dark:border-slate-800">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight">Verified Network Directory</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                Browse synthetic demonstration hospitals, doctors, and participating pharmacies across India.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
              {(
                [
                  { id: 'doctors', label: 'Doctors' },
                  { id: 'hospitals', label: 'Hospitals' },
                  { id: 'pharmacies', label: 'Pharmacies' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDirectoryTab(tab.id)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    directoryTab === tab.id
                      ? 'bg-white dark:bg-slate-900 text-[#071A2B] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#071A2B]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {directoryTab === 'doctors' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {filteredDoctors.map((doc) => (
                <div key={doc.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {doc.specialty} · {doc.city}
                    </p>
                    <h3 className="mt-1 text-base font-semibold text-[#071A2B] dark:text-white">{doc.name}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{doc.qualification}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">{doc.hospitalName}</p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-sm font-bold font-mono tabular-nums text-[#071A2B] dark:text-white">
                      ₹{doc.consultationFeeInr}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleLaunchWorkspace('patient')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 transition-colors"
                    >
                      Book OPD
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {directoryTab === 'hospitals' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {filteredHospitals.map((h) => (
                <div key={h.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-medium text-[#0D9488]">{h.type} · PIN {h.pinCode}</p>
                  <h3 className="text-base font-semibold text-[#071A2B] dark:text-white">{h.name}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{h.city}, {h.state}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Departments: {h.departments.slice(0, 4).join(', ')}
                  </p>
                </div>
              ))}
            </div>
          )}

          {directoryTab === 'pharmacies' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredPharmacies.map((p) => (
                <div key={p.id} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {p.city} · {p.distanceKm} km away · {p.operatingHours}
                    </p>
                    <h3 className="mt-1 text-base font-semibold text-[#071A2B] dark:text-white">{p.name}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLaunchWorkspace('pharmacy')}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    Compare Prices
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Hospital OS & Facility Showcase */}
        <section id="hospital-os" className="max-w-[1320px] mx-auto px-6 py-12 border-t border-slate-200/70 dark:border-slate-800">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <img
                src="/src/assets/images/hospital_campus_india_1796831780695.jpg"
                alt="Modern multi-specialty hospital campus in India"
                referrerPolicy="no-referrer"
                className="w-full h-64 object-cover"
              />
              <div className="p-6">
                <p className="text-xs font-medium text-[#2563EB] dark:text-[#22D3EE]">01. Hospital Operating System</p>
                <h3 className="mt-1 text-xl font-bold">Real-Time OPD Queues, 3D Ward Beds & OT Coordination</h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Transactional bed allocation prevents double-booking across General, Private, ICU, and Emergency wards while synchronizing nursing tasks, housekeeping sanitation, and offline hospital invoices.
                </p>
                <button
                  type="button"
                  onClick={() => handleLaunchWorkspace('hospital_os')}
                  className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[#2563EB] dark:text-[#22D3EE] hover:underline"
                >
                  Inspect 3D Ward & Bed Map <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-6">
              <div className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <img
                  src="/src/assets/images/diagnostic_lab_suite_1796831779977.jpg"
                  alt="Diagnostic laboratory suite with automated analyzers"
                  referrerPolicy="no-referrer"
                  className="w-full h-36 object-cover"
                />
                <div className="p-5">
                  <p className="text-xs font-medium text-[#0D9488]">02. Diagnostic LIMS</p>
                  <h4 className="mt-1 text-base font-semibold">Sample Barcode to Published Report</h4>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Sequential workflow from home sample pickup to clinician-approved PDF/versioned reports.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <img
                  src="/src/assets/images/modern_pharmacy_hub_1796831780792.jpg"
                  alt="Modern clinical pharmacy dispensary counter"
                  referrerPolicy="no-referrer"
                  className="w-full h-36 object-cover"
                />
                <div className="p-5">
                  <p className="text-xs font-medium text-[#10B981]">03. QR Pharmacy Network</p>
                  <h4 className="mt-1 text-base font-semibold">Batch-Level Safety & Expiry Control</h4>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Rejects expired or recalled batches automatically and enforces pharmacist Schedule-H verification.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Multi-Agent Assistant & Emergency Coordination */}
        <section id="ai-assistant" className="max-w-[1320px] mx-auto px-6 py-12 border-t border-slate-200/70 dark:border-slate-800">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="p-7 rounded-2xl bg-[#071A2B] text-white border border-slate-800 flex flex-col justify-between gap-6">
              <div>
                <p className="text-xs font-medium text-[#22D3EE]">26-Agent Controlled Workflow Engine</p>
                <h2 className="mt-2 text-2xl font-bold">Gemini Multi-Agent Clinical Assistant</h2>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Powered on the server runtime with strict tool authorization, deterministic red-flag triage, RAG citations, multilingual support across 6 Indian languages, and explicit user confirmation before booking actions.
                </p>
                <div className="mt-5 grid grid-cols-2 gap-3 text-xs text-slate-300">
                  <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800">
                    <p className="font-semibold text-white">Safety & Triage Gate</p>
                    <p className="mt-0.5 text-slate-400">Immediate emergency escalation before routing</p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800">
                    <p className="font-semibold text-white">Human-in-the-Loop</p>
                    <p className="mt-0.5 text-slate-400">Drafts require explicit user confirmation</p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleLaunchWorkspace('ai_assistant')}
                className="self-start inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 transition-colors"
              >
                <Activity className="w-4 h-4" /> Launch Multi-Agent Workspace
              </button>
            </div>

            {/* Non-WebGL Emergency Healthcare Section */}
            <div id="emergency" className="p-7 rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/60 flex flex-col justify-between gap-6">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-400">
                  <Ambulance className="w-4 h-4" />
                  <span>Emergency Healthcare Access (No Login or Payment Required)</span>
                </div>
                <h2 className="mt-2 text-2xl font-bold text-[#071A2B] dark:text-white">
                  Immediate SOS & Blood Bank Discovery
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Emergency pathways never depend on WebGL rendering or billing status. Locate nearby trauma hospitals, inspect verified blood bank component availability, and submit ambulance requests directly to operator desks.
                </p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <div className="px-4 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm font-bold font-mono text-red-700 dark:text-red-300 inline-flex items-center gap-2">
                    <PhoneCall className="w-4 h-4" /> National Emergency: 112 · Ambulance: 108
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <EmergencySosButton variant="hero" />
                <button
                  type="button"
                  onClick={() => handleLaunchWorkspace('emergency')}
                  className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 transition-colors"
                >
                  Open Emergency & Blood Bank Desk
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className="max-w-[1320px] mx-auto px-6 py-12 border-t border-slate-200/70 dark:border-slate-800">
          <h2 className="text-2xl font-bold tracking-tight mb-6">How Bharat HealthConnect Works</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
            {[
              { step: '01', title: 'Authenticate & Scope Role', desc: 'Patients self-register via Google Sign-In; healthcare providers submit credentials for Super Admin approval.' },
              { step: '02', title: 'Discover & Book Care', desc: 'Search verified doctors, diagnostic tests, and pharmacy prices with instant OPD queue token generation.' },
              { step: '03', title: 'Coordinate Hospital & Lab Ops', desc: 'Manage ward beds transactionally, process barcoded lab samples, and dispense QR-verified medicine batches.' },
              { step: '04', title: 'Settle Offline & Review EHR', desc: 'Confirm cash or pay-at-facility receipts and retain longitudinal records under patient consent.' },
            ].map((item) => (
              <div key={item.step} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-xs font-mono font-semibold text-[#2563EB] dark:text-[#22D3EE]">{item.step}</span>
                <h3 className="mt-2 text-base font-semibold">{item.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ & Support Contact */}
        <section id="faq" className="max-w-[1320px] mx-auto px-6 py-12 border-t border-slate-200/70 dark:border-slate-800">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-7">
              <h2 className="text-2xl font-bold tracking-tight mb-5">Frequently Asked Questions</h2>
              <div className="space-y-3">
                {FAQS.map((item, idx) => (
                  <div key={item.q} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      aria-expanded={openFaq === idx}
                      onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-sm"
                    >
                      <span>{item.q}</span>
                      <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
                    </button>
                    {openFaq === idx && (
                      <div className="px-5 pb-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0D9488]">
                  <ShieldCheck className="w-4 h-4" /> Platform Support & Grievance Desk
                </div>
                <h3 className="mt-2 text-xl font-bold">Contact & Onboarding Support</h3>
                <form onSubmit={handleSupportSubmit} className="mt-4 space-y-3">
                  <div>
                    <label htmlFor="sup-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Full Name</label>
                    <input
                      id="sup-name"
                      type="text"
                      required
                      value={supportForm.submitterName}
                      onChange={(e) => setSupportForm({ ...supportForm, submitterName: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-email" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Email Address</label>
                    <input
                      id="sup-email"
                      type="email"
                      required
                      value={supportForm.email}
                      onChange={(e) => setSupportForm({ ...supportForm, email: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                  </div>
                  <div>
                    <label htmlFor="sup-subject" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Inquiry / Hospital Onboarding Request</label>
                    <textarea
                      id="sup-subject"
                      rows={3}
                      required
                      value={supportForm.subject}
                      onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 transition-colors"
                  >
                    Submit Support Ticket
                  </button>
                  {supportStatus && (
                    <p className={`text-xs font-medium ${supportStatus.type === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'}`}>
                      {supportStatus.text}
                    </p>
                  )}
                </form>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#071A2B] py-8">
        <div className="max-w-[1320px] mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p className="font-semibold text-[#071A2B] dark:text-white">
            Bharat HealthConnect · One Nation. One Connected Healthcare Ecosystem.
          </p>
          <p>
            Development Preview · Synthetic Healthcare Data Only · Not Certified for Clinical Use
          </p>
        </div>
      </footer>
      <EmergencySosButton variant="floating" />
    </div>
  );
}
