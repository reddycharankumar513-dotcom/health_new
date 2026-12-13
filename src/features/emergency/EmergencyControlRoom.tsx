import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Ambulance,
  Building2,
  CheckCircle2,
  Clock,
  Radio,
  ShieldAlert,
} from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { isRoleAllowed, isTerminalEmergencyStatus } from '../../utils/domainRules';
import type {
  AmbulanceAssignment,
  AmbulanceLocation,
  AmbulanceUnit,
  DispatchAttempt,
  EmergencyAuditLog,
  EmergencyNotification,
  EmergencyRequest,
  HospitalEmergencyUnit,
} from '../../types/healthcare';
import { EmergencyTrackingMap } from './EmergencyTrackingMap';

interface ControlRoomOverview {
  metrics: {
    activeSosCount: number;
    availableAmbulanceCount: number;
    assignedAmbulanceCount: number;
    unansweredCount: number;
    dispatchFailureCount: number;
    hospitalAckPendingCount: number;
    avgResponseMinutes: number | null;
  };
  requests: EmergencyRequest[];
  unansweredRequests: EmergencyRequest[];
  dispatchFailures: EmergencyRequest[];
  ambulances: AmbulanceUnit[];
  ambulanceLocations: AmbulanceLocation[];
  dispatchAttempts: DispatchAttempt[];
  assignments: AmbulanceAssignment[];
  hospitalEmergencyUnits: HospitalEmergencyUnit[];
  notifications: EmergencyNotification[];
  auditLogs: EmergencyAuditLog[];
}

