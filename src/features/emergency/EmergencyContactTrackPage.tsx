import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Ambulance, Clock, PhoneCall, ShieldCheck } from 'lucide-react';
import { EmergencyTrackingMap } from './EmergencyTrackingMap';
import type { EmergencyWorkflowStatus } from '../../types/healthcare';

interface ContactViewPayload {
  id: string;
  patientFirstName: string;
  status: EmergencyWorkflowStatus;
  city: string;
  pickupLocationNote: string;
  pickupLat: number | null;
  pickupLng: number | null;
  assignedCallSign: string | null;
  driverFirstName: string | null;
  targetHospitalName: string;
  hospitalLat: number | null;
  hospitalLng: number | null;
  hospitalAcknowledged: boolean;
  etaMinutes: number | null;
  locationSharingActive: boolean;
  ambulanceLocation: {
    lat: number;
    lng: number;
    accuracyMeters: number;
    updatedAt: string;
  } | null;
  shareExpiresAt: string;
  updatedAt: string;
  privacyNotice: string;
}

export function EmergencyContactTrackPage() {
  const { token } = useParams<{ token: string }>();
  const qc = useQueryClient();

  const { data, isLoading, error } = useQuery<ContactViewPayload>({
    queryKey: ['contact-track', token],
    queryFn: async () => {
      const resp = await fetch(`/api/v1/emergency/contact-view/${encodeURIComponent(token || '')}`);
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error((json as { error?: string }).error || 'Tracking link unavailable');
      }
      return json as ContactViewPayload;
    },
    enabled: Boolean(token),
    refetchInterval: 5000,
    retry: false,
  });

  useEffect(() => {
    if (!token) return;
    const es = new EventSource('/api/v1/emergency/stream');
    const refresh = () => qc.invalidateQueries({ queryKey: ['contact-track', token] });
    es.addEventListener('ambulance_assigned', refresh);
    es.addEventListener('ambulance_location_updated', refresh);
    es.addEventListener('trip_stage_updated', refresh);
    es.addEventListener('hospital_acknowledged', refresh);
    es.addEventListener('sos_cancelled', refresh);
    return () => es.close();
  }, [token, qc]);

  return (
    <div className="min-h-screen bg-[#F4F8FC] dark:bg-[#071A2B] text-[#071A2B] dark:text-slate-100">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2 font-bold text-sm">
          <Activity className="w-5 h-5 text-[#2563EB]" />
          <span>Bharat HealthConnect · Live Emergency Contact View</span>
        </Link>
        <a
          href="tel:112"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold"
        >
          <PhoneCall className="w-3.5 h-3.5" /> 112 / 108
        </a>
      </header>

      <main className="max-w-3xl mx-auto p-4 sm:p-6 space-y-5">
        {isLoading && (
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm">
            Loading time-limited emergency status...
          </div>
        )}

        {error && (
          <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200">
            {error instanceof Error ? error.message : 'Unable to open emergency link.'}
          </div>
        )}

        {data && (
          <>
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-red-600">
                    SOS Alert · {data.id}
                  </p>
                  <h1 className="text-xl font-bold mt-0.5">
                    Emergency Status for {data.patientFirstName} ({data.city})
                  </h1>
                </div>
                <span className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-mono text-xs font-bold">
                  {data.status.replace(/_/g, ' ').toUpperCase()}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <p className="text-slate-500">Pickup Sector</p>
                  <p className="font-semibold">{data.pickupLocationNote}</p>
                </div>
                <div>
                  <p className="text-slate-500 flex items-center gap-1">
                    <Ambulance className="w-3.5 h-3.5" /> Assigned Unit
                  </p>
                  <p className="font-semibold">
                    {data.assignedCallSign
                      ? `${data.assignedCallSign} (${data.driverFirstName || 'Driver'})`
                      : 'Awaiting operator confirmation'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Receiving Hospital ED</p>
                  <p className="font-semibold">{data.targetHospitalName}</p>
                  <p className="text-emerald-700 dark:text-emerald-300">
                    {data.hospitalAcknowledged ? 'Hospital ED acknowledged' : 'Hospital ED notified'}
                  </p>
                </div>
              </div>
            </div>

            <EmergencyTrackingMap
              pickupLat={data.pickupLat}
              pickupLng={data.pickupLng}
              pickupLabel="Emergency Pickup"
              ambulanceLocation={data.ambulanceLocation}
              ambulanceCallSign={data.assignedCallSign}
              hospitalLat={data.hospitalLat}
              hospitalLng={data.hospitalLng}
              hospitalName={data.targetHospitalName}
              etaMinutes={data.etaMinutes}
              locationSharingActive={data.locationSharingActive}
              heightClassName="h-[340px]"
            />

            <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs space-y-1 text-blue-900 dark:text-blue-200">
              <p className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Privacy & Time-Limited Access
              </p>
              <p>{data.privacyNotice}</p>
              <p className="font-mono flex items-center gap-1.5 pt-1">
                <Clock className="w-3.5 h-3.5" /> Link expires: {new Date(data.shareExpiresAt).toLocaleString()}
              </p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
