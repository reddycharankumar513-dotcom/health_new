import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  Copy,
  LocateFixed,
  MapPin,
  PhoneCall,
  Share2,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { EMERGENCY_WORKFLOW_SEQUENCE, isTerminalEmergencyStatus } from '../../utils/domainRules';
import type {
  AmbulanceLocation,
  DispatchAttempt,
  EmergencyCategory,
  EmergencyNotification,
  EmergencyRequest,
  HospitalEmergencyUnit,
} from '../../types/healthcare';
import { EmergencyTrackingMap } from './EmergencyTrackingMap';

export function EmergencySosButton({
  variant = 'topbar',
  className = '',
}: {
  variant?: 'topbar' | 'hero' | 'floating';
  className?: string;
}) {
  const { triggerSosActivation } = useAppStore();

  if (variant === 'hero') {
    return (
      <button
        type="button"
        onClick={() => triggerSosActivation()}
        data-testid="global-sos-trigger-hero"
        className={`inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 ${className}`}
      >
        <ShieldAlert className="w-4 h-4 animate-pulse" />
        <span>Emergency SOS</span>
      </button>
    );
  }

  if (variant === 'floating') {
    return (
      <button
        type="button"
        onClick={() => triggerSosActivation()}
        data-testid="global-sos-trigger-floating"
        aria-label="Activate Emergency SOS Ambulance Dispatch"
        className={`sm:hidden fixed bottom-5 left-4 z-40 inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-lg border-2 border-white/90 dark:border-slate-900 transition-transform active:scale-95 whitespace-nowrap ${className}`}
      >
        <ShieldAlert className="w-4 h-4 animate-pulse" />
        <span>SOS</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => triggerSosActivation()}
      data-testid="global-sos-trigger"
      aria-label="Activate Emergency SOS Ambulance Dispatch"
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 ${className}`}
    >
      <ShieldAlert className="w-3.5 h-3.5" />
      <span>SOS</span>
    </button>
  );
}

interface SosDetailResponse {
  emergencyRequest: EmergencyRequest;
  ambulanceLocation: AmbulanceLocation | null;
  attempts: DispatchAttempt[];
  hospitalUnit: HospitalEmergencyUnit | null;
  notifications: EmergencyNotification[];
}

interface GpsSnapshot {
  status: 'idle' | 'requesting' | 'captured' | 'unavailable';
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  error?: string;
}

export function GlobalSosModal() {
  const qc = useQueryClient();
  const {
    sosModalOpen,
    setSosModalOpen,
    sosAutoTriggerSeq,
    activeSosRequestId,
    setActiveSosRequestId,
    firebaseUser,
  } = useAppStore();

  const [requestedFor, setRequestedFor] = useState<'self' | 'other'>('self');
  const [patientName, setPatientName] = useState(firebaseUser?.displayName || 'Emergency Caller');
  const [relationshipNote, setRelationshipNote] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [emergencyCategory, setEmergencyCategory] = useState<EmergencyCategory>('cardiac');
  const [severity, setSeverity] = useState<'critical' | 'urgent'>('critical');
  const [city, setCity] = useState('Bengaluru');
  const [locationNote, setLocationNote] = useState('');
  const [gpsState, setGpsState] = useState<GpsSnapshot>({
    status: 'idle',
    lat: null,
    lng: null,
    accuracyMeters: null,
  });
  const [notifyContactsAuthorized, setNotifyContactsAuthorized] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [graceRemainingSec, setGraceRemainingSec] = useState(0);
  const [autoActivating, setAutoActivating] = useState(false);

  const idempotencyRef = useRef<string>('');
  const lastHandledSeqRef = useRef<number>(0);

  const requestGpsCoords = useCallback((): Promise<GpsSnapshot> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        const snap: GpsSnapshot = {
          status: 'unavailable',
          lat: null,
          lng: null,
          accuracyMeters: null,
          error: 'GPS hardware unavailable. Enter manual pickup address below.',
        };
        setGpsState(snap);
        resolve(snap);
        return;
      }

      setGpsState((prev) => ({ ...prev, status: 'requesting', error: undefined }));
      let settled = false;
      const fallbackTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          const snap: GpsSnapshot = {
            status: 'unavailable',
            lat: null,
            lng: null,
            accuracyMeters: null,
            error: 'GPS timed out. SOS logged immediately — enter landmark below to dispatch.',
          };
          setGpsState(snap);
          resolve(snap);
        }
      }, 3600);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (settled) return;
          settled = true;
          clearTimeout(fallbackTimer);
          const snap: GpsSnapshot = {
            status: 'captured',
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
            accuracyMeters: Math.round(pos.coords.accuracy || 15),
          };
          setGpsState(snap);
          resolve(snap);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(fallbackTimer);
          const snap: GpsSnapshot = {
            status: 'unavailable',
            lat: null,
            lng: null,
            accuracyMeters: null,
            error:
              err.code === 1
                ? 'Location permission denied. Enter landmark or street address below.'
                : 'GPS signal unavailable. Enter manual pickup address below.',
          };
          setGpsState(snap);
          resolve(snap);
        },
        { enableHighAccuracy: true, timeout: 3500, maximumAge: 15_000 }
      );
    });
  }, []);

  const { data: activeDetail } = useQuery<SosDetailResponse>({
    queryKey: ['sos-detail', activeSosRequestId],
    queryFn: () =>
      apiRequest<SosDetailResponse>(`/emergency/sos/${activeSosRequestId}`, {
        allowUnregistered: !firebaseUser,
      }),
    enabled: Boolean(sosModalOpen && activeSosRequestId),
    refetchInterval: 4000,
  });

  // Sync editable details when an active SOS loads
  useEffect(() => {
    const req = activeDetail?.emergencyRequest;
    if (!req) return;
    setRequestedFor(req.requestedFor);
    setPatientName(req.patientName);
    setRelationshipNote(req.relationshipNote || '');
    setContactPhone(req.contactPhone || '');
    setEmergencyCategory(req.emergencyCategory);
    setSeverity(req.severity);
    setCity(req.city);
    setNotifyContactsAuthorized(Boolean(req.notifyContactsAuthorized));
  }, [activeDetail?.emergencyRequest?.id]);

  // SSE subscription while modal is open so status & live GPS update instantaneously
  useEffect(() => {
    if (!sosModalOpen || !activeSosRequestId) return;
    const es = new EventSource('/api/v1/emergency/stream');
    const refresh = () => {
      qc.invalidateQueries({ queryKey: ['sos-detail', activeSosRequestId] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    };
    es.addEventListener('ambulance_assigned', refresh);
    es.addEventListener('dispatch_escalated', refresh);
    es.addEventListener('ambulance_location_updated', refresh);
    es.addEventListener('trip_stage_updated', refresh);
    es.addEventListener('hospital_acknowledged', refresh);
    es.addEventListener('sos_cancelled', refresh);
    es.addEventListener('sos_details_updated', refresh);
    es.addEventListener('sos_location_updated', refresh);
    return () => es.close();
  }, [sosModalOpen, activeSosRequestId, qc]);

  // Accidental cancellation grace countdown display (does NOT delay dispatch)
  useEffect(() => {
    const req = activeDetail?.emergencyRequest;
    if (!req?.graceExpiresAt || isTerminalEmergencyStatus(req.status)) {
      setGraceRemainingSec(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((new Date(req.graceExpiresAt!).getTime() - Date.now()) / 1000));
      setGraceRemainingSec(diff);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [activeDetail?.emergencyRequest?.graceExpiresAt, activeDetail?.emergencyRequest?.status]);

  const triggerSosMutation = useMutation({
    mutationFn: async (gpsOverride?: GpsSnapshot) => {
      if (!idempotencyRef.current) {
        idempotencyRef.current = `sos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      }
      const snap = gpsOverride || gpsState;
      const hasCoords = snap.lat !== null && snap.lng !== null;
      return apiRequest<{ emergencyRequest: EmergencyRequest; notice: string }>('/emergency/sos', {
        method: 'POST',
        allowUnregistered: !firebaseUser,
        body: JSON.stringify({
          idempotencyKey: idempotencyRef.current,
          requestedFor,
          patientName: (firebaseUser?.displayName || patientName || 'Emergency Patient').trim(),
          relationshipNote: requestedFor === 'other' ? relationshipNote : undefined,
          contactPhone: contactPhone.trim() || undefined,
          emergencyCategory,
          severity,
          city,
          locationNote:
            locationNote.trim() ||
            (hasCoords ? `GPS (${snap.lat}, ${snap.lng}) · ${city}` : ''),
          lat: snap.lat,
          lng: snap.lng,
          accuracyMeters: snap.accuracyMeters,
          locationSource: hasCoords ? 'gps' : 'manual',
          notifyContactsAuthorized,
        }),
      });
    },
    onSuccess: (res) => {
      idempotencyRef.current = '';
      setAutoActivating(false);
      setActiveSosRequestId(res.emergencyRequest.id);
      setNotice(res.notice);
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => {
      idempotencyRef.current = '';
      setAutoActivating(false);
      setNotice(err instanceof Error ? err.message : 'Unable to initiate SOS request.');
    },
  });

  // Automatically initiate emergency SOS + GPS capture whenever a red SOS button activates
  useEffect(() => {
    if (!sosModalOpen || sosAutoTriggerSeq <= lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = sosAutoTriggerSeq;

    const currentReq = activeDetail?.emergencyRequest;
    const hasLiveActiveSos = Boolean(
      activeSosRequestId && (!currentReq || !isTerminalEmergencyStatus(currentReq.status))
    );
    if (hasLiveActiveSos) {
      return;
    }

    let cancelled = false;
    setActiveSosRequestId(null);
    setLocationNote('');
    setNotice('SOS Activated: capturing GPS location and alerting verified nearby ambulances...');
    setAutoActivating(true);
    idempotencyRef.current = `sos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    requestGpsCoords().then((snap) => {
      if (cancelled) return;
      triggerSosMutation.mutate(snap);
    });

    return () => {
      cancelled = true;
    };
  }, [
    sosModalOpen,
    sosAutoTriggerSeq,
    activeSosRequestId,
    activeDetail?.emergencyRequest,
    requestGpsCoords,
    setActiveSosRequestId,
  ]);

  const manualLocationMutation = useMutation({
    mutationFn: (override?: { lat?: number | null; lng?: number | null; accuracy?: number | null; source?: 'gps' | 'manual'; note?: string }) =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(
        `/emergency/sos/${activeSosRequestId}/location`,
        {
          method: 'PATCH',
          allowUnregistered: !firebaseUser,
          body: JSON.stringify({
            city,
            locationNote:
              override?.note ||
              locationNote.trim() ||
              (override?.lat ? `GPS (${override.lat}, ${override.lng}) · ${city}` : `Manual Pin: ${city}`),
            lat: override?.lat !== undefined ? override.lat : gpsState.lat,
            lng: override?.lng !== undefined ? override.lng : gpsState.lng,
            accuracyMeters: override?.accuracy !== undefined ? override.accuracy : gpsState.accuracyMeters,
            locationSource: override?.source || (gpsState.lat !== null ? 'gps' : 'manual'),
          }),
        }
      ),
    onSuccess: () => {
      setNotice('Location captured and nearby eligible ambulance operators alerted.');
      qc.invalidateQueries({ queryKey: ['sos-detail', activeSosRequestId] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Unable to update pickup location.');
    },
  });

  const updateDetailsMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(
        `/emergency/sos/${activeSosRequestId}/details`,
        {
          method: 'PATCH',
          allowUnregistered: !firebaseUser,
          body: JSON.stringify({
            requestedFor,
            patientName: patientName.trim() || 'Emergency Patient',
            relationshipNote: requestedFor === 'other' ? relationshipNote : '',
            contactPhone: contactPhone.trim() || undefined,
            emergencyCategory,
            severity,
            notifyContactsAuthorized,
            trackingSecret: activeDetail?.emergencyRequest.trackingSecret,
          }),
        }
      ),
    onSuccess: (res) => {
      setNotice(
        `Updated emergency details for ${res.emergencyRequest.patientName} (${res.emergencyRequest.requestedFor}). Receiving ED: ${res.emergencyRequest.targetHospitalName}.`
      );
      qc.invalidateQueries({ queryKey: ['sos-detail', activeSosRequestId] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Could not update SOS details.');
    },
  });

  const cancelSosMutation = useMutation({
    mutationFn: (reason: string) =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(
        `/emergency/sos/${activeSosRequestId}/cancel`,
        {
          method: 'POST',
          allowUnregistered: !firebaseUser,
          body: JSON.stringify({
            reason,
            trackingSecret: activeDetail?.emergencyRequest.trackingSecret,
          }),
        }
      ),
    onSuccess: () => {
      setNotice('SOS cancelled and live GPS location sharing stopped.');
      qc.invalidateQueries({ queryKey: ['sos-detail', activeSosRequestId] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => {
      setNotice(err instanceof Error ? err.message : 'Could not cancel request.');
    },
  });

  if (!sosModalOpen) return null;

  const activeReq = activeDetail?.emergencyRequest;
  const sharePath = activeReq ? `${window.location.origin}/track/${activeReq.shareToken}` : '';
  const currentStepIdx = activeReq ? EMERGENCY_WORKFLOW_SEQUENCE.indexOf(activeReq.status) : -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Emergency SOS & Live Ambulance Dispatch"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border-2 border-red-600 shadow-2xl overflow-hidden my-auto">
        <div className="bg-red-600 text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <div>
              <h2 className="text-base font-bold">Emergency SOS & Immediate Ambulance Dispatch</h2>
              <p className="text-[11px] text-red-100">
                Auto-initiated on SOS activation · No login or payment required · Helplines 112 / 108
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="tel:112"
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white text-red-700 text-xs font-bold hover:bg-red-50"
            >
              <PhoneCall className="w-3.5 h-3.5" /> Call 112
            </a>
            <button
              type="button"
              onClick={() => setSosModalOpen(false)}
              aria-label="Close SOS modal"
              className="p-1.5 rounded-lg hover:bg-red-700 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 max-h-[85vh] overflow-y-auto space-y-4">
          {notice && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-900 dark:text-amber-200">
              {notice}
            </div>
          )}

          {!activeReq ? (
            autoActivating || triggerSosMutation.isPending ? (
              <div
                data-testid="sos-auto-activating"
                className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 space-y-3 text-center"
              >
                <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-red-600 text-white mx-auto">
                  <LocateFixed className="w-6 h-6 animate-pulse" />
                </div>
                <h3 className="text-base font-bold text-red-900 dark:text-red-100">
                  Initiating Emergency SOS Request...
                </h3>
                <p className="text-xs text-red-700 dark:text-red-300 max-w-md mx-auto">
                  Capturing GPS coordinates and accuracy, checking verified ambulance availability, and alerting eligible operators.
                </p>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  triggerSosMutation.mutate(undefined);
                }}
                className="space-y-4"
              >
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold flex items-center gap-1.5">
                      <LocateFixed className="w-4 h-4 text-[#2563EB]" />
                      <span>
                        {gpsState.status === 'captured'
                          ? `GPS Captured: ${gpsState.lat}, ${gpsState.lng} (±${gpsState.accuracyMeters}m)`
                          : gpsState.status === 'requesting'
                          ? 'Requesting browser GPS coordinates...'
                          : 'GPS Unavailable — Manual Address Entry Ready'}
                      </span>
                    </p>
                    {gpsState.error && <p className="text-amber-700 dark:text-amber-300">{gpsState.error}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void requestGpsCoords()}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:border-[#2563EB] shrink-0"
                  >
                    Refresh GPS
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setRequestedFor('self')}
                    className={`p-3 rounded-xl border text-left text-xs font-semibold transition-colors ${
                      requestedFor === 'self'
                        ? 'border-red-600 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Emergency for Myself
                  </button>
                  <button
                    type="button"
                    onClick={() => setRequestedFor('other')}
                    className={`p-3 rounded-xl border text-left text-xs font-semibold transition-colors ${
                      requestedFor === 'other'
                        ? 'border-red-600 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Request for Another Person
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="modal-sos-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {requestedFor === 'self' ? 'Your Name' : 'Patient Name'}
                    </label>
                    <input
                      id="modal-sos-name"
                      type="text"
                      required
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                  </div>
                  {requestedFor === 'other' ? (
                    <div>
                      <label htmlFor="modal-sos-rel" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Relationship / Bystander Note
                      </label>
                      <input
                        id="modal-sos-rel"
                        type="text"
                        placeholder="e.g., Father, Co-worker, Bystander"
                        value={relationshipNote}
                        onChange={(e) => setRelationshipNote(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                      />
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="modal-sos-phone" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Callback Phone (Optional)
                      </label>
                      <input
                        id="modal-sos-phone"
                        type="tel"
                        placeholder="+91-98..."
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="modal-sos-cat" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Emergency Type
                    </label>
                    <select
                      id="modal-sos-cat"
                      value={emergencyCategory}
                      onChange={(e) => setEmergencyCategory(e.target.value as EmergencyCategory)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="cardiac">Cardiac / Chest Pain (ALS)</option>
                      <option value="trauma">Road Accident / Trauma</option>
                      <option value="neuro_stroke">Stroke / Unconscious</option>
                      <option value="respiratory">Severe Breathing Distress</option>
                      <option value="obstetric">Obstetric / Pregnancy</option>
                      <option value="general_emergency">Other Medical Emergency</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="modal-sos-sev" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Priority Level
                    </label>
                    <select
                      id="modal-sos-sev"
                      value={severity}
                      onChange={(e) => setSeverity(e.target.value as 'critical' | 'urgent')}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="critical">Critical (ALS / ICU Preferred)</option>
                      <option value="urgent">Urgent (BLS / Rapid Transit)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="modal-sos-city" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      City
                    </label>
                    <select
                      id="modal-sos-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="Bengaluru">Bengaluru</option>
                      <option value="Hyderabad">Hyderabad</option>
                      <option value="New Delhi">New Delhi</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="modal-sos-loc" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Pickup Landmark / Street Address {gpsState.status === 'captured' ? '(Optional with GPS)' : '(Required when GPS unavailable)'}
                  </label>
                  <input
                    id="modal-sos-loc"
                    type="text"
                    required={gpsState.lat === null}
                    placeholder="e.g., Near Indiranagar Metro Station Pillar 42, 100 Feet Road"
                    value={locationNote}
                    onChange={(e) => setLocationNote(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={notifyContactsAuthorized}
                    onChange={(e) => setNotifyContactsAuthorized(e.target.checked)}
                  />
                  <span>Authorize time-limited status & live location sharing with configured emergency contacts</span>
                </label>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={triggerSosMutation.isPending}
                    data-testid="confirm-activate-sos-btn"
                    className="flex-1 py-3 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition-colors disabled:opacity-60"
                  >
                    {triggerSosMutation.isPending
                      ? 'Activating SOS & Alerting Ambulances...'
                      : 'Activate Emergency SOS & Alert Nearby Ambulances'}
                  </button>
                  <a
                    href="tel:108"
                    className="px-4 py-3 rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <PhoneCall className="w-4 h-4" /> Call 108
                  </a>
                </div>
              </form>
            )
          ) : (
            <div className="space-y-4">
              {/* Accidental Activation Quick Cancel (never delays dispatch!) */}
              {!isTerminalEmergencyStatus(activeReq.status) && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs">
                    <p className="font-bold text-red-800 dark:text-red-200">
                      Request {activeReq.id} · Status: {activeReq.status.replace(/_/g, ' ').toUpperCase()}
                    </p>
                    <p className="text-red-700 dark:text-red-300 mt-0.5">
                      {activeReq.status === 'providers_alerted'
                        ? 'Alert sent to eligible ambulance operators. Confirmed dispatch happens once an operator accepts.'
                        : activeReq.status === 'location_unavailable'
                        ? 'GPS unavailable. Enter manual pickup address below to alert nearby ambulances immediately.'
                        : graceRemainingSec > 0
                        ? `Accidental tap? Instant cancellation available (${graceRemainingSec}s priority window) without delaying dispatch.`
                        : 'Ambulance dispatch coordination is live.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => cancelSosMutation.mutate(graceRemainingSec > 0 ? 'Accidental activation cancelled' : 'User cancelled emergency request')}
                    disabled={cancelSosMutation.isPending}
                    data-testid="cancel-sos-btn"
                    className="px-3.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-red-300 dark:border-red-700 text-red-700 dark:text-red-300 text-xs font-bold hover:bg-red-100 shrink-0"
                  >
                    {graceRemainingSec > 0 ? `Cancel Accidental SOS (${graceRemainingSec}s)` : 'Cancel SOS Request'}
                  </button>
                </div>
              )}

              {/* Location capture / manual fallback */}
              {activeReq.status === 'location_unavailable' && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" /> Location Unavailable — Enter Pickup Address Now
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        const snap = await requestGpsCoords();
                        if (snap.lat !== null && snap.lng !== null) {
                          manualLocationMutation.mutate({
                            lat: snap.lat,
                            lng: snap.lng,
                            accuracy: snap.accuracyMeters,
                            source: 'gps',
                            note: `GPS (${snap.lat}, ${snap.lng}) · ${city}`,
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-400 bg-white dark:bg-slate-900 text-[11px] font-semibold"
                    >
                      <LocateFixed className="w-3 h-3 text-[#2563EB]" /> Retry GPS
                    </button>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      aria-label="Pickup city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-amber-300 bg-white dark:bg-slate-900"
                    >
                      <option value="Bengaluru">Bengaluru</option>
                      <option value="Hyderabad">Hyderabad</option>
                      <option value="New Delhi">New Delhi</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Enter street address or landmark..."
                      value={locationNote}
                      onChange={(e) => setLocationNote(e.target.value)}
                      data-testid="sos-manual-location-input"
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-amber-300 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={locationNote.trim().length < 3 || manualLocationMutation.isPending}
                      onClick={() => manualLocationMutation.mutate(undefined)}
                      data-testid="sos-save-dispatch-btn"
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white disabled:opacity-50"
                    >
                      Save & Dispatch
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Workflow Timeline */}
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  {EMERGENCY_WORKFLOW_SEQUENCE.map((step, i) => {
                    const done = currentStepIdx >= i;
                    const current = activeReq.status === step;
                    return (
                      <div key={step} className="flex items-center gap-1">
                        <div
                          className={`px-2 py-1 rounded text-[10px] font-semibold whitespace-nowrap ${
                            current
                              ? 'bg-red-600 text-white'
                              : done
                              ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {step.replace(/_/g, ' ')}
                        </div>
                        {i < EMERGENCY_WORKFLOW_SEQUENCE.length - 1 && (
                          <span className="text-slate-300 dark:text-slate-600 text-[10px]">→</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Live Editable Request Details (Self vs Another Person + Category) */}
              {!isTerminalEmergencyStatus(activeReq.status) && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">Patient & Emergency Details (Updates Live Without Delaying Dispatch)</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRequestedFor('self')}
                        className={`px-2.5 py-1 rounded-md font-semibold border ${
                          requestedFor === 'self'
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        For Myself
                      </button>
                      <button
                        type="button"
                        onClick={() => setRequestedFor('other')}
                        className={`px-2.5 py-1 rounded-md font-semibold border ${
                          requestedFor === 'other'
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        For Another Person
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      aria-label="Patient name"
                      placeholder="Patient Name"
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    {requestedFor === 'other' ? (
                      <input
                        type="text"
                        aria-label="Relationship or bystander note"
                        placeholder="Relation (e.g., Father)"
                        value={relationshipNote}
                        onChange={(e) => setRelationshipNote(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    ) : (
                      <input
                        type="tel"
                        aria-label="Callback phone"
                        placeholder="Callback Phone"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    )}
                    <select
                      aria-label="Emergency type"
                      value={emergencyCategory}
                      onChange={(e) => setEmergencyCategory(e.target.value as EmergencyCategory)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="cardiac">Cardiac / Chest Pain</option>
                      <option value="trauma">Road Trauma</option>
                      <option value="neuro_stroke">Stroke / Unconscious</option>
                      <option value="respiratory">Respiratory Distress</option>
                      <option value="obstetric">Obstetric</option>
                      <option value="general_emergency">General Emergency</option>
                    </select>
                    <button
                      type="button"
                      disabled={updateDetailsMutation.isPending}
                      onClick={() => updateDetailsMutation.mutate()}
                      data-testid="update-sos-details-btn"
                      className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
                    >
                      {updateDetailsMutation.isPending ? 'Saving...' : 'Update Details'}
                    </button>
                  </div>
                </div>
              )}

              {/* Assignment & Hospital Summary */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <Ambulance className="w-4 h-4 text-[#2563EB]" />
                    <span>Ambulance Assignment</span>
                  </p>
                  {activeReq.ambulanceId ? (
                    <>
                      <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                        Confirmed: {activeReq.assignedCallSign} · Driver {activeReq.driverName}
                      </p>
                      <p className="text-slate-500">
                        {activeReq.etaMinutes ? `Estimated arrival: ~${activeReq.etaMinutes} min` : 'Calculating route time via GPS'}
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-600 dark:text-slate-300">
                      {(activeDetail?.attempts || []).filter((a) => a.status === 'alerted').length > 0
                        ? `Alert sent to ${(activeDetail?.attempts || []).filter((a) => a.status === 'alerted').length} nearby ambulance unit(s) — awaiting operator acceptance.`
                        : `Current status: ${activeReq.status.replace(/_/g, ' ')}`}
                    </p>
                  )}
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-[#0D9488]" />
                    <span>Matched Receiving Hospital ED</span>
                  </p>
                  <p className="font-semibold">{activeReq.targetHospitalName}</p>
                  <p className="text-slate-500">{activeReq.hospitalSelectionReason}</p>
                  <p className={activeReq.hospitalAcknowledged ? 'text-emerald-700 dark:text-emerald-300 font-semibold' : 'text-amber-700 dark:text-amber-300'}>
                    {activeReq.hospitalAcknowledged
                      ? `ED Acknowledged by ${activeReq.hospitalAckBy}`
                      : 'Hospital ED pre-alerted · awaiting staff acknowledgement'}
                  </p>
                </div>
              </div>

              {/* Live Map */}
              <EmergencyTrackingMap
                pickupLat={activeReq.lat}
                pickupLng={activeReq.lng}
                pickupLabel={`SOS Pickup: ${activeReq.locationNote || activeReq.city}`}
                ambulanceLocation={activeDetail?.ambulanceLocation || null}
                ambulanceCallSign={activeReq.assignedCallSign}
                hospitalLat={activeDetail?.hospitalUnit?.lat ?? null}
                hospitalLng={activeDetail?.hospitalUnit?.lng ?? null}
                hospitalName={activeReq.targetHospitalName}
                encodedPolyline={activeReq.routeEncodedPolyline}
                etaMinutes={activeReq.etaMinutes}
                locationSharingActive={activeReq.locationSharingActive}
                heightClassName="h-[260px]"
              />

              {/* Time-Limited Emergency Contact Share Link */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold flex items-center gap-1.5">
                    <Share2 className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>Time-Limited Emergency Contact Link (No Medical Records Exposed)</span>
                  </p>
                  <p className="font-mono text-[11px] text-slate-500 truncate">{sharePath}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(sharePath);
                      setCopiedShare(true);
                      setTimeout(() => setCopiedShare(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    {copiedShare ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedShare ? 'Copied' : 'Copy Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSosRequestId(null);
                      setNotice(null);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    <MapPin className="w-3.5 h-3.5" /> Prepare Custom SOS
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
