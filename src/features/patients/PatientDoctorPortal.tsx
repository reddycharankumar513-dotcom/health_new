import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, FileText, ShieldAlert, Stethoscope, UserPlus, Users } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { isRoleAllowed } from '../../utils/domainRules';
import type { Appointment, Doctor, FamilyMember, MedicalRecord, UserRole } from '../../types/healthcare';

export function PatientDoctorPortal({ mode }: { mode: 'patient' | 'doctor' }) {
  const qc = useQueryClient();
  const { demoRole } = useAppStore();
  const canViewPatientData = isRoleAllowed(demoRole, 'view_patient_portal') || demoRole === 'hospital_admin';

  const [selectedDoctorId, setSelectedDoctorId] = useState('doc-1');
  const [selectedSlot, setSelectedSlot] = useState('11:30 AM');
  const [consultType, setConsultType] = useState<'opd' | 'telemedicine' | 'follow_up'>('opd');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [familyForm, setFamilyForm] = useState({ name: '', relation: 'Spouse', age: 32, bloodGroup: 'O+' });
  const [clinicalNote, setClinicalNote] = useState({ recordType: 'consultation' as 'consultation' | 'prescription', title: '', summary: '' });
  const [providerApp, setProviderApp] = useState({
    requestedRole: 'doctor' as UserRole,
    organizationName: '',
    registrationNumber: '',
    city: 'Bengaluru',
  });

  const { data: doctorsData } = useQuery<{ doctors: Doctor[] }>({
    queryKey: ['doctors'],
    queryFn: () => apiRequest('/doctors'),
  });

  const { data: patientData, isLoading } = useQuery<{
    appointments: Appointment[];
    medicalRecords: MedicalRecord[];
    familyMembers: FamilyMember[];
  }>({
    queryKey: ['patient-me', demoRole],
    queryFn: () => apiRequest('/patients/me'),
    enabled: canViewPatientData,
    retry: false,
  });

  const bookMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ appointment: Appointment; token: { tokenNumber: string }; invoice: { id: string } }>('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          doctorId: selectedDoctorId,
          slot: selectedSlot,
          consultationType: consultType,
          reason,
        }),
      }),
    onSuccess: (res) => {
      setFeedback({
        type: 'ok',
        text: `Appointment booked (${res.token.tokenNumber}). Offline invoice ${res.invoice.id} created for pay-at-facility settlement.`,
      });
      setReason('');
      qc.invalidateQueries({ queryKey: ['patient-me'] });
      qc.invalidateQueries({ queryKey: ['queues'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Booking failed' }),
  });

  const cancelAptMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/appointments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patient-me'] }),
  });

  const addFamilyMutation = useMutation({
    mutationFn: () =>
      apiRequest('/patients/family', {
        method: 'POST',
        body: JSON.stringify(familyForm),
      }),
    onSuccess: () => {
      setFamilyForm({ name: '', relation: 'Spouse', age: 32, bloodGroup: 'O+' });
      qc.invalidateQueries({ queryKey: ['patient-me'] });
    },
  });

  const toggleConsentMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/patients/family/${id}/consent`, { method: 'PATCH' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['patient-me'] }),
  });

  const clinicalRecordMutation = useMutation({
    mutationFn: () =>
      apiRequest('/doctor/clinical-records', {
        method: 'POST',
        body: JSON.stringify(clinicalNote),
      }),
    onSuccess: () => {
      setClinicalNote({ recordType: 'consultation', title: '', summary: '' });
      setFeedback({ type: 'ok', text: 'Signed clinical record added to authorized patient EHR.' });
      qc.invalidateQueries({ queryKey: ['patient-me'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unauthorized' }),
  });

  const providerApplyMutation = useMutation({
    mutationFn: () =>
      apiRequest('/auth/provider-apply', {
        method: 'POST',
        body: JSON.stringify(providerApp),
      }),
    onSuccess: () => {
      setProviderApp({ requestedRole: 'doctor', organizationName: '', registrationNumber: '', city: 'Bengaluru' });
      setFeedback({ type: 'ok', text: 'Provider verification application submitted to Super Admin Console.' });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (err) => setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Submission failed' }),
  });

  const selectedDoc = doctorsData?.doctors.find((d) => d.id === selectedDoctorId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {mode === 'doctor' ? 'Doctor Clinical Workspace' : 'Patient Health Portal'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {mode === 'doctor'
              ? 'Manage OPD consultations, authorized medical history, clinical notes, and digital prescriptions.'
              : 'Book verified specialists, manage family caregiver consent, and inspect longitudinal health records.'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Booking or Clinician Note Authoring */}
        <div className="lg:col-span-5 space-y-6">
          {mode === 'patient' ? (
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold mb-4">
                <CalendarPlus className="w-4 h-4 text-[#2563EB]" />
                <span>Book Verified Consultation</span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  bookMutation.mutate();
                }}
                className="space-y-3"
              >
                <div>
                  <label htmlFor="doc-select" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Select Specialist
                  </label>
                  <select
                    id="doc-select"
                    value={selectedDoctorId}
                    onChange={(e) => {
                      const d = doctorsData?.doctors.find((item) => item.id === e.target.value);
                      setSelectedDoctorId(e.target.value);
                      if (d?.availableSlots[0]) setSelectedSlot(d.availableSlots[0]);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(doctorsData?.doctors || []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} · {d.specialty} (₹{d.consultationFeeInr})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="slot-select" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Time Slot
                    </label>
                    <select
                      id="slot-select"
                      value={selectedSlot}
                      onChange={(e) => setSelectedSlot(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {(selectedDoc?.availableSlots || ['10:00 AM', '11:30 AM', '04:00 PM']).map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="consult-type" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Mode
                    </label>
                    <select
                      id="consult-type"
                      value={consultType}
                      onChange={(e) => setConsultType(e.target.value as typeof consultType)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="opd">In-Person OPD</option>
                      <option value="telemedicine">Telemedicine</option>
                      <option value="follow_up">Follow-Up</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="apt-reason" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Clinical Reason / Symptoms
                  </label>
                  <input
                    id="apt-reason"
                    type="text"
                    required
                    placeholder="e.g., Persistent headache for 3 days"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                </div>

                <button
                  type="submit"
                  disabled={bookMutation.isPending}
                  className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
                >
                  {bookMutation.isPending ? 'Booking...' : 'Confirm Booking (Pay at Facility)'}
                </button>
              </form>
            </div>
          ) : (
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold mb-4">
                <Stethoscope className="w-4 h-4 text-[#0D9488]" />
                <span>Finalize Clinical Note / Digital Prescription</span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  clinicalRecordMutation.mutate();
                }}
                className="space-y-3"
              >
                <div>
                  <label htmlFor="rec-type" className="block text-xs font-medium mb-1">Document Type</label>
                  <select
                    id="rec-type"
                    value={clinicalNote.recordType}
                    onChange={(e) => setClinicalNote({ ...clinicalNote, recordType: e.target.value as 'consultation' | 'prescription' })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="consultation">Signed Consultation Note</option>
                    <option value="prescription">Digital Prescription (Rx)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="rec-title" className="block text-xs font-medium mb-1">Title</label>
                  <input
                    id="rec-title"
                    type="text"
                    required
                    placeholder="e.g., Hypertension Follow-Up Plan"
                    value={clinicalNote.title}
                    onChange={(e) => setClinicalNote({ ...clinicalNote, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                </div>
                <div>
                  <label htmlFor="rec-summary" className="block text-xs font-medium mb-1">Clinical Summary / Dosage</label>
                  <textarea
                    id="rec-summary"
                    rows={3}
                    required
                    placeholder="Clinical assessment, investigations ordered, or medication regimen..."
                    value={clinicalNote.summary}
                    onChange={(e) => setClinicalNote({ ...clinicalNote, summary: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700 transition-colors"
                >
                  Sign & Publish to EHR
                </button>
              </form>
            </div>
          )}

          {/* Family & Caregiver Consent Management */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Users className="w-4 h-4 text-[#0D9488]" />
              <span>Family Dependents & Caregiver Consent</span>
            </div>
            <div className="space-y-2.5">
              {(patientData?.familyMembers || []).map((fam) => (
                <div key={fam.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{fam.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {fam.relation} · Age {fam.age} · Blood {fam.bloodGroup}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleConsentMutation.mutate(fam.id)}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                      fam.caregiverAccessGranted
                        ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {fam.caregiverAccessGranted ? 'Consent Granted' : 'Grant Consent'}
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                addFamilyMutation.mutate();
              }}
              className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
            >
              <input
                type="text"
                required
                placeholder="Dependent name"
                value={familyForm.name}
                onChange={(e) => setFamilyForm({ ...familyForm, name: e.target.value })}
                className="col-span-2 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <input
                type="text"
                required
                placeholder="Relation"
                value={familyForm.relation}
                onChange={(e) => setFamilyForm({ ...familyForm, relation: e.target.value })}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-700"
              >
                Add Family Member
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Appointments + Longitudinal EHR + Provider Application */}
        <div className="lg:col-span-7 space-y-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-semibold mb-3">Appointments & Consultation Queue</h2>
            {!canViewPatientData ? (
              <p className="text-sm text-slate-500">
                Appointments & patient EHR records are restricted for the "{demoRole}" role. Switch to Patient, Caregiver, or Doctor to inspect clinical records.
              </p>
            ) : isLoading ? (
              <p className="text-sm text-slate-500">Loading appointments...</p>
            ) : (patientData?.appointments || []).length === 0 ? (
              <p className="text-sm text-slate-500">No appointments booked yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(patientData?.appointments || []).map((apt) => (
                  <div key={apt.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {apt.consultationType.toUpperCase()} · {apt.slot} · Token {apt.tokenNumber || 'Assigned at Desk'} · Status: {apt.status}
                      </p>
                      <p className="text-sm font-semibold mt-0.5">
                        {apt.doctorName} — {apt.hospitalName}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{apt.reason}</p>
                    </div>
                    {apt.status !== 'cancelled' && apt.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => cancelAptMutation.mutate(apt.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-400 hover:text-red-600 transition-colors self-start sm:self-center"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 mb-3">
              <FileText className="w-4 h-4 text-[#2563EB]" />
              <h2 className="text-base font-semibold">Longitudinal Electronic Health Records (Consent-Gated)</h2>
            </div>
            <div className="space-y-3">
              {(patientData?.medicalRecords || []).map((rec) => (
                <div key={rec.id} className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#0D9488]">
                      {rec.recordType.replace('_', ' ')} · {rec.date} · {rec.verifiedByClinician ? 'Clinician Verified' : 'Patient Uploaded'}
                    </span>
                    <span className="text-xs text-slate-500">{rec.clinicianName}</span>
                  </div>
                  <h3 className="text-sm font-semibold mt-1">{rec.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{rec.summary}</p>
                </div>
              ))}
              {!patientData?.medicalRecords?.length && (
                <div className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Records restricted for your current administrative role or none recorded yet.</span>
                </div>
              )}
            </div>
          </div>

          {/* Healthcare Provider Verification Application */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 text-sm font-semibold mb-3">
              <UserPlus className="w-4 h-4 text-[#2563EB]" />
              <span>Healthcare Provider Registration (Requires Admin Verification)</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                providerApplyMutation.mutate();
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <select
                aria-label="Requested provider role"
                value={providerApp.requestedRole}
                onChange={(e) => setProviderApp({ ...providerApp, requestedRole: e.target.value as UserRole })}
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="doctor">Doctor (NMC Registration)</option>
                <option value="hospital_admin">Hospital Administrator</option>
                <option value="pharmacy_admin">Pharmacy Administrator</option>
                <option value="lab_admin">Laboratory Administrator</option>
                <option value="ambulance_operator">Ambulance Operator</option>
              </select>
              <input
                type="text"
                required
                placeholder="Organization / Clinic Name"
                value={providerApp.organizationName}
                onChange={(e) => setProviderApp({ ...providerApp, organizationName: e.target.value })}
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <input
                type="text"
                required
                placeholder="License / Registration No."
                value={providerApp.registrationNumber}
                onChange={(e) => setProviderApp({ ...providerApp, registrationNumber: e.target.value })}
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700 transition-colors"
              >
                Submit Credentials for Review
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
