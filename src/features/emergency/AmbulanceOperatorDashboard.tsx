import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ambulance,
  BellRing,
  CheckCircle2,
  ExternalLink,
  LocateFixed,
  Navigation,
  PhoneCall,
  Power,
  ShieldCheck,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { isTerminalEmergencyStatus } from '../../utils/domainRules';
import type {
  AmbulanceDriver,
  AmbulanceLocation,
  AmbulanceTrip,
  AmbulanceUnit,
  DispatchAttempt,
  EmergencyRequest,
  HospitalEmergencyUnit,
} from '../../types/healthcare';
import { EmergencyTrackingMap } from './EmergencyTrackingMap';

interface EmergencyOverviewPayload {
  hospitalEmergencyUnits: HospitalEmergencyUnit[];
  ambulances: AmbulanceUnit[];
  ambulanceDrivers: AmbulanceDriver[];
  ambulanceLocations: AmbulanceLocation[];
  requests: EmergencyRequest[];
  dispatchAttempts: DispatchAttempt[];
  trips: AmbulanceTrip[];
}

function playEmergencyChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [880, 1174.66, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.08, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.15);
    });
  } catch {
    // Browser autoplay guard when user hasn't interacted yet
  }
}

export function AmbulanceOperatorDashboard() {
  const qc = useQueryClient();
  const { demoRole, setDemoRole } = useAppStore();

  const [selectedAmbulanceId, setSelectedAmbulanceId] = useState<string>('amb-1');
  const [audioEnabled, setAudioEnabled] = useState<boolean>(true);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [manualLat, setManualLat] = useState<string>('12.9742');
  const [manualLng, setManualLng] = useState<string>('77.6285');
  const [gpsAccuracy, setGpsAccuracy] = useState<number>(11);
  const prevAlertIdsRef = useRef<Set<string>>(new Set());

  const { data } = useQuery<EmergencyOverviewPayload>({
    queryKey: ['emergency-overview', demoRole],
    queryFn: () => apiRequest<EmergencyOverviewPayload>('/emergency/overview'),
    refetchInterval: 4000,
  });

  // SSE real-time dispatch & GPS updates
  useEffect(() => {
    const es = new EventSource('/api/v1/emergency/stream');
    const refresh = () => qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    es.addEventListener('sos_created', refresh);
    es.addEventListener('ambulance_assigned', refresh);
    es.addEventListener('dispatch_escalated', refresh);
    es.addEventListener('ambulance_location_updated', refresh);
    es.addEventListener('trip_stage_updated', refresh);
    es.addEventListener('hospital_acknowledged', refresh);
    es.addEventListener('sos_cancelled', refresh);
    es.addEventListener('ambulance_status_changed', refresh);
    return () => es.close();
  }, [qc]);

  const ambulances = data?.ambulances || [];
  const selectedAmb = ambulances.find((a) => a.id === selectedAmbulanceId) || ambulances[0];
  const driver = data?.ambulanceDrivers.find((d) => d.id === selectedAmb?.driverId);
  const selectedLoc = data?.ambulanceLocations.find((l) => l.ambulanceId === selectedAmb?.id);

  // Alert sound when new incoming alerted attempt appears
  const incomingAlerts = (data?.dispatchAttempts || [])
    .filter((a) => a.status === 'alerted')
    .sort((a, b) => {
      if (a.ambulanceId === selectedAmb?.id && b.ambulanceId !== selectedAmb?.id) return -1;
      if (b.ambulanceId === selectedAmb?.id && a.ambulanceId !== selectedAmb?.id) return 1;
      return a.priorityRank - b.priorityRank;
    });
  useEffect(() => {
    const currentIds = new Set(incomingAlerts.map((a) => a.id));
    let hasNew = false;
    for (const id of currentIds) {
      if (!prevAlertIdsRef.current.has(id)) {
        hasNew = true;
      }
    }
    if (hasNew && prevAlertIdsRef.current.size > 0 && audioEnabled) {
      playEmergencyChime();
    }
    prevAlertIdsRef.current = currentIds;
  }, [incomingAlerts, audioEnabled]);

  useEffect(() => {
    if (selectedLoc) {
      setManualLat(String(selectedLoc.lat));
      setManualLng(String(selectedLoc.lng));
      setGpsAccuracy(selectedLoc.accuracyMeters);
    }
  }, [selectedLoc?.ambulanceId]);

  const toggleOnlineMutation = useMutation({
    mutationFn: (online: boolean) =>
      apiRequest<{ ambulance: AmbulanceUnit }>('/emergency/operator/toggle-online', {
        method: 'POST',
        body: JSON.stringify({ ambulanceId: selectedAmb?.id, online }),
      }),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Unit ${res.ambulance.callSign} is now ${res.ambulance.online ? 'ONLINE (Ready for SOS)' : 'OFFLINE'}.`,
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to toggle status' }),
  });

  const acceptMutation = useMutation({
    mutationFn: (attemptId: string) =>
      apiRequest<{ emergencyRequest: EmergencyRequest; trip: AmbulanceTrip }>(
        `/emergency/operator/attempts/${attemptId}/accept`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      if (res.emergencyRequest.ambulanceId) {
        setSelectedAmbulanceId(res.emergencyRequest.ambulanceId);
      }
      setNotice({
        type: 'ok',
        text: `CONFIRMED DISPATCH: Assigned ${res.emergencyRequest.assignedCallSign} to ${res.emergencyRequest.id}.`,
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Accept failed' }),
  });

  const declineMutation = useMutation({
    mutationFn: (attemptId: string) =>
      apiRequest<{ escalatedAttempt: DispatchAttempt | null }>(
        `/emergency/operator/attempts/${attemptId}/decline`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'Unit occupied or out of sector' }),
        }
      ),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: res.escalatedAttempt
          ? `Declined alert — auto-escalated to ${res.escalatedAttempt.callSign}.`
          : 'Declined alert — escalated to Control Room (no remaining units).',
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Decline failed' }),
  });

  const updateGpsMutation = useMutation({
    mutationFn: (coords: { lat: number; lng: number; accuracyMeters: number }) =>
      apiRequest<{ location: AmbulanceLocation }>(
        `/emergency/operator/ambulances/${selectedAmb?.id}/location`,
        {
          method: 'PATCH',
          body: JSON.stringify({ ...coords, speedKmh: 42 }),
        }
      ),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Live GPS broadcast updated: ${res.location.lat.toFixed(4)}, ${res.location.lng.toFixed(4)} (±${res.location.accuracyMeters}m).`,
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'GPS update failed' }),
  });

  const stageMutation = useMutation({
    mutationFn: (params: {
      requestId: string;
      nextStatus: 'en_route' | 'arrived_at_pickup' | 'patient_transport' | 'hospital_arrival' | 'completed';
    }) =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(
        `/emergency/requests/${params.requestId}/stage`,
        {
          method: 'PATCH',
          body: JSON.stringify({ nextStatus: params.nextStatus }),
        }
      ),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Trip stage updated to ${res.emergencyRequest.status.replace(/_/g, ' ').toUpperCase()}${
          res.emergencyRequest.status === 'completed' ? ' · Live location sharing stopped.' : ''
        }`,
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Stage transition failed' }),
  });

  const activeTripRequest = (data?.requests || []).find(
    (r) =>
      r.ambulanceId === selectedAmb?.id &&
      !isTerminalEmergencyStatus(r.status)
  );
  const activeTrip = data?.trips.find((t) => t.requestId === activeTripRequest?.id);
  const activeHospitalUnit = data?.hospitalEmergencyUnits.find(
    (u) => u.hospitalId === activeTripRequest?.targetHospitalId
  );

  const canOperate = demoRole === 'ambulance_operator' || demoRole === 'super_admin';

  const handleBrowserGpsPush = () => {
    if (!navigator.geolocation) {
      updateGpsMutation.mutate({
        lat: Number(manualLat) || 12.9742,
        lng: Number(manualLng) || 77.6285,
        accuracyMeters: gpsAccuracy,
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const acc = Math.round(pos.coords.accuracy || 12);
        setManualLat(String(lat));
        setManualLng(String(lng));
        setGpsAccuracy(acc);
        updateGpsMutation.mutate({ lat, lng, accuracyMeters: acc });
      },
      () => {
        updateGpsMutation.mutate({
          lat: Number(manualLat) || 12.9742,
          lng: Number(manualLng) || 77.6285,
          accuracyMeters: gpsAccuracy,
        });
      },
      { enableHighAccuracy: true, timeout: 5000 }
    );
  };

  const nextStageOptions: Array<{
    from: EmergencyRequest['status'];
    next: 'en_route' | 'arrived_at_pickup' | 'patient_transport' | 'hospital_arrival' | 'completed';
    label: string;
  }> = [
    { from: 'ambulance_assigned', next: 'en_route', label: 'Start En Route to Pickup' },
    { from: 'en_route', next: 'arrived_at_pickup', label: 'Mark Arrived at Pickup' },
    { from: 'arrived_at_pickup', next: 'patient_transport', label: 'Start Patient Transport to ED' },
    { from: 'patient_transport', next: 'hospital_arrival', label: 'Arrived at Receiving Hospital' },
    { from: 'hospital_arrival', next: 'completed', label: 'Complete Trip & Stop GPS Sharing' },
  ];
  const nextAction = activeTripRequest
    ? nextStageOptions.find((opt) => opt.from === activeTripRequest.status)
    : undefined;

  return (
    <div className="space-y-6">
      {!canOperate && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <p className="text-amber-900 dark:text-amber-200 font-medium">
            You are viewing in <strong>{demoRole}</strong> sandbox role. Switch to <strong>Ambulance Operator</strong> to toggle duty status, accept/decline alerts, and update trip stages.
          </p>
          <button
            type="button"
            onClick={() => setDemoRole('ambulance_operator')}
            className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold shrink-0"
          >
            Switch to Ambulance Operator
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Operator Header Bar: Unit Selector + Online Toggle + Audible Alert Control */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Ambulance className="w-6 h-6 text-[#2563EB]" />
          <div>
            <label htmlFor="operator-unit-select" className="block text-[11px] font-semibold text-slate-500">
              Active Ambulance Unit
            </label>
            <select
              id="operator-unit-select"
              value={selectedAmb?.id || ''}
              onChange={(e) => setSelectedAmbulanceId(e.target.value)}
              className="mt-0.5 px-3 py-1.5 text-sm font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            >
              {ambulances.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.callSign} · {a.vehicleType} ({a.city}) — {a.status}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              const next = !audioEnabled;
              setAudioEnabled(next);
              if (next) playEmergencyChime();
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold ${
              audioEnabled
                ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                : 'border-slate-200 dark:border-slate-700 text-slate-500'
            }`}
          >
            {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{audioEnabled ? 'Audible Alert ON' : 'Audible Alert Muted'}</span>
          </button>

          {selectedAmb && (
            <button
              type="button"
              onClick={() => toggleOnlineMutation.mutate(!selectedAmb.online)}
              disabled={toggleOnlineMutation.isPending}
              data-testid="operator-online-toggle"
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition-colors ${
                selectedAmb.online
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-slate-600 hover:bg-slate-700'
              }`}
            >
              <Power className="w-4 h-4" />
              <span>{selectedAmb.online ? 'ONLINE (Accepting Alerts)' : 'OFFLINE'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Unit Capabilities & Driver Verification Strip */}
      {selectedAmb && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <p className="text-slate-500 font-semibold">Vehicle Capabilities</p>
            <p className="text-sm font-bold">{selectedAmb.vehicleType} · {selectedAmb.callSign}</p>
            <p className="text-slate-600 dark:text-slate-300">{selectedAmb.capabilities.join(' · ')}</p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <p className="text-slate-500 font-semibold">Assigned Driver & License</p>
            <p className="text-sm font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
              <span>{driver?.name || selectedAmb.driverName}</span>
            </p>
            <p className="font-mono text-slate-500">
              DL: {driver?.licenseNumber || 'Verified'} · {driver?.phone || selectedAmb.driverPhone}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
            <p className="text-slate-500 font-semibold">Live Ambulance GPS Broadcast</p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                aria-label="Ambulance latitude"
                value={manualLat}
                onChange={(e) => setManualLat(e.target.value)}
                className="w-24 px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <input
                type="text"
                aria-label="Ambulance longitude"
                value={manualLng}
                onChange={(e) => setManualLng(e.target.value)}
                className="w-24 px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <button
                type="button"
                onClick={handleBrowserGpsPush}
                data-testid="operator-push-gps-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold"
              >
                <LocateFixed className="w-3.5 h-3.5" /> Update GPS
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Incoming Emergency Alerts Queue */}
        <div className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <BellRing className="w-4 h-4 text-red-600" />
              <span>Incoming Emergency Alerts ({incomingAlerts.length})</span>
            </h3>
          </div>

          {incomingAlerts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No pending alerts awaiting acceptance. Trigger an SOS or check active trip on the right.
            </p>
          ) : (
            <div className="space-y-3">
              {incomingAlerts.map((att) => {
                const req = data?.requests.find((r) => r.id === att.requestId);
                return (
                  <div
                    key={att.id}
                    className="p-4 rounded-xl border-2 border-red-300 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-red-700 dark:text-red-300">
                        {att.callSign} · Rank #{att.priorityRank}
                      </span>
                      <span className="font-semibold uppercase text-red-600">
                        {req?.severity || 'CRITICAL'} · {req?.emergencyCategory?.replace('_', ' ') || 'SOS'}
                      </span>
                    </div>
                    <p className="text-xs font-semibold">
                      Patient: {req?.patientName || 'Emergency Caller'} · {req?.locationNote}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                      Alerted: {new Date(att.alertedAt).toLocaleTimeString()} ·{' '}
                      {att.estimatedMinutes ? `ETA ~${att.estimatedMinutes} min` : att.distanceKm !== null ? `${att.distanceKm} km straight-line` : 'GPS pending'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Target Hospital: {req?.targetHospitalName}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => acceptMutation.mutate(att.id)}
                        disabled={acceptMutation.isPending}
                        data-testid={`accept-attempt-${att.id}`}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Accept & Lock Dispatch
                      </button>
                      <button
                        type="button"
                        onClick={() => declineMutation.mutate(att.id)}
                        disabled={declineMutation.isPending}
                        data-testid={`decline-attempt-${att.id}`}
                        className="inline-flex items-center justify-center gap-1 py-2 px-3 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold hover:bg-red-100"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Active Emergency Trip Management & Navigation */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Navigation className="w-4 h-4 text-[#0D9488]" />
              <span>Active Emergency Trip & Navigation</span>
            </h3>
            {activeTripRequest && (
              <span className="px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-[#22D3EE] text-xs font-mono font-bold">
                {activeTripRequest.status.replace(/_/g, ' ').toUpperCase()}
              </span>
            )}
          </div>

          {!activeTripRequest ? (
            <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500 text-center">
              No active assigned trip for {selectedAmb?.callSign}. Accept an incoming alert on the left or assign via Control Room.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-1">
                  <p className="text-slate-500 font-semibold">Pickup Location</p>
                  <p className="font-bold">{activeTripRequest.patientName}</p>
                  <p>{activeTripRequest.locationNote} ({activeTripRequest.city})</p>
                  {activeTripRequest.lat !== null && activeTripRequest.lng !== null && (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${activeTripRequest.lat},${activeTripRequest.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#22D3EE] font-semibold hover:underline pt-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Pickup Navigation
                    </a>
                  )}
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-1">
                  <p className="text-slate-500 font-semibold">Hospital Destination</p>
                  <p className="font-bold">{activeTripRequest.targetHospitalName}</p>
                  <p className={activeTripRequest.hospitalAcknowledged ? 'text-emerald-600 font-semibold' : 'text-amber-600'}>
                    {activeTripRequest.hospitalAcknowledged
                      ? `ED Acknowledged (${activeTripRequest.hospitalAckBy})`
                      : 'ED Awaiting Staff Acknowledgement'}
                  </p>
                  {activeTrip && (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${activeTrip.hospitalLat},${activeTrip.hospitalLng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#0D9488] font-semibold hover:underline pt-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Hospital Navigation
                    </a>
                  )}
                </div>
              </div>

              <EmergencyTrackingMap
                pickupLat={activeTripRequest.lat}
                pickupLng={activeTripRequest.lng}
                pickupLabel={activeTripRequest.locationNote}
                ambulanceLocation={selectedLoc || null}
                ambulanceCallSign={selectedAmb?.callSign}
                hospitalLat={activeHospitalUnit?.lat ?? null}
                hospitalLng={activeHospitalUnit?.lng ?? null}
                hospitalName={activeTripRequest.targetHospitalName}
                encodedPolyline={activeTripRequest.routeEncodedPolyline}
                etaMinutes={activeTripRequest.etaMinutes}
                locationSharingActive={activeTripRequest.locationSharingActive}
                heightClassName="h-[260px]"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {nextAction && (
                  <button
                    type="button"
                    onClick={() =>
                      stageMutation.mutate({
                        requestId: activeTripRequest.id,
                        nextStatus: nextAction.next,
                      })
                    }
                    disabled={stageMutation.isPending}
                    data-testid="advance-trip-stage-btn"
                    className="px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold"
                  >
                    {nextAction.label}
                  </button>
                )}
                {activeTripRequest.contactPhone && (
                  <a
                    href={`tel:${activeTripRequest.contactPhone}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    <PhoneCall className="w-3.5 h-3.5" /> Call Caller
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
