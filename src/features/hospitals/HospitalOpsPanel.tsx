import { useEffect, useState, Suspense, lazy } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ambulance, BedDouble, CheckCircle2, ClipboardCheck, Clock, Scissors, ShieldAlert, Sparkles } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { isRoleAllowed, isTerminalEmergencyStatus } from '../../utils/domainRules';
import type {
  EmergencyRequest,
  HospitalBed,
  HospitalEmergencyUnit,
  HousekeepingTask,
  NursingTask,
  QueueToken,
  SurgerySchedule,
} from '../../types/healthcare';

const WardBed3DScene = lazy(() =>
  import('../../components/three/WardBed3DScene').then((m) => ({ default: m.WardBed3DScene }))
);

export function HospitalOpsPanel({
  defaultTab = 'beds',
}: {
  defaultTab?: 'beds' | 'queues' | 'clinical_ops' | 'emergency_ed';
}) {
  const qc = useQueryClient();
  const { demoRole, setDemoRole } = useAppStore();
  const canManageQueues = isRoleAllowed(demoRole, 'manage_queues');
  const canManageBeds = isRoleAllowed(demoRole, 'manage_hospital_beds');
  const [tab, setTab] = useState<'beds' | 'queues' | 'clinical_ops' | 'emergency_ed'>(defaultTab);
  const [selectedBedId, setSelectedBedId] = useState<string | null>('bed-gen-1');
  const [admitPatientName, setAdmitPatientName] = useState('');
  const [newTokenDept, setNewTokenDept] = useState<QueueToken['department']>('OPD Consultation');
  const [newTokenPatient, setNewTokenPatient] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: bedsData } = useQuery<{ beds: HospitalBed[] }>({
    queryKey: ['beds'],
    queryFn: () => apiRequest('/beds'),
  });

  const { data: queuesData } = useQuery<{
    tokens: QueueToken[];
    estimate: { estimatedMinutes: number; label: string };
  }>({
    queryKey: ['queues'],
    queryFn: () => apiRequest('/queues'),
  });

  const { data: opsData } = useQuery<{
    surgeries: SurgerySchedule[];
    nursingTasks: NursingTask[];
    housekeepingTasks: HousekeepingTask[];
  }>({
    queryKey: ['hospital-ops', demoRole],
    queryFn: () => apiRequest('/hospital-ops'),
    enabled: tab === 'clinical_ops' && canManageQueues,
    retry: false,
  });

  const { data: edData } = useQuery<{
    requests: EmergencyRequest[];
    hospitalEmergencyUnits: HospitalEmergencyUnit[];
  }>({
    queryKey: ['hospital-ed-overview', demoRole],
    queryFn: () => apiRequest('/emergency/overview'),
    enabled: tab === 'emergency_ed',
    refetchInterval: 4000,
  });

  useEffect(() => {
    if (tab !== 'emergency_ed') return;
    const es = new EventSource('/api/v1/emergency/stream');
    const refresh = () => qc.invalidateQueries({ queryKey: ['hospital-ed-overview'] });
    es.addEventListener('sos_created', refresh);
    es.addEventListener('ambulance_assigned', refresh);
    es.addEventListener('trip_stage_updated', refresh);
    es.addEventListener('hospital_acknowledged', refresh);
    es.addEventListener('hospital_unit_updated', refresh);
    return () => es.close();
  }, [tab, qc]);

  const allocateMutation = useMutation({
    mutationFn: ({ bedId, patientName }: { bedId: string; patientName: string }) =>
      apiRequest(`/beds/${bedId}/allocate`, {
        method: 'POST',
        body: JSON.stringify({ patientName, targetStatus: 'occupied' }),
      }),
    onSuccess: () => {
      setAdmitPatientName('');
      setNotice({ type: 'ok', text: 'Bed allocated transactionally and IPD admission invoice created.' });
      qc.invalidateQueries({ queryKey: ['beds'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Allocation blocked' }),
  });

  const dischargeMutation = useMutation({
    mutationFn: (bedId: string) => apiRequest(`/beds/${bedId}/discharge`, { method: 'POST' }),
    onSuccess: () => {
      setNotice({ type: 'ok', text: 'Patient discharged; bed moved to Cleaning and housekeeping task dispatched.' });
      qc.invalidateQueries({ queryKey: ['beds'] });
      qc.invalidateQueries({ queryKey: ['hospital-ops'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Discharge failed' }),
  });

  const markReadyMutation = useMutation({
    mutationFn: (bedId: string) =>
      apiRequest(`/beds/${bedId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'available' }),
      }),
    onSuccess: () => {
      setNotice({ type: 'ok', text: 'Bed sanitization cleared; status is now Available.' });
      qc.invalidateQueries({ queryKey: ['beds'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Status change blocked' }),
  });

  const createTokenMutation = useMutation({
    mutationFn: () =>
      apiRequest('/queues', {
        method: 'POST',
        body: JSON.stringify({ department: newTokenDept, patientName: newTokenPatient || undefined }),
      }),
    onSuccess: () => {
      setNewTokenPatient('');
      qc.invalidateQueries({ queryKey: ['queues'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Token error' }),
  });

  const updateTokenMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: QueueToken['status'] }) =>
      apiRequest(`/queues/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['queues'] }),
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Queue action denied' }),
  });

  const advanceHkMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/hospital-ops/housekeeping/${id}`, { method: 'PATCH' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hospital-ops'] });
      qc.invalidateQueries({ queryKey: ['beds'] });
    },
  });

  const toggleNurseMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/hospital-ops/nursing/${id}/toggle`, { method: 'PATCH' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hospital-ops'] }),
  });

  const advanceOtMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/hospital-ops/surgeries/${id}`, { method: 'PATCH' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hospital-ops'] }),
  });

  const acknowledgeEdMutation = useMutation({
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
      qc.invalidateQueries({ queryKey: ['hospital-ed-overview'] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Hospital acknowledgement failed' }),
  });

  const updateEdUnitMutation = useMutation({
    mutationFn: (params: {
      unitId: string;
      availableEmergencyBeds?: number;
      availableIcuBeds?: number;
      acceptingIncoming?: boolean;
    }) =>
      apiRequest(`/emergency/hospital/units/${params.unitId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          availableEmergencyBeds: params.availableEmergencyBeds,
          availableIcuBeds: params.availableIcuBeds,
          acceptingIncoming: params.acceptingIncoming,
        }),
      }),
    onSuccess: () => {
      setNotice({ type: 'ok', text: 'Updated Emergency Department receiving capacity.' });
      qc.invalidateQueries({ queryKey: ['hospital-ed-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update ED unit' }),
  });

  const beds = bedsData?.beds || [];
  const selectedBed = beds.find((b) => b.id === selectedBedId) || beds[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hospital Operating System & Smart Queues</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Interactive 3D ward bed allocation, real-time queue tokens, Operation Theatre, nursing, and housekeeping workflows.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          {(
            [
              { id: 'beds', label: '3D Beds & Wards' },
              { id: 'queues', label: 'Smart Queues' },
              { id: 'clinical_ops', label: 'OT, Nursing & Housekeeping' },
              { id: 'emergency_ed', label: 'Emergency Dept (ED)' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              data-testid={`hospital-tab-${item.id}`}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-[#071A2B] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {tab === 'beds' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <Suspense
              fallback={
                <div className="h-[340px] rounded-xl bg-[#0B1E33] flex items-center justify-center text-slate-300 text-sm">
                  Loading 3D Ward Map...
                </div>
              }
            >
              <WardBed3DScene beds={beds} selectedBedId={selectedBedId} onSelectBed={setSelectedBedId} />
            </Suspense>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
              {beds.map((bed) => (
                <button
                  key={bed.id}
                  type="button"
                  onClick={() => setSelectedBedId(bed.id)}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    bed.id === selectedBed?.id
                      ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <p className="text-xs font-mono font-bold">{bed.bedCode}</p>
                  <p className="text-[11px] text-slate-500 capitalize">{bed.status}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-4">
            {selectedBed && (
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BedDouble className="w-5 h-5 text-[#2563EB]" />
                    <h2 className="text-lg font-bold font-mono">{selectedBed.bedCode}</h2>
                  </div>
                  <span className="text-xs font-semibold uppercase text-[#0D9488]">{selectedBed.status}</span>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <p>Ward: <strong className="text-[#071A2B] dark:text-white">{selectedBed.wardName}</strong></p>
                  <p>Category: {selectedBed.wardType.toUpperCase()} · ₹{selectedBed.dailyRateInr}/day</p>
                  {selectedBed.patientName && <p>Assigned Patient: <strong>{selectedBed.patientName}</strong></p>}
                  <p className="font-mono text-[11px] text-slate-400">Concurrency Version: v{selectedBed.version}</p>
                </div>

                {selectedBed.status === 'available' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      allocateMutation.mutate({ bedId: selectedBed.id, patientName: admitPatientName });
                    }}
                    className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800"
                  >
                    <label htmlFor="admit-patient" className="block text-xs font-medium">
                      Admit Patient to {selectedBed.bedCode}
                    </label>
                    <input
                      id="admit-patient"
                      type="text"
                      required
                      placeholder="Patient Full Name"
                      value={admitPatientName}
                      onChange={(e) => setAdmitPatientName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                    <button
                      type="submit"
                      className="w-full py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
                    >
                      Allocate Bed (Transactional)
                    </button>
                  </form>
                )}

                {selectedBed.status === 'occupied' && (
                  <button
                    type="button"
                    onClick={() => dischargeMutation.mutate(selectedBed.id)}
                    className="w-full py-2 text-sm font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700"
                  >
                    Discharge & Trigger Bed Cleaning
                  </button>
                )}

                {selectedBed.status === 'cleaning' && (
                  <button
                    type="button"
                    onClick={() => markReadyMutation.mutate(selectedBed.id)}
                    className="w-full py-2 text-sm font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    Mark Cleaning Complete (Available)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'queues' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="w-4 h-4 text-[#2563EB]" />
              <span>Generate Digital Queue Token</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              {queuesData?.estimate.label || 'Calculating operational wait estimate...'}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createTokenMutation.mutate();
              }}
              className="space-y-3"
            >
              <select
                aria-label="Queue department"
                value={newTokenDept}
                onChange={(e) => setNewTokenDept(e.target.value as QueueToken['department'])}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="OPD Consultation">OPD Consultation</option>
                <option value="Registration">Hospital Registration</option>
                <option value="Diagnostics">Diagnostics</option>
                <option value="Pharmacy">Pharmacy Counter</option>
                <option value="Billing">Billing Counter</option>
              </select>
              <input
                type="text"
                placeholder="Walk-in Patient Name (optional)"
                value={newTokenPatient}
                onChange={(e) => setNewTokenPatient(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <button
                type="submit"
                className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
              >
                Issue Queue Token
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold mb-3">Live Waiting Room Display</h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(queuesData?.tokens || []).map((tok) => (
                <div key={tok.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-base text-[#2563EB] dark:text-[#22D3EE]">
                        {tok.tokenNumber}
                      </span>
                      <span className="text-sm font-semibold">{tok.patientName}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {tok.department} · {tok.counterName} · Priority: {tok.priority} · Status: <strong>{tok.status}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {tok.status === 'waiting' && (
                      <button
                        type="button"
                        onClick={() => updateTokenMutation.mutate({ id: tok.id, status: 'called' })}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700"
                      >
                        Call Token
                      </button>
                    )}
                    {tok.status === 'called' && (
                      <button
                        type="button"
                        onClick={() => updateTokenMutation.mutate({ id: tok.id, status: 'in_service' })}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                      >
                        Start Consult
                      </button>
                    )}
                    {tok.status === 'in_service' && (
                      <button
                        type="button"
                        onClick={() => updateTokenMutation.mutate({ id: tok.id, status: 'completed' })}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white"
                      >
                        Complete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'clinical_ops' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Scissors className="w-4 h-4 text-[#2563EB]" />
              <span>Operation Theatre Schedule</span>
            </div>
            {(opsData?.surgeries || []).map((ot) => (
              <div key={ot.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5">
                <p className="text-xs font-medium text-[#0D9488]">{ot.theatreName} · {ot.scheduledTime}</p>
                <p className="text-sm font-semibold">{ot.procedureName}</p>
                <p className="text-xs text-slate-500">Patient: {ot.patientName} · Surgeon: {ot.surgeonName}</p>
                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs font-mono">Status: {ot.status}</span>
                  {ot.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() => advanceOtMutation.mutate(ot.id)}
                      className="px-2.5 py-1 text-xs font-semibold rounded bg-[#2563EB] text-white"
                    >
                      Advance OT
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ClipboardCheck className="w-4 h-4 text-[#0D9488]" />
              <span>Nursing Ward Tasks</span>
            </div>
            {(opsData?.nursingTasks || []).map((task) => (
              <div key={task.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">{task.wardName} · {task.bedCode} · {task.dueTime}</p>
                  <p className={`text-sm font-medium ${task.completed ? 'line-through text-slate-400' : ''}`}>
                    {task.taskTitle}
                  </p>
                  <p className="text-xs text-slate-500">{task.assignedNurse}</p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleNurseMutation.mutate(task.id)}
                  className="px-2.5 py-1 text-xs font-semibold rounded border border-slate-200 dark:border-slate-700"
                >
                  {task.completed ? 'Done' : 'Complete'}
                </button>
              </div>
            ))}
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              <span>Housekeeping & Sanitation</span>
            </div>
            {(opsData?.housekeepingTasks || []).map((hk) => (
              <div key={hk.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500">{hk.taskType.replace('_', ' ')} · {hk.assignedStaff}</p>
                  <p className="text-sm font-semibold">{hk.areaName}</p>
                  <p className="text-xs text-[#0D9488]">Status: {hk.status}</p>
                </div>
                {hk.status !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => advanceHkMutation.mutate(hk.id)}
                    className="px-2.5 py-1 text-xs font-semibold rounded bg-[#0D9488] text-white"
                  >
                    {hk.status === 'pending' ? 'Start' : 'Verify Clean'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === 'emergency_ed' && (
        <div className="space-y-6">
          {!canManageBeds && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                Hospital ED acknowledgement & bed updates require Hospital Staff or Hospital Admin role.
              </p>
              <button
                type="button"
                onClick={() => setDemoRole('hospital_staff')}
                className="px-3 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold"
              >
                Switch to Hospital Staff
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-600" />
                  <span>Incoming Emergency Patients & Pre-Arrival Alerts</span>
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  {(edData?.requests || []).filter((r) => !isTerminalEmergencyStatus(r.status)).length} active
                </span>
              </div>

              <div className="space-y-3">
                {(edData?.requests || []).map((req) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-red-700 dark:text-red-300">
                        {req.id} · {req.emergencyCategory} ({req.severity.toUpperCase()})
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono font-bold">
                        {req.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="font-semibold text-sm">
                      {req.patientName} · Receiving ED: {req.targetHospitalName}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      {req.hospitalSelectionReason}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <Ambulance className="w-3.5 h-3.5 text-[#2563EB]" />
                        {req.assignedCallSign
                          ? `${req.assignedCallSign} (${req.driverName}) · ${req.etaMinutes ? `ETA ~${req.etaMinutes} min` : 'GPS active'}`
                          : 'Awaiting ambulance operator confirmation'}
                      </span>

                      {req.hospitalAcknowledged ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Acknowledged by {req.hospitalAckBy}
                        </span>
                      ) : !isTerminalEmergencyStatus(req.status) ? (
                        <button
                          type="button"
                          disabled={!canManageBeds || acknowledgeEdMutation.isPending}
                          onClick={() => acknowledgeEdMutation.mutate(req.id)}
                          data-testid={`hospital-ed-ack-${req.id}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white font-semibold disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Acknowledge Incoming Patient
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <BedDouble className="w-4 h-4 text-[#0D9488]" />
                <span>Hospital Emergency Units & Trauma Readiness</span>
              </h2>
              <div className="space-y-3">
                {(edData?.hospitalEmergencyUnits || []).map((unit) => (
                  <div
                    key={unit.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-sm">{unit.hospitalName}</p>
                      <span className="font-mono font-semibold text-[#2563EB]">{unit.traumaLevel}</span>
                    </div>
                    <p className="text-slate-500">
                      {unit.city} · Specialties: {unit.specialties.join(', ')}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                        ED: {unit.availableEmergencyBeds} · ICU: {unit.availableIcuBeds} · Vent: {unit.ventilatorBeds}
                      </span>
                      <button
                        type="button"
                        disabled={!canManageBeds || updateEdUnitMutation.isPending}
                        onClick={() =>
                          updateEdUnitMutation.mutate({
                            unitId: unit.id,
                            acceptingIncoming: !unit.acceptingIncoming,
                          })
                        }
                        className={`px-2.5 py-1 rounded font-semibold disabled:opacity-50 ${
                          unit.acceptingIncoming
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                            : 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200'
                        }`}
                      >
                        {unit.acceptingIncoming ? 'Accepting Incoming' : 'ED Divert'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
