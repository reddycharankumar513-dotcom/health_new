import { Link } from 'react-router-dom';
import { Ambulance, ArrowLeft, MapPin, PhoneCall, ShieldAlert } from 'lucide-react';
import { EmergencySosButton } from '../features/emergency/GlobalSosTrigger';
import { EmergencyServicesBillingPanel } from '../features/emergency/EmergencyServicesBillingPanel';

export function PublicEmergencyPage() {
  return (
    <div className="min-h-screen bg-[#F4F8FC] text-[#071A2B] dark:bg-[#071A2B] dark:text-slate-100">
      <header className="border-b border-red-200 bg-white dark:border-red-900/50 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#DC2626] text-white">
              <Ambulance className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#DC2626]">
                Public Emergency Response · No Login Required
              </p>
              <h1 className="text-base font-bold sm:text-lg">Bharat HealthConnect Emergency SOS</h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="tel:112"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3 py-2 text-xs font-bold text-white hover:bg-red-700"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Call 112
            </a>
            <a
              href="tel:108"
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-[#DC2626] hover:bg-red-100"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Call 108 Ambulance
            </a>
            <EmergencySosButton />
            <Link
              to="/app"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Full Workspace
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-red-200 bg-white p-4 dark:border-red-900/50 dark:bg-[#0F2337]">
            <div className="flex items-center gap-2 text-xs font-bold text-[#DC2626]">
              <ShieldAlert className="h-4 w-4" />
              <span>Immediate Dispatch Resilience</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              Works for unregistered callers, offline fallback manual addresses, and without any payment gateway or login block.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F2337]">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0B4D8C] dark:text-sky-300">
              <MapPin className="h-4 w-4" />
              <span>GPS + Manual Address Capture</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              Requests live GPS coordinates and accuracy, or falls back smoothly to manual locality entry when GPS is denied.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F2337]">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F766E] dark:text-teal-300">
              <Ambulance className="h-4 w-4" />
              <span>Verified Hospital & Fleet Match</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              Distinguishes "Providers Alerted" from "Ambulance Assigned" until a verified operator accepts via atomic dispatch lock.
            </p>
          </div>
        </div>

        <EmergencyServicesBillingPanel mode="emergency" />
      </main>
    </div>
  );
}
