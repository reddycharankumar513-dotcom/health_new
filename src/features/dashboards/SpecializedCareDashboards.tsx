import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Droplets, FileCheck2, HeartPulse, MessageSquare, ShieldAlert, Syringe, TicketCheck, Truck } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input, SelectInput } from '../../components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { KpiCard } from '../../components/shared/KpiCard';
import { EmergencyServicesBillingPanel } from '../emergency/EmergencyServicesBillingPanel';
import { formatCurrencyInr, formatTimestampShort } from '../../lib/utils';
import type {
  Appointment,
  BloodAllocationRequest,
  BloodComponentUnit,
  BloodDonor,
  EquipmentAsset,
  EquipmentRentalBooking,
  InsuranceClaim,
  InsurancePolicy,
  SupportTicket,
  TelemedicineMessage,
  VaccinationRecord,
  VaccineInventoryLot,
} from '../../types/healthcare';

export function BloodBankDashboard() {
  const qc = useQueryClient();
  const [donorName, setDonorName] = useState('');
  const [bloodGroup, setBloodGroup] = useState<BloodDonor['bloodGroup']>('O+');
  const [notice, setNotice] = useState<string | null>(null);

  const { data } = useQuery<{
    units: BloodComponentUnit[];
    donors: BloodDonor[];
    requests: BloodAllocationRequest[];
  }>({
    queryKey: ['services-blood-bank'],
    queryFn: () => apiRequest('/services/blood-bank'),
  });

  const donorMutation = useMutation({
    mutationFn: () =>
      apiRequest('/services/blood-bank/donors', {
        method: 'POST',
        body: JSON.stringify({ name: donorName, bloodGroup, city: 'Bengaluru', nextAppointmentDate: '2026-12-20' }),
      }),
    onSuccess: () => {
      setDonorName('');
      setNotice('Donor scheduled for screening and blood collection.');
      qc.invalidateQueries({ queryKey: ['services-blood-bank'] });
    },
  });

  const allocateMutation = useMutation({
    mutationFn: ({ requestId, unitId }: { requestId: string; unitId: string }) =>
      apiRequest('/services/blood-bank/allocate', {
        method: 'POST',
        body: JSON.stringify({ requestId, unitId }),
      }),
    onSuccess: () => {
      setNotice('Cross-match verified and screened units allocated atomically.');
      qc.invalidateQueries({ queryKey: ['services-blood-bank'] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const totalUnits = (data?.units || []).reduce((acc, u) => acc + u.unitsAvailable, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Screened Units Ready" value={totalUnits} tone="danger" icon={<Droplets className="h-4 w-4" />} />
        <KpiCard label="Component Lots" value={data?.units.length || 0} tone="info" />
        <KpiCard label="Registered Donors" value={data?.donors.length || 0} tone="teal" />
        <KpiCard label="Pending Cross-Match" value={(data?.requests || []).filter((r) => r.crossMatchStatus === 'pending').length} tone="warning" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Blood Component Stock & Cold-Chain Temperatures</CardTitle>
            <CardDescription>Whole Blood, Packed RBC, Platelets, and Fresh Frozen Plasma screened inventory.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Group & Component</TableHead>
                  <TableHead>Units</TableHead>
                  <TableHead>Temp</TableHead>
                  <TableHead>Screening</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.units || []).map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <span className="font-mono font-bold text-[#DC2626] mr-2">{u.bloodGroup}</span>
                      <span>{u.component}</span>
                    </TableCell>
                    <TableCell className="font-mono font-bold">{u.unitsAvailable}</TableCell>
                    <TableCell className="font-mono text-xs">{u.storageTempCelsius}°C</TableCell>
                    <TableCell><Badge variant="success">{u.screeningStatus.replace('_', ' ')}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Hospital Cross-Match & Emergency Allocation</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {(data?.requests || []).map((r) => {
              const matchingUnit = (data?.units || []).find(
                (u) => u.bloodGroup === r.bloodGroup && u.unitsAvailable >= r.unitsRequested
              );
              return (
                <div key={r.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">{r.hospitalName}</span>
                    <Badge variant={r.crossMatchStatus === 'compatible_allocated' ? 'success' : 'danger'}>
                      {r.crossMatchStatus.replace('_', ' ')}
                    </Badge>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    {r.patientName} · Needs <span className="font-mono font-bold">{r.unitsRequested}u {r.bloodGroup} {r.component}</span>
                  </p>
                  {r.crossMatchStatus === 'pending' && matchingUnit && (
                    <Button size="sm" onClick={() => allocateMutation.mutate({ requestId: r.id, unitId: matchingUnit.id })}>
                      Verify Cross-Match & Allocate
                    </Button>
                  )}
                </div>
              );
            })}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                donorMutation.mutate();
              }}
              className="flex flex-wrap gap-2 pt-3 border-t border-slate-200 dark:border-slate-800"
            >
              <Input placeholder="Register donor name" value={donorName} onChange={(e) => setDonorName(e.target.value)} className="flex-1 min-w-[160px]" required />
              <SelectInput value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value as BloodDonor['bloodGroup'])} className="w-24">
                {(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'] as const).map((bg) => (
                  <option key={bg} value={bg}>{bg}</option>
                ))}
              </SelectInput>
              <Button type="submit" size="sm">Register Donor</Button>
            </form>
            {notice && <p className="text-xs font-medium text-[#0F766E]">{notice}</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function InsuranceDashboard() {
  const qc = useQueryClient();
  const [hospitalName, setHospitalName] = useState('Indiranagar Multispecialty Hospital (Demo)');
  const [claimedAmountInr, setClaimedAmountInr] = useState(25000);
  const [supportingDocRef, setSupportingDocRef] = useState('discharge-bill-demo.pdf');

  const { data } = useQuery<{
    policies: InsurancePolicy[];
    claims: InsuranceClaim[];
    insurerApiStatus: string;
  }>({
    queryKey: ['services-insurance'],
    queryFn: () => apiRequest('/services/insurance'),
  });

  const submitClaim = useMutation({
    mutationFn: () =>
      apiRequest('/services/insurance/claims', {
        method: 'POST',
        body: JSON.stringify({
          policyId: data?.policies[0]?.id || 'pol-1',
          hospitalName,
          claimType: 'cashless_preauth',
          claimedAmountInr: Number(claimedAmountInr),
          supportingDocRef,
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services-insurance'] }),
  });

  const updateClaim = useMutation({
    mutationFn: ({ id, status, approvedAmountInr }: { id: string; status: InsuranceClaim['status']; approvedAmountInr?: number }) =>
      apiRequest(`/services/insurance/claims/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, approvedAmountInr }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services-insurance'] }),
  });

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex items-center gap-2">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        <span>
          <strong>External Insurer Verification State:</strong> Policy checks remain <code className="font-mono">unverified_external</code> until live payer API credentials are configured. Internal pre-auth & offline settlement records operate normally.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Recorded Policies" value={data?.policies.length || 0} tone="info" />
        <KpiCard label="Pre-Auth & Claims" value={data?.claims.length || 0} tone="warning" />
        <KpiCard label="Verified External API" value="Not Configured" tone="default" />
      </div>

      <Card>
        <CardHeader><CardTitle>Submit Cashless Pre-Authorization / Reimbursement Record</CardTitle></CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitClaim.mutate();
            }}
            className="grid gap-3 sm:grid-cols-4"
          >
            <Input value={hospitalName} onChange={(e) => setHospitalName(e.target.value)} placeholder="Hospital Name" required />
            <Input type="number" min={100} value={claimedAmountInr} onChange={(e) => setClaimedAmountInr(Number(e.target.value))} placeholder="Claim Amount INR" required />
            <Input value={supportingDocRef} onChange={(e) => setSupportingDocRef(e.target.value)} placeholder="Supporting Document Ref" required />
            <Button type="submit"><FileCheck2 className="h-4 w-4" /> Submit Claim</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Claims & Settlement Ledger</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(data?.claims || []).map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <div>
                <p className="font-bold">{c.hospitalName} · <span className="font-mono">{formatCurrencyInr(c.claimedAmountInr)}</span></p>
                <p className="text-slate-500">
                  {c.patientName} · Doc: {c.supportingDocRef} · External state: <span className="font-mono">{c.externalVerificationState}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={c.status === 'settled_offline' ? 'success' : c.status === 'rejected' ? 'danger' : 'warning'}>
                  {c.status.replace(/_/g, ' ')}
                </Badge>
                <Button size="sm" variant="outline" onClick={() => updateClaim.mutate({ id: c.id, status: 'approved_internal_record', approvedAmountInr: c.claimedAmountInr })}>
                  Record Internal Approval
                </Button>
                <Button size="sm" onClick={() => updateClaim.mutate({ id: c.id, status: 'settled_offline', approvedAmountInr: c.claimedAmountInr })}>
                  Settle Offline
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export function TelemedicineDashboard() {
  const qc = useQueryClient();
  const [message, setMessage] = useState('');
  const [selectedAptId, setSelectedAptId] = useState('apt-1002');

  const { data } = useQuery<{
    sessions: Appointment[];
    messages: TelemedicineMessage[];
    webrtcStatus: string;
  }>({
    queryKey: ['services-telemedicine'],
    queryFn: () => apiRequest('/services/telemedicine'),
  });

  const sendMsg = useMutation({
    mutationFn: () =>
      apiRequest('/services/telemedicine/messages', {
        method: 'POST',
        body: JSON.stringify({ appointmentId: selectedAptId, message }),
      }),
    onSuccess: () => {
      setMessage('');
      qc.invalidateQueries({ queryKey: ['services-telemedicine'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-[#0B4D8C] dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200 flex items-center justify-between gap-2">
        <span>
          <strong>Audio/Video Status:</strong> <code className="font-mono">{data?.webrtcStatus || 'awaiting_webrtc_signaling_turn_configuration'}</code> — Live clinical text consultation chat is active and persisted.
        </span>
        <Badge variant="info">Consent-Gated</Badge>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Virtual Waiting Room</CardTitle></CardHeader>
          <CardContent className="space-y-2.5">
            {(data?.sessions || []).length === 0 ? (
              <p className="text-xs text-slate-500">No telemedicine slots scheduled yet. Default chat thread active.</p>
            ) : (
              (data?.sessions || []).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedAptId(s.id)}
                  className={`w-full rounded-lg border p-3 text-left text-xs ${
                    selectedAptId === s.id ? 'border-[#0B4D8C] bg-sky-50/60 dark:bg-sky-950/40' : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <p className="font-bold">{s.patientName}</p>
                  <p className="text-slate-500">{s.doctorName} · {s.slot}</p>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#0B4D8C]" />
              <span>Telemedicine Consultation Chat</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-900/40">
              {(data?.messages || []).map((m) => (
                <div key={m.id} className="rounded-lg bg-white p-2.5 text-xs shadow-2xs dark:bg-[#0F2337]">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-bold text-slate-800 dark:text-slate-200">{m.senderName} ({m.senderRole})</span>
                    <span className="font-mono">{formatTimestampShort(m.createdAt)}</span>
                  </div>
                  <p className="mt-1">{m.message}</p>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (message.trim()) sendMsg.mutate();
              }}
              className="flex gap-2"
            >
              <Input
                placeholder="Type clinical follow-up note or symptom update..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <Button type="submit">Send</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function HomeHealthcareDashboard() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Home Nursing & Physio" value="Active" tone="teal" icon={<HeartPulse className="h-4 w-4" />} />
        <KpiCard label="Home Sample Collection" value="Scheduled" tone="info" />
        <KpiCard label="Payment Policy" value="Cash on Visit" />
      </div>
      <EmergencyServicesBillingPanel mode="services" />
    </div>
  );
}

export function EquipmentRentalDashboard() {
  const qc = useQueryClient();
  const [durationDays, setDurationDays] = useState(5);
  const [notice, setNotice] = useState<string | null>(null);

  const { data } = useQuery<{
    assets: EquipmentAsset[];
    rentals: EquipmentRentalBooking[];
  }>({
    queryKey: ['services-equipment-rental'],
    queryFn: () => apiRequest('/services/equipment-rental'),
  });

  const bookMutation = useMutation({
    mutationFn: (assetId: string) =>
      apiRequest('/services/equipment-rental/book', {
        method: 'POST',
        body: JSON.stringify({ assetId, durationDays: Number(durationDays) }),
      }),
    onSuccess: () => {
      setNotice('Medical equipment reserved and offline invoice created.');
      qc.invalidateQueries({ queryKey: ['services-equipment-rental'] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const updateRental = useMutation({
    mutationFn: ({ id, status }: { id: string; status: EquipmentRentalBooking['status'] }) =>
      apiRequest(`/services/equipment-rental/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          returnConditionNote: status === 'returned_inspected' ? 'Cleaned, calibrated, oxygen flow checked' : undefined,
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services-equipment-rental'] }),
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Catalogue Devices" value={data?.assets.length || 0} tone="info" icon={<Truck className="h-4 w-4" />} />
        <KpiCard label="Available Units" value={(data?.assets || []).reduce((acc, a) => acc + a.availableUnits, 0)} tone="teal" />
        <KpiCard label="Active Rentals" value={(data?.rentals || []).filter((r) => r.status !== 'returned_inspected' && r.status !== 'cancelled').length} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Rent Oxygen Concentrators, Monitors & Homecare Beds</CardTitle>
          <CardDescription>Select rental duration (days) and reserve equipment with offline cash-on-delivery billing.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <label className="text-xs font-semibold">Rental Duration (Days):</label>
            <Input type="number" min={1} max={180} value={durationDays} onChange={(e) => setDurationDays(Number(e.target.value))} className="w-24" />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {(data?.assets || []).map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800 space-y-2">
                <p className="font-bold text-sm">{a.name}</p>
                <p className="text-slate-500">{a.category} · {a.city}</p>
                <p className="font-mono font-bold text-[#0B4D8C]">{formatCurrencyInr(a.dailyRateInr)} / day</p>
                <p className="font-mono">Available: {a.availableUnits} / {a.totalUnits}</p>
                <Button size="sm" className="w-full" disabled={a.availableUnits <= 0} onClick={() => bookMutation.mutate(a.id)}>
                  Reserve for {durationDays} Days ({formatCurrencyInr(a.dailyRateInr * durationDays)})
                </Button>
              </div>
            ))}
          </div>
          {notice && <p className="text-xs font-semibold text-[#0F766E]">{notice}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Delivery, Active Tracking & Return Condition Inspection</CardTitle></CardHeader>
        <CardContent className="space-y-2.5">
          {(data?.rentals || []).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <div>
                <p className="font-bold">{r.assetName} ({r.durationDays} days)</p>
                <p className="text-slate-500">{r.patientName} · Total {formatCurrencyInr(r.totalFeeInr)} {r.returnConditionNote ? `· ${r.returnConditionNote}` : ''}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={r.status === 'returned_inspected' ? 'success' : 'info'}>{r.status.replace(/_/g, ' ')}</Badge>
                {r.status !== 'returned_inspected' && r.status !== 'cancelled' && (
                  <Button size="sm" variant="outline" onClick={() => updateRental.mutate({ id: r.id, status: 'returned_inspected' })}>
                    Inspect & Return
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

export function VaccinationDashboard() {
  const qc = useQueryClient();
  const [doseNumber, setDoseNumber] = useState('Annual Dose 2026');
  const [scheduledDate, setScheduledDate] = useState('2026-12-18');
  const [notice, setNotice] = useState<string | null>(null);

  const { data } = useQuery<{
    lots: VaccineInventoryLot[];
    records: VaccinationRecord[];
  }>({
    queryKey: ['services-vaccination'],
    queryFn: () => apiRequest('/services/vaccination'),
  });

  const bookDose = useMutation({
    mutationFn: (lotId: string) =>
      apiRequest('/services/vaccination/book', {
        method: 'POST',
        body: JSON.stringify({ lotId, doseNumber, scheduledDate }),
      }),
    onSuccess: () => {
      setNotice('Vaccination slot scheduled and cold-chain batch dose reserved.');
      qc.invalidateQueries({ queryKey: ['services-vaccination'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Vaccine Lots in Cold Chain" value={data?.lots.length || 0} tone="info" icon={<Syringe className="h-4 w-4" />} />
        <KpiCard label="Total Doses Available" value={(data?.lots || []).reduce((acc, l) => acc + l.dosesAvailable, 0)} tone="teal" />
        <KpiCard label="Immunization Certificates" value={data?.records.length || 0} />
      </div>

      <Card>
        <CardHeader><CardTitle>Cold-Chain Vaccine Inventory & Dose Scheduling</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Input value={doseNumber} onChange={(e) => setDoseNumber(e.target.value)} className="max-w-xs" placeholder="Dose label" />
            <Input type="date" value={scheduledDate} onChange={(e) => setScheduledDate(e.target.value)} className="max-w-xs" />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {(data?.lots || []).map((l) => (
              <div key={l.id} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{l.vaccineName}</span>
                  <Badge variant="info">{l.coldChainTempC}°C Cold Chain</Badge>
                </div>
                <p className="text-slate-500">{l.centerName} · Batch <span className="font-mono">{l.batchNumber}</span></p>
                <p className="font-mono">Available: {l.dosesAvailable} doses · Exp: {l.expiryDate}</p>
                <Button size="sm" onClick={() => bookDose.mutate(l.id)}>Schedule Immunization</Button>
              </div>
            ))}
          </div>
          {notice && <p className="text-xs font-semibold text-[#0F766E]">{notice}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Immunization Records & Certificates</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {(data?.records || []).map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
              <div>
                <p className="font-bold">{r.vaccineName} — {r.doseNumber}</p>
                <p className="text-slate-500">{r.centerName} · Date: <span className="font-mono">{r.administeredDate}</span></p>
              </div>
              <Badge variant={r.status === 'administered' ? 'success' : 'info'}>{r.status}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export function SupportGrievanceDashboard() {
  const qc = useQueryClient();
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<SupportTicket['category']>('grievance');
  const [priority, setPriority] = useState<SupportTicket['priority']>('medium');

  const { data } = useQuery<{
    tickets: SupportTicket[];
  }>({
    queryKey: ['services-support'],
    queryFn: () => apiRequest('/services/support'),
  });

  const createTicket = useMutation({
    mutationFn: () =>
      apiRequest('/services/support', {
        method: 'POST',
        body: JSON.stringify({ category, priority, subject, description }),
      }),
    onSuccess: () => {
      setSubject('');
      setDescription('');
      qc.invalidateQueries({ queryKey: ['services-support'] });
    },
  });

  const resolveTicket = useMutation({
    mutationFn: ({ id, status }: { id: string; status: SupportTicket['status'] }) =>
      apiRequest(`/services/support/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolutionNote: `Updated to ${status}` }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['services-support'] }),
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Total Tickets" value={data?.tickets.length || 0} tone="info" icon={<TicketCheck className="h-4 w-4" />} />
        <KpiCard label="Open / Escalated" value={(data?.tickets || []).filter((t) => t.status !== 'resolved').length} tone="warning" />
        <KpiCard label="Resolved" value={(data?.tickets || []).filter((t) => t.status === 'resolved').length} tone="teal" />
      </div>

      <Card>
        <CardHeader><CardTitle>Raise Support Request or Patient Grievance</CardTitle></CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createTicket.mutate();
            }}
            className="grid gap-3 sm:grid-cols-2"
          >
            <Input placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} required />
            <div className="flex gap-2">
              <SelectInput value={category} onChange={(e) => setCategory(e.target.value as SupportTicket['category'])}>
                <option value="grievance">Grievance</option>
                <option value="billing">Offline Billing</option>
                <option value="appointment">Appointment</option>
                <option value="emergency_feedback">Emergency Feedback</option>
                <option value="technical">Technical Issue</option>
              </SelectInput>
              <SelectInput value={priority} onChange={(e) => setPriority(e.target.value as SupportTicket['priority'])}>
                <option value="low">Low (24h SLA)</option>
                <option value="medium">Medium (24h SLA)</option>
                <option value="high">High (12h SLA)</option>
                <option value="critical">Critical (4h SLA)</option>
              </SelectInput>
            </div>
            <Input className="sm:col-span-2" placeholder="Detailed description..." value={description} onChange={(e) => setDescription(e.target.value)} required />
            <div><Button type="submit">Submit Ticket</Button></div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>SLA Ticket Queue & Escalation Workflow</CardTitle></CardHeader>
        <CardContent className="space-y-2.5">
          {(data?.tickets || []).map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <div>
                <p className="font-bold">{t.subject}</p>
                <p className="text-slate-500">{t.reporterName} · {t.category} · SLA {t.slaHours}h · {t.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={t.status === 'resolved' ? 'success' : t.status === 'escalated' ? 'danger' : 'warning'}>{t.status}</Badge>
                {t.status !== 'resolved' && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => resolveTicket.mutate({ id: t.id, status: 'escalated' })}>Escalate</Button>
                    <Button size="sm" onClick={() => resolveTicket.mutate({ id: t.id, status: 'resolved' })}>Resolve</Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
