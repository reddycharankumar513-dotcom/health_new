import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, AlertTriangle, BedDouble, CalendarPlus, CheckCircle2, ClipboardCheck, ShieldAlert, Users, Wrench } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input, SelectInput } from '../../components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { KpiCard } from '../../components/shared/KpiCard';
import { HospitalOpsPanel } from '../hospitals/HospitalOpsPanel';
import { formatCurrencyInr, formatTimestampShort } from '../../lib/utils';
import type {
  Appointment,
  Doctor,
  HospitalBed,
  HousekeepingTask,
  LeaveRequest,
  MaintenanceWorkOrder,
  MedicationAdministrationRecord,
  NursingHandover,
  NursingTask,
  OtSterilizationLog,
  PatientVital,
  QueueToken,
  StaffMember,
  SurgerySchedule,
} from '../../types/healthcare';

export function ReceptionOpdDashboard() {
  const qc = useQueryClient();
  const [patientName, setPatientName] = useState('');
  const [doctorId, setDoctorId] = useState('doc-1');
  const [department, setDepartment] = useState<QueueToken['department']>('OPD Consultation');
  const [priority, setPriority] = useState<'standard' | 'senior' | 'urgent_clinical'>('standard');
  const [reason, setReason] = useState('OPD Walk-in Consultation');
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data } = useQuery<{
    appointments: Appointment[];
    queueTokens: QueueToken[];
    doctors: Doctor[];
  }>({
    queryKey: ['clinical-ops-reception'],
    queryFn: () => apiRequest('/clinical-ops/reception'),
  });

  const walkinMutation = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/reception/walkin', {
        method: 'POST',
        body: JSON.stringify({ patientName, doctorId, department, priority, reason }),
      }),
    onSuccess: () => {
      setPatientName('');
      setFeedback('Walk-in patient registered and queue token issued.');
      qc.invalidateQueries({ queryKey: ['clinical-ops-reception'] });
    },
    onError: (e: Error) => setFeedback(e.message),
  });

  const transferMutation = useMutation({
    mutationFn: ({ id, targetDept }: { id: string; targetDept: QueueToken['department'] }) =>
      apiRequest(`/clinical-ops/queues/${id}/transfer`, {
        method: 'PATCH',
        body: JSON.stringify({ department: targetDept, counterName: `${targetDept} Counter` }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-reception'] }),
  });

  const waiting = (data?.queueTokens || []).filter((t) => t.status === 'waiting').length;
  const called = (data?.queueTokens || []).filter((t) => t.status === 'called' || t.status === 'in_service').length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Scheduled Today" value={data?.appointments.length || 0} tone="info" />
        <KpiCard label="Waiting in Queue" value={waiting} tone="warning" />
        <KpiCard label="Active Counters" value={called} tone="teal" />
        <KpiCard label="Available Doctors" value={data?.doctors.length || 0} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Walk-In Registration & Instant Queue Token</CardTitle>
          <CardDescription>Register walk-in patients, assign priority (senior/urgent), and issue live OPD counter tokens.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              walkinMutation.mutate();
            }}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <Input
              placeholder="Patient full name"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              required
            />
            <SelectInput value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              {(data?.doctors || []).map((d) => (
                <option key={d.id} value={d.id}>{d.name} ({d.specialty})</option>
              ))}
            </SelectInput>
            <SelectInput value={department} onChange={(e) => setDepartment(e.target.value as QueueToken['department'])}>
              <option value="OPD Consultation">OPD Consultation</option>
              <option value="Registration">Registration</option>
              <option value="Diagnostics">Diagnostics</option>
              <option value="Pharmacy">Pharmacy</option>
              <option value="Billing">Billing</option>
            </SelectInput>
            <SelectInput value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
              <option value="standard">Standard Priority</option>
              <option value="senior">Senior Citizen</option>
              <option value="urgent_clinical">Urgent Clinical</option>
            </SelectInput>
            <Button type="submit" disabled={walkinMutation.isPending}>
              <CalendarPlus className="h-4 w-4" />
              Register & Token
            </Button>
          </form>
          {feedback && <p className="text-xs font-medium text-[#0F766E]">{feedback}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Waiting Room Display & Queue Transfers</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Token</TableHead>
                <TableHead>Patient</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Transfer</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.queueTokens || []).slice(0, 12).map((tok) => (
                <TableRow key={tok.id}>
                  <TableCell className="font-mono font-bold">{tok.tokenNumber}</TableCell>
                  <TableCell>{tok.patientName}</TableCell>
                  <TableCell>{tok.department}</TableCell>
                  <TableCell><Badge variant={tok.priority === 'urgent_clinical' ? 'danger' : 'default'}>{tok.priority}</Badge></TableCell>
                  <TableCell><Badge variant={tok.status === 'called' ? 'info' : 'default'}>{tok.status}</Badge></TableCell>
                  <TableCell>
                    <div className="flex gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => transferMutation.mutate({ id: tok.id, targetDept: 'Diagnostics' })}
                      >
                        To Lab
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => transferMutation.mutate({ id: tok.id, targetDept: 'Pharmacy' })}
                      >
                        To Pharmacy
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

export function NursingDashboard() {
  const qc = useQueryClient();
  const [patientName, setPatientName] = useState('Aarav Sharma (Synthetic Demo)');
  const [bedCode, setBedCode] = useState('ICU-02');
  const [bpSystolic, setBpSystolic] = useState(124);
  const [bpDiastolic, setBpDiastolic] = useState(80);
  const [pulseBpm, setPulseBpm] = useState(78);
  const [spo2Percent, setSpo2Percent] = useState(98);
  const [tempCelsius, setTempCelsius] = useState(36.8);
  const [handoverNotes, setHandoverNotes] = useState('');

  const { data } = useQuery<{
    vitals: PatientVital[];
    marRecords: MedicationAdministrationRecord[];
    nursingTasks: NursingTask[];
    handovers: NursingHandover[];
    beds: HospitalBed[];
  }>({
    queryKey: ['clinical-ops-nursing'],
    queryFn: () => apiRequest('/clinical-ops/nursing'),
  });

  const vitalsMutation = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/nursing/vitals', {
        method: 'POST',
        body: JSON.stringify({
          patientName,
          bedCode,
          bpSystolic: Number(bpSystolic),
          bpDiastolic: Number(bpDiastolic),
          pulseBpm: Number(pulseBpm),
          spo2Percent: Number(spo2Percent),
          tempCelsius: Number(tempCelsius),
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-nursing'] }),
  });

  const marMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'administered' | 'held' }) =>
      apiRequest(`/clinical-ops/nursing/mar/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-nursing'] }),
  });

  const handoverMutation = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/nursing/handover', {
        method: 'POST',
        body: JSON.stringify({
          wardName: 'Cardiac ICU',
          fromShift: 'Morning (07:00-15:00)',
          toShift: 'Afternoon (14:00-22:00)',
          criticalNotes: handoverNotes,
        }),
      }),
    onSuccess: () => {
      setHandoverNotes('');
      qc.invalidateQueries({ queryKey: ['clinical-ops-nursing'] });
    },
  });

  const dueMeds = (data?.marRecords || []).filter((m) => m.status === 'due').length;
  const escalations = (data?.vitals || []).filter((v) => v.escalationFlag).length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Assigned Beds" value={(data?.beds || []).filter((b) => b.status === 'occupied').length} tone="info" />
        <KpiCard label="MAR Doses Due" value={dueMeds} tone="warning" />
        <KpiCard label="Vital Escalations" value={escalations} tone={escalations > 0 ? 'danger' : 'teal'} />
        <KpiCard label="Ward Handovers" value={data?.handovers.length || 0} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Patient Vitals Charting & Auto-Escalation</CardTitle>
            <CardDescription>SpO2 &lt; 92%, SBP &gt; 180 / &lt; 85, or HR &gt; 130 automatically flags clinical escalation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                vitalsMutation.mutate();
              }}
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
            >
              <Input value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="Patient" className="col-span-2" />
              <Input value={bedCode} onChange={(e) => setBedCode(e.target.value)} placeholder="Bed" />
              <Input type="number" value={bpSystolic} onChange={(e) => setBpSystolic(Number(e.target.value))} placeholder="SBP" />
              <Input type="number" value={bpDiastolic} onChange={(e) => setBpDiastolic(Number(e.target.value))} placeholder="DBP" />
              <Input type="number" value={pulseBpm} onChange={(e) => setPulseBpm(Number(e.target.value))} placeholder="Pulse" />
              <Input type="number" value={spo2Percent} onChange={(e) => setSpo2Percent(Number(e.target.value))} placeholder="SpO2 %" />
              <Input type="number" step="0.1" value={tempCelsius} onChange={(e) => setTempCelsius(Number(e.target.value))} placeholder="Temp °C" />
              <Button type="submit" disabled={vitalsMutation.isPending}>
                <Activity className="h-4 w-4" />
                Log Vitals
              </Button>
            </form>

            <div className="space-y-2">
              {(data?.vitals || []).slice(0, 4).map((v) => (
                <div key={v.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
                  <div>
                    <p className="font-semibold">{v.patientName} ({v.bedCode || 'Ward'})</p>
                    <p className="font-mono text-slate-500">
                      BP {v.bpSystolic}/{v.bpDiastolic} · HR {v.pulseBpm} · SpO2 {v.spo2Percent}% · {v.tempCelsius}°C
                    </p>
                  </div>
                  <Badge variant={v.escalationFlag ? 'danger' : 'success'}>
                    {v.escalationFlag ? 'Escalate MD' : 'Stable'}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Medication Administration Record (MAR)</CardTitle>
            <CardDescription>Administer or hold scheduled ward doses with nurse sign-off timestamp.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(data?.marRecords || []).map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <div>
                  <p className="font-bold">{m.medicationName} — {m.dose}</p>
                  <p className="text-slate-500">{m.patientName} · Bed {m.bedCode} · {m.scheduledTime}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={m.status === 'administered' ? 'success' : m.status === 'held' ? 'warning' : 'info'}>
                    {m.status}
                  </Badge>
                  {m.status === 'due' && (
                    <>
                      <Button size="sm" onClick={() => marMutation.mutate({ id: m.id, status: 'administered' })}>Give</Button>
                      <Button size="sm" variant="outline" onClick={() => marMutation.mutate({ id: m.id, status: 'held' })}>Hold</Button>
                    </>
                  )}
                </div>
              </div>
            ))}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (handoverNotes.trim()) handoverMutation.mutate();
              }}
              className="pt-2 space-y-2 border-t border-slate-200 dark:border-slate-800"
            >
              <label className="text-xs font-semibold">Shift Handover Note</label>
              <div className="flex gap-2">
                <Input
                  placeholder="Enter critical ward handover instructions..."
                  value={handoverNotes}
                  onChange={(e) => setHandoverNotes(e.target.value)}
                />
                <Button type="submit" size="sm" variant="secondary">Record</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function IpdBedIcuDashboard() {
  const qc = useQueryClient();
  const [fromBedId, setFromBedId] = useState('');
  const [toBedId, setToBedId] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const { data } = useQuery<{ beds: HospitalBed[] }>({
    queryKey: ['hospital-beds'],
    queryFn: () => apiRequest('/hospitals/beds'),
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/beds/transfer', {
        method: 'POST',
        body: JSON.stringify({ fromBedId, toBedId }),
      }),
    onSuccess: () => {
      setMsg('Patient transferred atomically; source bed moved to cleaning.');
      qc.invalidateQueries({ queryKey: ['hospital-beds'] });
    },
    onError: (e: Error) => setMsg(e.message),
  });

  const occupiedBeds = (data?.beds || []).filter((b) => b.status === 'occupied');
  const availableBeds = (data?.beds || []).filter((b) => b.status === 'available');

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BedDouble className="h-5 w-5 text-[#0B4D8C]" />
            <span>Atomic Ward / ICU Bed Transfer</span>
          </CardTitle>
          <CardDescription>Move an admitted patient between General, Private, and ICU beds while locking source bed for cleaning.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <SelectInput value={fromBedId} onChange={(e) => setFromBedId(e.target.value)} className="max-w-xs">
            <option value="">Select Occupied Source Bed</option>
            {occupiedBeds.map((b) => (
              <option key={b.id} value={b.id}>{b.bedCode} ({b.wardName}) — {b.patientName}</option>
            ))}
          </SelectInput>
          <SelectInput value={toBedId} onChange={(e) => setToBedId(e.target.value)} className="max-w-xs">
            <option value="">Select Available Target Bed</option>
            {availableBeds.map((b) => (
              <option key={b.id} value={b.id}>{b.bedCode} ({b.wardName} · {b.wardType})</option>
            ))}
          </SelectInput>
          <Button
            disabled={!fromBedId || !toBedId || transferMutation.isPending}
            onClick={() => transferMutation.mutate()}
          >
            Execute Atomic Transfer
          </Button>
          {msg && <span className="text-xs font-medium text-[#0B4D8C]">{msg}</span>}
        </CardContent>
      </Card>

      <HospitalOpsPanel defaultTab="beds" />
    </div>
  );
}

export function OperationTheatreDashboard() {
  const qc = useQueryClient();
  const [procedureName, setProcedureName] = useState('');
  const [patientName, setPatientName] = useState('');
  const [theatreName, setTheatreName] = useState('OT-1 (Cardiac & Vascular)');
  const [cycleNumber, setCycleNumber] = useState('AUT-2026-882');

  const { data } = useQuery<{
    surgeries: SurgerySchedule[];
    sterilizationLogs: OtSterilizationLog[];
  }>({
    queryKey: ['clinical-ops-ot'],
    queryFn: () => apiRequest('/clinical-ops/operation-theatre'),
  });

  const addSurgery = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/operation-theatre/surgeries', {
        method: 'POST',
        body: JSON.stringify({
          theatreName,
          procedureName,
          patientName,
          surgeonName: 'Dr. Kavita Nair',
          anesthetistName: 'Dr. Vivek Menon',
          scheduledTime: '02:00 PM Today',
        }),
      }),
    onSuccess: () => {
      setProcedureName('');
      setPatientName('');
      qc.invalidateQueries({ queryKey: ['clinical-ops-ot'] });
    },
  });

  const addSterilization = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/operation-theatre/sterilization', {
        method: 'POST',
        body: JSON.stringify({ theatreName, cycleNumber, method: 'Autoclave Steam' }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-ot'] }),
  });

  const checklistToggle = useMutation({
    mutationFn: (id: string) => apiRequest(`/hospitals/surgeries/${id}/checklist`, { method: 'PATCH' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-ot'] }),
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Scheduled Surgeries" value={data?.surgeries.length || 0} tone="info" />
        <KpiCard label="WHO Checklists Signed" value={(data?.surgeries || []).filter((s) => s.checklistCompleted).length} tone="teal" />
        <KpiCard label="Sterilization Cycles" value={data?.sterilizationLogs.length || 0} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Schedule Operation Theatre Slot</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addSurgery.mutate();
            }}
            className="grid gap-3 sm:grid-cols-4"
          >
            <SelectInput value={theatreName} onChange={(e) => setTheatreName(e.target.value)}>
              <option value="OT-1 (Cardiac & Vascular)">OT-1 (Cardiac & Vascular)</option>
              <option value="OT-2 (Orthopedics & Trauma)">OT-2 (Orthopedics & Trauma)</option>
              <option value="OT-3 (Neurosurgery)">OT-3 (Neurosurgery)</option>
            </SelectInput>
            <Input placeholder="Procedure name" value={procedureName} onChange={(e) => setProcedureName(e.target.value)} required />
            <Input placeholder="Patient name" value={patientName} onChange={(e) => setPatientName(e.target.value)} required />
            <Button type="submit">Schedule OT Slot</Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Active Theatre Schedule & WHO Surgical Safety Checklist</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {(data?.surgeries || []).map((s) => (
              <div key={s.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{s.procedureName}</span>
                  <Badge variant={s.checklistCompleted ? 'success' : 'warning'}>
                    {s.checklistCompleted ? 'Checklist Verified' : 'Pending Checklist'}
                  </Badge>
                </div>
                <p className="text-slate-500">{s.theatreName} · Patient: {s.patientName} · {s.scheduledTime}</p>
                <p className="text-slate-500">Team: {s.surgeonName} / {s.anesthetistName}</p>
                <Button size="sm" variant="outline" onClick={() => checklistToggle.mutate(s.id)}>
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  {s.checklistCompleted ? 'Checklist Signed' : 'Verify WHO Checklist'}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>CSSD Sterilization & Infection Control Logs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <Input value={cycleNumber} onChange={(e) => setCycleNumber(e.target.value)} placeholder="Autoclave Cycle ID" />
              <Button size="sm" onClick={() => addSterilization.mutate()}>Log Autoclave</Button>
            </div>
            {(data?.sterilizationLogs || []).map((log) => (
              <div key={log.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
                <div>
                  <p className="font-semibold">{log.theatreName} · <span className="font-mono">{log.cycleNumber}</span></p>
                  <p className="text-slate-500">{log.method} · {log.completedBy}</p>
                </div>
                <Badge variant="success">Verified</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function HrStaffDashboard() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('Emergency & Trauma');

  const { data } = useQuery<{
    staffMembers: StaffMember[];
    leaveRequests: LeaveRequest[];
  }>({
    queryKey: ['clinical-ops-hr'],
    queryFn: () => apiRequest('/clinical-ops/hr'),
  });

  const addStaff = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/hr/staff', {
        method: 'POST',
        body: JSON.stringify({
          name,
          role: 'nurse',
          department,
          shift: 'Morning (07:00-15:00)',
          credentialNumber: `REG-${Date.now().toString().slice(-5)}`,
          credentialExpiry: '2028-12-31',
          basePayInr: 58000,
        }),
      }),
    onSuccess: () => {
      setName('');
      qc.invalidateQueries({ queryKey: ['clinical-ops-hr'] });
    },
  });

  const toggleAttendance = useMutation({
    mutationFn: ({ id, attendanceStatus }: { id: string; attendanceStatus: StaffMember['attendanceStatus'] }) =>
      apiRequest(`/clinical-ops/hr/staff/${id}/attendance`, {
        method: 'PATCH',
        body: JSON.stringify({ attendanceStatus }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-hr'] }),
  });

  const resolveLeave = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'approved' | 'rejected' }) =>
      apiRequest(`/clinical-ops/hr/leaves/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-hr'] }),
  });

  const totalPayroll = (data?.staffMembers || []).reduce((acc, s) => acc + s.basePayInr, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Total Clinical & Ops Staff" value={data?.staffMembers.length || 0} tone="info" icon={<Users className="h-4 w-4" />} />
        <KpiCard label="On Duty Today" value={(data?.staffMembers || []).filter((s) => s.attendanceStatus === 'on_duty').length} tone="teal" />
        <KpiCard label="Pending Leave Requests" value={(data?.leaveRequests || []).filter((l) => l.status === 'pending').length} tone="warning" />
        <KpiCard label="Monthly Payroll Prep" value={formatCurrencyInr(totalPayroll)} />
      </div>

      <Card>
        <CardHeader><CardTitle>Onboard Clinical Staff Member</CardTitle></CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addStaff.mutate();
            }}
            className="flex flex-wrap gap-3"
          >
            <Input placeholder="Staff full name" value={name} onChange={(e) => setName(e.target.value)} className="max-w-xs" required />
            <Input placeholder="Department" value={department} onChange={(e) => setDepartment(e.target.value)} className="max-w-xs" required />
            <Button type="submit">Add to Roster</Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Shift Roster, Credential Expiry & Workload</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Staff</TableHead>
                  <TableHead>Department & Shift</TableHead>
                  <TableHead>Credential Expiry</TableHead>
                  <TableHead>Attendance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.staffMembers || []).map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <p className="font-semibold">{s.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{s.credentialNumber} · {s.workloadPatients} active pts</p>
                    </TableCell>
                    <TableCell>
                      <p>{s.department}</p>
                      <p className="text-[11px] text-slate-500">{s.shift}</p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{s.credentialExpiry}</TableCell>
                    <TableCell>
                      <SelectInput
                        value={s.attendanceStatus}
                        onChange={(e) => toggleAttendance.mutate({ id: s.id, attendanceStatus: e.target.value as StaffMember['attendanceStatus'] })}
                        className="h-8 text-xs"
                      >
                        <option value="on_duty">On Duty</option>
                        <option value="off_duty">Off Duty</option>
                        <option value="on_leave">On Leave</option>
                      </SelectInput>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Leave Approvals</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {(data?.leaveRequests || []).map((lv) => (
              <div key={lv.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold">{lv.staffName}</span>
                  <Badge variant={lv.status === 'approved' ? 'success' : lv.status === 'rejected' ? 'danger' : 'warning'}>{lv.status}</Badge>
                </div>
                <p className="text-slate-500">{lv.fromDate} → {lv.toDate} · {lv.reason}</p>
                {lv.status === 'pending' && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => resolveLeave.mutate({ id: lv.id, status: 'approved' })}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => resolveLeave.mutate({ id: lv.id, status: 'rejected' })}>Reject</Button>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function MaintenanceHousekeepingDashboard() {
  const qc = useQueryClient();
  const [assetOrArea, setAssetOrArea] = useState('');
  const [workType, setWorkType] = useState<MaintenanceWorkOrder['workType']>('biomedical_calibration');

  const { data } = useQuery<{
    workOrders: MaintenanceWorkOrder[];
    housekeepingTasks: HousekeepingTask[];
  }>({
    queryKey: ['clinical-ops-maintenance'],
    queryFn: () => apiRequest('/clinical-ops/maintenance'),
  });

  const createOrder = useMutation({
    mutationFn: () =>
      apiRequest('/clinical-ops/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          assetOrArea,
          workType,
          priority: 'urgent',
          assignedStaff: 'Biomedical & Facility Team',
          dueDate: '2026-12-15',
        }),
      }),
    onSuccess: () => {
      setAssetOrArea('');
      qc.invalidateQueries({ queryKey: ['clinical-ops-maintenance'] });
    },
  });

  const advanceOrder = useMutation({
    mutationFn: ({ id, status }: { id: string; status: MaintenanceWorkOrder['status'] }) =>
      apiRequest(`/clinical-ops/maintenance/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clinical-ops-maintenance'] }),
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Biomedical & Facility Orders" value={data?.workOrders.length || 0} tone="info" icon={<Wrench className="h-4 w-4" />} />
        <KpiCard label="Urgent Open Orders" value={(data?.workOrders || []).filter((w) => w.priority === 'urgent' && w.status !== 'completed').length} tone="danger" icon={<AlertTriangle className="h-4 w-4" />} />
        <KpiCard label="Housekeeping Tasks" value={data?.housekeepingTasks.length || 0} tone="teal" icon={<CheckCircle2 className="h-4 w-4" />} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Create Biomedical Calibration / Sanitization / Bio-Waste Order</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createOrder.mutate();
            }}
            className="flex flex-wrap gap-3"
          >
            <Input placeholder="Equipment asset or ward location" value={assetOrArea} onChange={(e) => setAssetOrArea(e.target.value)} className="max-w-sm" required />
            <SelectInput value={workType} onChange={(e) => setWorkType(e.target.value as MaintenanceWorkOrder['workType'])} className="max-w-xs">
              <option value="biomedical_calibration">Biomedical Calibration</option>
              <option value="preventive_maintenance">Preventive Maintenance</option>
              <option value="ward_sanitization">Ward / OT Sanitization</option>
              <option value="bio_waste_disposal">Biomedical Waste Disposal</option>
            </SelectInput>
            <Button type="submit">Create Work Order</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Active Work Orders</CardTitle></CardHeader>
        <CardContent className="space-y-2.5">
          {(data?.workOrders || []).map((w) => (
            <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <div>
                <p className="font-bold">{w.assetOrArea}</p>
                <p className="text-slate-500">{w.workType.replace(/_/g, ' ')} · {w.assignedStaff} · Due {w.dueDate}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={w.status === 'completed' ? 'success' : w.priority === 'urgent' ? 'danger' : 'warning'}>{w.status}</Badge>
                {w.status !== 'completed' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => advanceOrder.mutate({ id: w.id, status: w.status === 'open' ? 'in_progress' : 'completed' })}
                  >
                    {w.status === 'open' ? 'Start Work' : 'Mark Completed'}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