export function EmergencyControlRoom() {
  const qc = useQueryClient();
  const { demoRole, setDemoRole } = useAppStore();
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [manualAmbSelection, setManualAmbSelection] = useState<Record<string, string>>({});

  const canAccessControlRoom =
    isRoleAllowed(demoRole, 'manage_super_admin') ||
    isRoleAllowed(demoRole, 'manage_hospital_beds') ||
    isRoleAllowed(demoRole, 'manage_ambulances');

  const { data, error } = useQuery<ControlRoomOverview>({
    queryKey: ['control-room-overview', demoRole],
    queryFn: () => apiRequest<ControlRoomOverview>('/emergency/control-room/overview'),
    enabled: canAccessControlRoom,
    refetchInterval: 4000,
    retry: false,
  });

  useEffect(() => {
    if (!canAccessControlRoom) return;
    const es = new EventSource('/api/v1/emergency/stream');
    const refresh = () => qc.invalidateQueries({ queryKey: ['control-room-overview'] });
    es.addEventListener('sos_created', refresh);
    es.addEventListener('ambulance_assigned', refresh);
    es.addEventListener('dispatch_escalated', refresh);
    es.addEventListener('ambulance_location_updated', refresh);
    es.addEventListener('trip_stage_updated', refresh);
    es.addEventListener('hospital_acknowledged', refresh);
    es.addEventListener('sos_cancelled', refresh);
    es.addEventListener('ambulance_status_changed', refresh);
    return () => es.close();
  }, [canAccessControlRoom, qc]);

  const manualDispatchMutation = useMutation({
    mutationFn: (params: { requestId: string; ambulanceId: string }) =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(
        '/emergency/control-room/manual-dispatch',
        {
          method: 'POST',
          body: JSON.stringify(params),
        }
      ),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Manual Control Room dispatch confirmed: ${res.emergencyRequest.assignedCallSign} → ${res.emergencyRequest.id}.`,
      });
      qc.invalidateQueries({ queryKey: ['control-room-overview'] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Manual dispatch failed' }),
  });

  const hospitalAckMutation = useMutation({
    mutationFn: (requestId: string) =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(
        `/emergency/hospital/requests/${requestId}/acknowledge`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Hospital ED acknowledged incoming patient for ${res.emergencyRequest.id}.`,
      });
      qc.invalidateQueries({ queryKey: ['control-room-overview'] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Hospital acknowledgement failed' }),
  });

  if (!canAccessControlRoom || error) {
    return (
      <div className="p-6 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3 text-xs">
        <p className="font-bold text-amber-900 dark:text-amber-200">
          Emergency Control Room is restricted to Super Admin, Hospital Admin, Hospital Staff, or Ambulance Operator roles.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setDemoRole('super_admin')}
            className="px-3.5 py-2 rounded-lg bg-[#2563EB] text-white font-semibold"
          >
            Switch to Super Admin
          </button>
          <button
            type="button"
            onClick={() => setDemoRole('hospital_admin')}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
          >
            Switch to Hospital Admin
          </button>
        </div>
      </div>
    );
  }

  const metrics = data?.metrics;
  const availableFleet = (data?.ambulances || []).filter((a) => a.online && a.status === 'available');
  const activeRequests = (data?.requests || []).filter((r) => !isTerminalEmergencyStatus(r.status));
  const primaryActive = activeRequests[0];
  const fleetMarkers = (data?.ambulances || []).map((amb) => ({
    ambulance: amb,
    location: data?.ambulanceLocations.find((l) => l.ambulanceId === amb.id),
  }));

  return (
    <div className="space-y-6">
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

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          { label: 'Active SOS', value: metrics?.activeSosCount ?? 0, tone: 'text-red-600' },
          { label: 'Available Fleet', value: metrics?.availableAmbulanceCount ?? 0, tone: 'text-emerald-600' },
          { label: 'Assigned / En Route', value: metrics?.assignedAmbulanceCount ?? 0, tone: 'text-[#2563EB]' },
          { label: 'Unanswered Alerts', value: metrics?.unansweredCount ?? 0, tone: 'text-amber-600' },
          { label: 'Dispatch Failures', value: metrics?.dispatchFailureCount ?? 0, tone: 'text-red-700' },
          { label: 'Hospital Ack Pending', value: metrics?.hospitalAckPendingCount ?? 0, tone: 'text-amber-700' },
          {
            label: 'Avg Response',
            value: metrics?.avgResponseMinutes !== null && metrics?.avgResponseMinutes !== undefined ? `${metrics.avgResponseMinutes}m` : '—',
            tone: 'text-[#0D9488]',
          },
        ].map((card) => (
          <div
            key={card.label}
            className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <p className="text-[11px] font-medium text-slate-500">{card.label}</p>
            <p className={`mt-1 text-2xl font-bold font-mono tabular-nums ${card.tone}`}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Live Multi-Unit Emergency Map */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Radio className="w-4 h-4 text-red-600" />
            <span>Live Emergency Control Room Map (Fleet + Incidents + Hospital EDs)</span>
          </h2>
          <span className="text-xs font-mono text-slate-500">
            Real-time SSE + Firestore Sync Active
          </span>
        </div>
        <EmergencyTrackingMap
          pickupLat={primaryActive?.lat ?? null}
          pickupLng={primaryActive?.lng ?? null}
          pickupLabel={primaryActive ? `${primaryActive.id}: ${primaryActive.locationNote}` : 'Active Sector'}
          locationSharingActive={true}
          fleetMarkers={fleetMarkers}
          hospitalUnits={data?.hospitalEmergencyUnits || []}
          heightClassName="h-[340px]"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Active & Unanswered SOS + Manual Dispatch Override */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-600" />
            <span>Active SOS Requests & Manual Dispatch Queue ({data?.requests.length ?? 0})</span>
          </h3>

          <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
            {(data?.requests || []).map((req) => {
              const needsDispatch =
                !req.ambulanceId &&
                !isTerminalEmergencyStatus(req.status);
              const selectedAmbForReq =
                manualAmbSelection[req.id] || availableFleet[0]?.id || '';

              return (
                <div
                  key={req.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-red-700 dark:text-red-300">
                      {req.id} · {req.severity.toUpperCase()} · {req.emergencyCategory}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono font-bold">
                      {req.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="font-semibold">
                    {req.patientName} ({req.requestedFor}) · {req.locationNote} ({req.city})
                  </p>
                  <p className="text-slate-500">
                    Matched ED: {req.targetHospitalName} ({req.hospitalSelectionReason})
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className={req.ambulanceId ? 'text-emerald-700 dark:text-emerald-300 font-semibold' : 'text-amber-700 dark:text-amber-300'}>
                      {req.ambulanceId
                        ? `Assigned: ${req.assignedCallSign} (${req.driverName})`
                        : 'No confirmed ambulance yet'}
                    </span>

                    {!req.hospitalAcknowledged && !isTerminalEmergencyStatus(req.status) && (
                      <button
                        type="button"
                        onClick={() => hospitalAckMutation.mutate(req.id)}
                        data-testid={`hospital-ack-${req.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0D9488] text-white font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Hospital ED Acknowledge
                      </button>
                    )}
                    {req.hospitalAcknowledged && (
                      <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                        ED Ack: {req.hospitalAckBy}
                      </span>
                    )}
                  </div>

                  {needsDispatch && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                      <select
                        value={selectedAmbForReq}
                        onChange={(e) =>
                          setManualAmbSelection((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        aria-label={`Manual dispatch ambulance for ${req.id}`}
                        className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        {availableFleet.length === 0 ? (
                          <option value="">No available online units</option>
                        ) : (
                          availableFleet.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.callSign} ({a.vehicleType}) · {a.city}
                            </option>
                          ))
                        )}
                      </select>
                      <button
                        type="button"
                        disabled={!selectedAmbForReq || manualDispatchMutation.isPending}
                        onClick={() =>
                          manualDispatchMutation.mutate({
                            requestId: req.id,
                            ambulanceId: selectedAmbForReq,
                          })
                        }
                        data-testid={`manual-dispatch-${req.id}`}
                        className="px-3 py-1.5 rounded bg-[#2563EB] hover:bg-blue-700 text-white font-semibold disabled:opacity-50"
                      >
                        Manual Dispatch Lock
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Hospital Emergency Capacity + Audit & Notification Stream */}
        <div className="lg:col-span-5 space-y-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0D9488]" />
              <span>Hospital ED Readiness & Verified Bed Matrix</span>
            </h3>
            <div className="space-y-2.5">
              {(data?.hospitalEmergencyUnits || []).map((unit) => (
                <div
                  key={unit.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{unit.hospitalName}</span>
                    <span className="font-mono font-semibold text-[#2563EB]">{unit.traumaLevel}</span>
                  </div>
                  <p className="text-slate-500">
                    {unit.city} · Specialties: {unit.specialties.join(', ')}
                  </p>
                  <p className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                    ED Beds: {unit.availableEmergencyBeds} · ICU Beds: {unit.availableIcuBeds} · Vent: {unit.ventilatorBeds}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#2563EB]" />
              <span>Emergency Audit & Notification Trail</span>
            </h3>
            <div className="max-h-60 overflow-y-auto space-y-2 text-xs">
              {(data?.auditLogs || []).slice(0, 14).map((log) => (
                <div key={log.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-0.5">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-bold text-[#2563EB] dark:text-[#22D3EE]">{log.eventType}</span>
                    <span className="text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200">{log.detail}</p>
                </div>
              ))}
              {(data?.dispatchFailures || []).length > 0 && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{data!.dispatchFailures.length} SOS request(s) flagged for manual dispatch.</span>
                </div>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <p className="font-semibold flex items-center gap-1.5">
              <Ambulance className="w-4 h-4 text-[#2563EB]" /> Fleet Readiness ({data?.ambulances.length ?? 0} Units)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(data?.ambulances || []).map((a) => (
                <div key={a.id} className="p-2 rounded bg-slate-50 dark:bg-slate-800/60">
                  <p className="font-mono font-bold">{a.callSign}</p>
                  <p className="text-slate-500">{a.vehicleType} · {a.status}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated Control Room Operational Monitors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* 1. Unanswered Emergency Requests */}
        <div
          data-testid="control-room-unanswered-panel"
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
        >
          <h3 className="text-sm font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <span>Unanswered Emergency Requests</span>
            </span>
            <span className="font-mono text-amber-700 dark:text-amber-300">
              {data?.unansweredRequests.length ?? 0} pending
            </span>
          </h3>
          {(data?.unansweredRequests || []).length === 0 ? (
            <p className="text-slate-500 py-2">All active SOS requests currently have confirmed ambulance assignments.</p>
          ) : (
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {(data?.unansweredRequests || []).map((req) => {
                const waitSec = Math.max(0, Math.round((Date.now() - new Date(req.createdAt).getTime()) / 1000));
                const ambId = manualAmbSelection[req.id] || availableFleet[0]?.id || '';
                return (
                  <div key={req.id} className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono font-bold text-amber-900 dark:text-amber-200">
                        {req.id} · {req.status.replace(/_/g, ' ')} · Waiting {waitSec}s
                      </p>
                      <p className="text-slate-600 dark:text-slate-300">{req.patientName} · {req.locationNote || req.city}</p>
                    </div>
                    {ambId && (
                      <button
                        type="button"
                        disabled={manualDispatchMutation.isPending}
                        onClick={() => manualDispatchMutation.mutate({ requestId: req.id, ambulanceId: ambId })}
                        className="px-2.5 py-1 rounded bg-[#2563EB] text-white font-semibold"
                      >
                        Dispatch Now
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Dispatch Failures & Escalations */}
        <div
          data-testid="control-room-failures-panel"
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
        >
          <h3 className="text-sm font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600" />
              <span>Dispatch Failures & Zero-Unit Escalations</span>
            </span>
            <span className="font-mono text-red-700 dark:text-red-300">
              {data?.dispatchFailures.length ?? 0} flagged
            </span>
          </h3>
          {(data?.dispatchFailures || []).length === 0 ? (
            <p className="text-emerald-700 dark:text-emerald-300 font-medium py-2">
              0 dispatch failures recorded. Auto-escalation and fallback monitoring active.
            </p>
          ) : (
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {(data?.dispatchFailures || []).map((req) => (
                <div key={req.id} className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 space-y-1">
                  <p className="font-mono font-bold text-red-800 dark:text-red-200">
                    {req.id} · {req.status.replace(/_/g, ' ').toUpperCase()}
                  </p>
                  <p className="text-slate-700 dark:text-slate-200">
                    {req.city} · {req.emergencyCategory} · Manual operator intervention or 108 bridge required
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 3. Ambulance Response Times */}
        <div
          data-testid="control-room-response-times-panel"
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
        >
          <h3 className="text-sm font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#2563EB]" />
              <span>Ambulance Response Times</span>
            </span>
            <span className="font-mono text-[#0D9488]">
              Avg: {metrics?.avgResponseMinutes !== null && metrics?.avgResponseMinutes !== undefined ? `${metrics.avgResponseMinutes} min` : 'Pending'}
            </span>
          </h3>
          {(data?.assignments || []).length === 0 ? (
            <p className="text-slate-500 py-2">No ambulance assignments recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {(data?.assignments || []).map((assign) => {
                const reqObj = data?.requests.find((r) => r.id === assign.requestId);
                const ambObj = data?.ambulances.find((a) => a.id === assign.ambulanceId);
                const latencySec = reqObj
                  ? Math.max(0, Math.round((new Date(assign.assignedAt).getTime() - new Date(reqObj.createdAt).getTime()) / 1000))
                  : null;
                return (
                  <div key={assign.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-mono font-bold">
                        {ambObj?.callSign || assign.ambulanceId} → {assign.requestId}
                      </p>
                      <p className="text-slate-500">
                        Assigned via {assign.assignedBy.replace(/_/g, ' ')}
                        {reqObj?.etaMinutes ? ` · Route ETA ~${reqObj.etaMinutes} min` : ''}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#0D9488] shrink-0">
                      {latencySec !== null ? `${latencySec}s lock` : 'Assigned'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 4. Hospital ED Acknowledgements */}
        <div
          data-testid="control-room-hospital-acks-panel"
          className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
        >
          <h3 className="text-sm font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#0D9488]" />
              <span>Hospital ED Acknowledgements</span>
            </span>
            <span className="font-mono text-slate-500">
              {metrics?.hospitalAckPendingCount ?? 0} pending ack
            </span>
          </h3>
          <div className="space-y-2 max-h-52 overflow-y-auto">
            {(data?.requests || []).slice(0, 8).map((req) => (
              <div key={req.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{req.targetHospitalName}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {req.id} · {req.hospitalAcknowledged ? `Acked by ${req.hospitalAckBy}` : 'Awaiting receiving ED confirmation'}
                  </p>
                </div>
                {req.hospitalAcknowledged ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 font-semibold">
                    Acknowledged
                  </span>
                ) : !isTerminalEmergencyStatus(req.status) ? (
                  <button
                    type="button"
                    onClick={() => hospitalAckMutation.mutate(req.id)}
                    className="px-2.5 py-1 rounded bg-[#0D9488] text-white font-semibold"
                  >
                    Acknowledge
                  </button>
                ) : (
                  <span className="text-slate-400 font-mono">Closed</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
