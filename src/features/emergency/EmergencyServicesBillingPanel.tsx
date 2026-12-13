import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ambulance,
  Bell,
  CheckCircle2,
  Droplets,
  FileCheck,
  HeartHandshake,
  LocateFixed,
  PhoneCall,
  Plus,
  Printer,
  Receipt,
  Share2,
  Shield,
  Syringe,
  Trash2,
  UserCheck,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { isTerminalEmergencyStatus } from '../../utils/domainRules';
import type {
  AmbulanceLocation,
  AmbulanceUnit,
  BloodBank,
  DispatchAttempt,
  EmergencyCategory,
  EmergencyContact,
  EmergencyNotification,
  EmergencyRequest,
  HomeHealthcareServiceBooking,
  Hospital,
  HospitalEmergencyUnit,
  InsurancePolicy,
  OfflineInvoice,
  VaccinationRecord,
} from '../../types/healthcare';
import { EmergencyTrackingMap } from './EmergencyTrackingMap';
import { EmergencySosButton } from './GlobalSosTrigger';

export function EmergencyServicesBillingPanel({
  mode,
}: {
  mode: 'emergency' | 'services' | 'billing';
}) {
  const qc = useQueryClient();
  const { demoRole, setActiveSection } = useAppStore();

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Emergency state
  const [sosCity, setSosCity] = useState('Bengaluru');
  const [sosLocation, setSosLocation] = useState('');
  const [sosSeverity, setSosSeverity] = useState<'critical' | 'urgent'>('critical');
  const [sosCategory, setSosCategory] = useState<EmergencyCategory>('cardiac');
  const [sosRequestedFor, setSosRequestedFor] = useState<'self' | 'other'>('self');
  const [sosPatientName, setSosPatientName] = useState('Emergency Patient');
  const [sosCoords, setSosCoords] = useState<{ lat: number | null; lng: number | null; accuracy: number | null }>({
    lat: null,
    lng: null,
    accuracy: null,
  });
  const [selectedRequestId, setSelectedRequestId] = useState<string>('emg-901');
  const [newContact, setNewContact] = useState<{
    name: string;
    relation: string;
    phone: string;
    preferredChannel: 'sms_and_push' | 'push' | 'sms';
  }>({ name: '', relation: 'Family', phone: '', preferredChannel: 'sms_and_push' });
  const [pushPerm, setPushPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'
  );
  const [cityFilter, setCityFilter] = useState('');
  const [bloodBankId, setBloodBankId] = useState('bb-1');
  const [bloodGroup, setBloodGroup] = useState<'A+' | 'A-' | 'B+' | 'B-' | 'O+' | 'O-' | 'AB+' | 'AB-'>('O+');
  const [bloodUnits, setBloodUnits] = useState(1);

  // Home Healthcare state
  const [hhcForm, setHhcForm] = useState<{
    serviceType: HomeHealthcareServiceBooking['serviceType'];
    itemOrVisitName: string;
    scheduledDate: string;
    feeInr: number;
  }>({
    serviceType: 'Home Nursing',
    itemOrVisitName: 'Post-Operative Wound Care Visit',
    scheduledDate: '2026-12-12',
    feeInr: 1200,
  });

  // Offline Billing state
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<OfflineInvoice['paymentMode']>('pay_at_hospital');
  const [paidAmount, setPaidAmount] = useState<number>(800);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [receiptInvoice, setReceiptInvoice] = useState<OfflineInvoice | null>(null);

  // Queries
  const { data: emergencyData } = useQuery<{
    emergencyHospitals: Hospital[];
    hospitalEmergencyUnits: HospitalEmergencyUnit[];
    ambulances: AmbulanceUnit[];
    ambulanceLocations: AmbulanceLocation[];
    requests: EmergencyRequest[];
    dispatchAttempts: DispatchAttempt[];
    emergencyContacts: EmergencyContact[];
    notifications?: EmergencyNotification[];
    smsWebhookConfigured?: boolean;
    bloodBanks: BloodBank[];
  }>({
    queryKey: ['emergency-overview', demoRole],
    queryFn: () => apiRequest('/emergency/overview'),
    enabled: mode === 'emergency',
    refetchInterval: 5000,
  });

  useEffect(() => {
    if (mode !== 'emergency') return;
    const es = new EventSource('/api/v1/emergency/stream');
    const refresh = () => qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    const onSosOrAssign = (evt: MessageEvent) => {
      refresh();
      if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
        try {
          const payload = JSON.parse(evt.data || '{}') as { requestId?: string; status?: string };
          new window.Notification('Bharat HealthConnect Emergency Alert', {
            body: `SOS ${payload.requestId || ''} update: ${payload.status || 'Live dispatch active'}`,
          });
        } catch {
          // ignore notification failure
        }
      }
    };
    es.addEventListener('sos_created', onSosOrAssign);
    es.addEventListener('ambulance_assigned', onSosOrAssign);
    es.addEventListener('dispatch_escalated', refresh);
    es.addEventListener('ambulance_location_updated', refresh);
    es.addEventListener('trip_stage_updated', refresh);
    es.addEventListener('hospital_acknowledged', refresh);
    es.addEventListener('sos_cancelled', refresh);
    return () => es.close();
  }, [mode, qc]);

  const { data: servicesData } = useQuery<{
    telemedicineStatus: string;
    abdmStatus: {
      abdmSandboxEnabled: boolean;
      abhaIntegration: string;
      hfrRegistry: string;
      hprRegistry: string;
      fhirBundleReady: boolean;
    };
    insurancePolicies: InsurancePolicy[];
    homeHealthcare: HomeHealthcareServiceBooking[];
    vaccinations: VaccinationRecord[];
  }>({
    queryKey: ['services-overview', demoRole],
    queryFn: () => apiRequest('/services/overview'),
    enabled: mode === 'services',
  });

  const { data: billingData } = useQuery<{ invoices: OfflineInvoice[] }>({
    queryKey: ['invoices', demoRole],
    queryFn: () => apiRequest('/billing/invoices'),
    enabled: mode === 'billing',
  });

  const captureBrowserGps = () => {
    if (!navigator.geolocation) {
      setNotice({ type: 'err', text: 'GPS unavailable in this browser. Enter manual address below.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSosCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 15),
        });
        setNotice({
          type: 'ok',
          text: `Captured GPS: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)} (±${Math.round(pos.coords.accuracy || 15)}m).`,
        });
      },
      () => {
        setNotice({ type: 'err', text: 'Location permission declined — manual address entry remains active.' });
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  // Mutations
  const sosMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ emergencyRequest: EmergencyRequest; notice: string }>('/emergency/sos', {
        method: 'POST',
        body: JSON.stringify({
          requestedFor: sosRequestedFor,
          patientName: sosPatientName.trim() || 'Emergency Patient',
          emergencyCategory: sosCategory,
          city: sosCity,
          locationNote: sosLocation,
          severity: sosSeverity,
          lat: sosCoords.lat,
          lng: sosCoords.lng,
          accuracyMeters: sosCoords.accuracy,
          locationSource: sosCoords.lat !== null ? 'gps' : 'manual',
          notifyContactsAuthorized: true,
        }),
      }),
    onSuccess: (res) => {
      setSosLocation('');
      setSelectedRequestId(res.emergencyRequest.id);
      setNotice({ type: 'ok', text: `${res.emergencyRequest.id}: ${res.notice}` });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'SOS request failed' }),
  });

  const hospitalAckMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(
        `/emergency/hospital/requests/${id}/acknowledge`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Hospital ED acknowledged ${res.emergencyRequest.id} (${res.emergencyRequest.hospitalAckBy}).`,
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Hospital staff role required to acknowledge' }),
  });

  const cancelSosMutation = useMutation({
    mutationFn: (req: EmergencyRequest) =>
      apiRequest<{ emergencyRequest: EmergencyRequest }>(`/emergency/sos/${req.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled from Emergency Desk', trackingSecret: req.trackingSecret }),
      }),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Cancelled ${res.emergencyRequest.id}. Live location sharing stopped.`,
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Cancel failed' }),
  });

  const addContactMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ contact: EmergencyContact }>('/emergency/contacts', {
        method: 'POST',
        body: JSON.stringify(newContact),
      }),
    onSuccess: () => {
      setNewContact({ name: '', relation: 'Family', phone: '', preferredChannel: 'sms_and_push' });
      setNotice({ type: 'ok', text: 'Emergency contact authorized and saved.' });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to add contact' }),
  });

  const notifyContactsMutation = useMutation({
    mutationFn: (requestId: string) =>
      apiRequest<{ sentCount: number }>(`/emergency/requests/${requestId}/notify-contacts`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Dispatched ${res.sentCount} authorized emergency contact alert(s) with time-limited tracking link.`,
      });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Unable to notify contacts' }),
  });

  const deleteContactMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ deleted: boolean }>(`/emergency/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
  });

  const bloodRequestMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ message: string }>('/blood-banks/request', {
        method: 'POST',
        body: JSON.stringify({ bloodBankId, bloodGroup, units: bloodUnits }),
      }),
    onSuccess: (res) => setNotice({ type: 'ok', text: res.message }),
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Blood request failed' }),
  });

  const hhcMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ booking: HomeHealthcareServiceBooking }>('/services/home-healthcare', {
        method: 'POST',
        body: JSON.stringify(hhcForm),
      }),
    onSuccess: (res) => {
      setNotice({
        type: 'ok',
        text: `Booked ${res.booking.serviceType} (${res.booking.id}) with cash-on-delivery / offline invoice generated.`,
      });
      qc.invalidateQueries({ queryKey: ['services-overview'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Booking failed' }),
  });

  const recordOfflineMutation = useMutation({
    mutationFn: (invoiceId: string) =>
      apiRequest<{ invoice: OfflineInvoice }>(`/billing/invoices/${invoiceId}/record-offline`, {
        method: 'POST',
        body: JSON.stringify({
          paidInr: paidAmount,
          paymentMode,
          discountInr: discountAmount,
        }),
      }),
    onSuccess: (res) => {
      setReceiptInvoice(res.invoice);
      setNotice({
        type: 'ok',
        text: `Offline payment receipt ${res.invoice.receiptNumber} recorded (${res.invoice.status}).`,
      });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Failed to record offline payment' }),
  });

  const filterLower = cityFilter.trim().toLowerCase();
  const filteredHospitals = (emergencyData?.emergencyHospitals || []).filter(
    (h) => !filterLower || h.city.toLowerCase().includes(filterLower) || h.pinCode.includes(filterLower)
  );
  const trackedRequest =
    emergencyData?.requests.find((r) => r.id === selectedRequestId) ||
    emergencyData?.requests[0];
  const trackedAmbLocation = trackedRequest?.ambulanceId && trackedRequest.locationSharingActive
    ? emergencyData?.ambulanceLocations.find((l) => l.ambulanceId === trackedRequest.ambulanceId) || null
    : null;
  const trackedHospitalUnit = emergencyData?.hospitalEmergencyUnits.find(
    (h) => h.hospitalId === trackedRequest?.targetHospitalId
  );

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-sm font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {mode === 'emergency' && (
        <>
          <div className="p-5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-300">
                <Ambulance className="w-4 h-4" />
                <span>Real-Time Emergency SOS & Ambulance Dispatch Network</span>
              </div>
              <h2 className="mt-1 text-xl font-bold text-[#071A2B] dark:text-white">
                SOS Activation, Live Ambulance Map & Hospital ED Coordination
              </h2>
              <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                Available without login or payment. Nearby verified operators are alerted immediately; dispatch confirmation requires operator acceptance.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <EmergencySosButton />
              <button
                type="button"
                onClick={() => setActiveSection('ambulance_operator')}
                className="px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-xs font-semibold"
              >
                Operator Desk
              </button>
              <a
                href="tel:112"
                className="px-3.5 py-1.5 rounded-lg bg-red-700 text-white font-mono text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>112 / 108</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* SOS Request Form & Live Queue */}
            <div className="lg:col-span-5 space-y-6">
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold">Dispatch Ambulance SOS</h3>
                  <button
                    type="button"
                    onClick={captureBrowserGps}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-[#2563EB]"
                  >
                    <LocateFixed className="w-3.5 h-3.5 text-[#2563EB]" />
                    {sosCoords.lat !== null ? 'GPS Ready' : 'Use GPS'}
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sosMutation.mutate();
                  }}
                  className="space-y-3"
                >
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="sos-for" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Requesting For
                      </label>
                      <select
                        id="sos-for"
                        value={sosRequestedFor}
                        onChange={(e) => setSosRequestedFor(e.target.value as 'self' | 'other')}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="self">Myself</option>
                        <option value="other">Another Person</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="sos-patient" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Patient Name
                      </label>
                      <input
                        id="sos-patient"
                        type="text"
                        required
                        value={sosPatientName}
                        onChange={(e) => setSosPatientName(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="sos-city" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        City
                      </label>
                      <input
                        id="sos-city"
                        type="text"
                        required
                        value={sosCity}
                        onChange={(e) => setSosCity(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                      />
                    </div>
                    <div>
                      <label htmlFor="sos-cat" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Category
                      </label>
                      <select
                        id="sos-cat"
                        value={sosCategory}
                        onChange={(e) => setSosCategory(e.target.value as EmergencyCategory)}
                        className="w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="cardiac">Cardiac</option>
                        <option value="trauma">Trauma</option>
                        <option value="neuro_stroke">Stroke</option>
                        <option value="respiratory">Respiratory</option>
                        <option value="obstetric">Obstetric</option>
                        <option value="general_emergency">General</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="sos-severity" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Severity
                      </label>
                      <select
                        id="sos-severity"
                        value={sosSeverity}
                        onChange={(e) => setSosSeverity(e.target.value as 'critical' | 'urgent')}
                        className="w-full px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="critical">Critical (ALS)</option>
                        <option value="urgent">Urgent (BLS)</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="sos-location" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Pickup Address / Landmark / GPS Fallback
                    </label>
                    <textarea
                      id="sos-location"
                      rows={2}
                      required={sosCoords.lat === null}
                      placeholder="e.g., 100 Feet Road Indiranagar near Metro Station, PIN 560038"
                      value={sosLocation}
                      onChange={(e) => setSosLocation(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sosMutation.isPending}
                    className="w-full py-2.5 text-sm font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-60"
                  >
                    {sosMutation.isPending ? 'Alerting Nearby Ambulances...' : 'Request Emergency Ambulance'}
                  </button>
                </form>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Active & Recent SOS Requests ({emergencyData?.requests.length ?? 0})
                  </h4>
                  {(emergencyData?.requests || []).map((req) => (
                    <div
                      key={req.id}
                      onClick={() => setSelectedRequestId(req.id)}
                      className={`p-3 rounded-lg border space-y-1.5 cursor-pointer transition-colors ${
                        trackedRequest?.id === req.id
                          ? 'border-[#2563EB] bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-red-700 dark:text-red-300">
                          {req.id} · {req.severity.toUpperCase()}
                        </span>
                        <span className="text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {req.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200">
                        {req.patientName} · {req.city} — {req.locationNote}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Matched ED: {req.targetHospitalName}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {req.driverName ? (
                          <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                            Confirmed: {req.assignedCallSign || req.ambulanceId} ({req.driverName})
                          </span>
                        ) : (
                          <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                            {req.status === 'providers_alerted' ? 'Alert sent (not yet assigned)' : 'Pending dispatch'}
                          </span>
                        )}
                        {!isTerminalEmergencyStatus(req.status) && !req.hospitalAcknowledged && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              hospitalAckMutation.mutate(req.id);
                            }}
                            className="px-2 py-1 text-[11px] font-semibold rounded bg-[#0D9488] text-white"
                          >
                            Hospital ED Ack
                          </button>
                        )}
                        {!isTerminalEmergencyStatus(req.status) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              cancelSosMutation.mutate(req);
                            }}
                            className="px-2 py-1 text-[11px] font-semibold rounded border border-red-300 text-red-700 dark:text-red-300"
                          >
                            Cancel SOS
                          </button>
                        )}
                        <Link
                          to={`/track/${req.shareToken}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                        >
                          <Share2 className="w-3 h-3" /> Share Link
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Emergency Contacts Manager & Push / SMS Notification Log */}
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#0D9488]" />
                    <span>Emergency Contacts (Push & SMS Alerts)</span>
                  </h3>
                  <button
                    type="button"
                    onClick={async () => {
                      if (typeof window !== 'undefined' && 'Notification' in window) {
                        const res = await window.Notification.requestPermission();
                        setPushPerm(res);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                  >
                    <Bell className="w-3 h-3 text-[#2563EB]" />
                    <span>{pushPerm === 'granted' ? 'Browser Push Active' : 'Enable Push Alerts'}</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {(emergencyData?.emergencyContacts || []).map((c) => (
                    <div key={c.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-semibold">{c.name} ({c.relation})</p>
                        <p className="font-mono text-slate-500">{c.phone} · {c.preferredChannel.replace(/_/g, ' ')}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteContactMutation.mutate(c.id)}
                        aria-label={`Remove emergency contact ${c.name}`}
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addContactMutation.mutate();
                  }}
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1"
                >
                  <input
                    type="text"
                    required
                    placeholder="Contact Name"
                    value={newContact.name}
                    onChange={(e) => setNewContact({ ...newContact, name: e.target.value })}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Phone (+91...)"
                    value={newContact.phone}
                    onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                  <select
                    aria-label="Notification channel"
                    value={newContact.preferredChannel}
                    onChange={(e) =>
                      setNewContact({
                        ...newContact,
                        preferredChannel: e.target.value as 'sms_and_push' | 'push' | 'sms',
                      })
                    }
                    className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="sms_and_push">SMS + Push</option>
                    <option value="push">Push Only</option>
                    <option value="sms">SMS Webhook</option>
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </form>

                {trackedRequest && !isTerminalEmergencyStatus(trackedRequest.status) && (
                  <button
                    type="button"
                    disabled={notifyContactsMutation.isPending}
                    onClick={() => notifyContactsMutation.mutate(trackedRequest.id)}
                    className="w-full py-2 text-xs font-semibold rounded-lg border border-[#0D9488] text-[#0D9488] hover:bg-teal-50 dark:hover:bg-teal-950/30"
                  >
                    Notify Authorized Contacts for {trackedRequest.id}
                  </button>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="font-semibold uppercase">Emergency Alert Log</span>
                    <span className="font-mono">
                      SMS Webhook: {emergencyData?.smsWebhookConfigured ? 'Configured' : 'Unconfigured'}
                    </span>
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5">
                    {(emergencyData?.notifications || []).slice(0, 6).map((n) => (
                      <div key={n.id} className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 space-y-0.5">
                        <div className="flex items-center justify-between font-mono">
                          <span className="font-semibold">{n.recipientLabel}</span>
                          <span className="text-[#0D9488]">{n.channel} · {n.deliveryStatus}</span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{n.messageSummary}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Live Map + Blood Bank + Hospital Directory */}
            <div className="lg:col-span-7 space-y-6">
              {trackedRequest && (
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <h3 className="text-base font-semibold">
                      Live Tracking: {trackedRequest.id} ({trackedRequest.status.replace(/_/g, ' ')})
                    </h3>
                    <span className="font-mono text-slate-500">
                      {trackedRequest.hospitalSelectionReason}
                    </span>
                  </div>
                  <EmergencyTrackingMap
                    pickupLat={trackedRequest.lat}
                    pickupLng={trackedRequest.lng}
                    pickupLabel={trackedRequest.locationNote}
                    ambulanceLocation={trackedAmbLocation}
                    ambulanceCallSign={trackedRequest.assignedCallSign}
                    hospitalLat={trackedHospitalUnit?.lat ?? null}
                    hospitalLng={trackedHospitalUnit?.lng ?? null}
                    hospitalName={trackedRequest.targetHospitalName}
                    encodedPolyline={trackedRequest.routeEncodedPolyline}
                    etaMinutes={trackedRequest.etaMinutes}
                    locationSharingActive={trackedRequest.locationSharingActive}
                    heightClassName="h-[300px]"
                  />
                </div>
              )}

              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-base font-semibold flex items-center gap-2">
                    <Droplets className="w-4 h-4 text-red-600" />
                    <span>Blood Bank Inventory & Cross-Match Request</span>
                  </h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(emergencyData?.bloodBanks || []).map((bank) => (
                    <div key={bank.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                      <div>
                        <p className="text-sm font-semibold">{bank.name}</p>
                        <p className="text-xs text-slate-500">{bank.city} · Demo Inventory</p>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 text-center font-mono text-xs tabular-nums">
                        {Object.entries(bank.inventory).map(([grp, count]) => (
                          <div key={grp} className="p-1.5 rounded bg-slate-50 dark:bg-slate-800/70">
                            <div className="font-bold text-[#071A2B] dark:text-white">{grp}</div>
                            <div className={count <= 2 ? 'text-red-600 font-semibold' : 'text-emerald-700 dark:text-emerald-300'}>
                              {count} u
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    bloodRequestMutation.mutate();
                  }}
                  className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label htmlFor="bb-select" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Blood Bank
                    </label>
                    <select
                      id="bb-select"
                      value={bloodBankId}
                      onChange={(e) => setBloodBankId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      {(emergencyData?.bloodBanks || []).map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="bb-group" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Blood Group
                    </label>
                    <select
                      id="bb-group"
                      value={bloodGroup}
                      onChange={(e) => setBloodGroup(e.target.value as typeof bloodGroup)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      {(['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'] as const).map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="bb-units" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Units (1-6)
                    </label>
                    <input
                      id="bb-units"
                      type="number"
                      min={1}
                      max={6}
                      value={bloodUnits}
                      onChange={(e) => setBloodUnits(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
                    />
                  </div>
                  <button
                    type="submit"
                    className="py-2 px-4 text-sm font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700 transition-colors"
                  >
                    Log Blood Request
                  </button>
                </form>
              </div>

              {/* Emergency Hospitals + Fleet Capabilities */}
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h3 className="text-base font-semibold">Emergency Trauma Hospitals & Fleet</h3>
                  <input
                    type="text"
                    placeholder="Filter by city or PIN code..."
                    value={cityFilter}
                    onChange={(e) => setCityFilter(e.target.value)}
                    aria-label="Filter emergency hospitals by city or PIN"
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredHospitals.map((h) => (
                    <div key={h.id} className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                      <p className="text-sm font-semibold">{h.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {h.city}, {h.state} · PIN {h.pinCode}
                      </p>
                      <p className="text-xs font-mono text-[#2563EB] dark:text-[#22D3EE] mt-1">{h.phone}</p>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(emergencyData?.ambulances || []).map((amb) => (
                    <div key={amb.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs">
                      <p className="font-mono font-bold">{amb.callSign} · {amb.vehicleType}</p>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5">{amb.driverName} · {amb.city}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{amb.capabilities.join(', ')}</p>
                      <p className="mt-1 font-semibold text-[#0D9488]">{amb.status.replace('_', ' ')}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {mode === 'services' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Telemedicine & ABDM Architecture Readiness */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Video className="w-4 h-4 text-[#2563EB]" />
                <span>Telemedicine & India ABDM Architecture Status</span>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">WebRTC Video Signaling</span>
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                    {servicesData?.telemedicineStatus || 'awaiting_webrtc_signaling_integration'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">ABHA (NDHM Sandbox)</span>
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {servicesData?.abdmStatus.abhaIntegration || 'disabled_awaiting_ndhm_sandbox_credentials'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">HFR / HPR Registries</span>
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {servicesData?.abdmStatus.hfrRegistry || 'disabled_awaiting_credentials'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">FHIR R4 Bundle Schema</span>
                  <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                    {servicesData?.abdmStatus.fhirBundleReady ? 'Schema Ready (Local)' : 'Pending'}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                External government health IDs and live WebRTC rooms are explicitly marked disabled until official NDHM sandbox credentials and signaling keys are configured.
              </p>

              {/* Insurance Claims Tracker */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <h4 className="text-sm font-semibold flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#0D9488]" />
                  <span>Insurance Policies & Claim Status</span>
                </h4>
                {(servicesData?.insurancePolicies || []).map((pol) => (
                  <div key={pol.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{pol.providerName}</span>
                      <span className="font-mono tabular-nums">Cover ₹{pol.coverageLimitInr.toLocaleString('en-IN')}</span>
                    </div>
                    <p className="font-mono text-slate-500">{pol.policyNumber} · {pol.status}</p>
                    <p className="text-slate-600 dark:text-slate-300">{pol.verificationNote}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Home Healthcare & Medical Equipment Rentals */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <HeartHandshake className="w-4 h-4 text-[#0D9488]" />
                <span>Home Healthcare & Medical Equipment Rental</span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  hhcMutation.mutate();
                }}
                className="space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="hhc-type" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Service / Rental Type
                    </label>
                    <select
                      id="hhc-type"
                      value={hhcForm.serviceType}
                      onChange={(e) =>
                        setHhcForm({ ...hhcForm, serviceType: e.target.value as HomeHealthcareServiceBooking['serviceType'] })
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="Home Nursing">Home Nursing</option>
                      <option value="Physiotherapy">Physiotherapy</option>
                      <option value="Home Sample Collection">Home Sample Collection</option>
                      <option value="Medical Equipment Rental">Medical Equipment Rental</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="hhc-date" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Preferred Date
                    </label>
                    <input
                      id="hhc-date"
                      type="date"
                      value={hhcForm.scheduledDate}
                      onChange={(e) => setHhcForm({ ...hhcForm, scheduledDate: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="hhc-item" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Visit / Equipment Item
                    </label>
                    <input
                      id="hhc-item"
                      type="text"
                      required
                      value={hhcForm.itemOrVisitName}
                      onChange={(e) => setHhcForm({ ...hhcForm, itemOrVisitName: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                    />
                  </div>
                  <div>
                    <label htmlFor="hhc-fee" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Fee (INR)
                    </label>
                    <input
                      id="hhc-fee"
                      type="number"
                      min={100}
                      max={50000}
                      value={hhcForm.feeInr}
                      onChange={(e) => setHhcForm({ ...hhcForm, feeInr: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
                >
                  Schedule Care / Rental (Cash on Delivery)
                </button>
              </form>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Scheduled Visits & Rentals</h4>
                {(servicesData?.homeHealthcare || []).map((item) => (
                  <div key={item.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold">{item.itemOrVisitName}</p>
                      <p className="text-slate-500">{item.serviceType} · {item.scheduledDate}</p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="font-bold">₹{item.feeInr}</p>
                      <p className="text-[#0D9488]">{item.status}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Vaccination Records */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-semibold flex items-center gap-2 mb-3">
              <Syringe className="w-4 h-4 text-[#10B981]" />
              <span>Immunization & Vaccination Records</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(servicesData?.vaccinations || []).map((v) => (
                <div key={v.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <p className="text-sm font-semibold">{v.vaccineName} ({v.doseNumber})</p>
                  <p className="text-slate-600 dark:text-slate-300">{v.centerName}</p>
                  <p className="font-mono text-slate-500">Administered: {v.administeredDate}</p>
                  {v.nextDueDate && <p className="font-mono text-[#2563EB] dark:text-[#22D3EE]">Next Due: {v.nextDueDate}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {mode === 'billing' && (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-blue-900 dark:text-blue-200">
            <div className="flex items-center gap-2 font-semibold">
              <Receipt className="w-4 h-4" />
              <span>Offline & Pay-at-Facility Billing Only — Zero Online Payment Gateways</span>
            </div>
            <span>Settle invoices at hospital, pharmacy, lab counters, or cash-on-delivery and issue printable receipts.</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-base font-semibold">Facility Invoices ({billingData?.invoices.length ?? 0})</h3>
              <div className="space-y-3">
                {(billingData?.invoices || []).map((inv) => {
                  const netDue = Math.max(0, inv.amountInr - inv.discountInr - inv.paidInr);
                  return (
                    <div key={inv.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#071A2B] dark:text-white">{inv.id}</span>
                          <span className="text-slate-500">· {inv.category}</span>
                          <span
                            className={`font-semibold ${
                              inv.status === 'paid_offline' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {inv.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-sm font-semibold">{inv.description}</p>
                        <p className="text-xs text-slate-500">
                          {inv.patientName} · {inv.facilityName} · Mode: {inv.paymentMode.replaceAll('_', ' ')}
                        </p>
                        {inv.receiptNumber && (
                          <p className="text-xs font-mono text-emerald-700 dark:text-emerald-300">
                            Receipt: {inv.receiptNumber} · Confirmed by {inv.confirmedBy}
                          </p>
                        )}
                      </div>
                      <div className="flex sm:flex-col items-end justify-between gap-2 shrink-0">
                        <div className="text-right font-mono tabular-nums">
                          <p className="text-sm font-bold">₹{inv.amountInr}</p>
                          <p className="text-xs text-slate-500">Due: ₹{netDue}</p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedInvoiceId(inv.id);
                              setPaidAmount(netDue > 0 ? netDue : inv.amountInr);
                              setPaymentMode(inv.paymentMode);
                            }}
                            className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#2563EB] text-white hover:bg-blue-700"
                          >
                            Select
                          </button>
                          {inv.receiptNumber && (
                            <button
                              type="button"
                              onClick={() => setReceiptInvoice(inv)}
                              className="px-2.5 py-1.5 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 hover:border-[#0D9488]"
                            >
                              Receipt
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Staff Offline Settlement Desk + Printable Receipt */}
            <div className="lg:col-span-5 space-y-6">
              <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <FileCheck className="w-4 h-4 text-[#0D9488]" />
                  <span>Record Offline Payment Receipt</span>
                </h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const targetId = selectedInvoiceId || billingData?.invoices[0]?.id;
                    if (targetId) recordOfflineMutation.mutate(targetId);
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label htmlFor="bill-inv" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Invoice ID
                    </label>
                    <select
                      id="bill-inv"
                      value={selectedInvoiceId || billingData?.invoices[0]?.id || ''}
                      onChange={(e) => setSelectedInvoiceId(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                    >
                      {(billingData?.invoices || []).map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.id} — {inv.description.slice(0, 32)} (₹{inv.amountInr})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="bill-paid" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Cash Received (INR)
                      </label>
                      <input
                        id="bill-paid"
                        type="number"
                        min={1}
                        required
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="bill-disc" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Discount (INR)
                      </label>
                      <input
                        id="bill-disc"
                        type="number"
                        min={0}
                        value={discountAmount}
                        onChange={(e) => setDiscountAmount(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="bill-mode" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Offline Settlement Channel
                    </label>
                    <select
                      id="bill-mode"
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value as OfflineInvoice['paymentMode'])}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="pay_at_hospital">Pay at Hospital Counter</option>
                      <option value="pay_at_pharmacy">Pay at Pharmacy Desk</option>
                      <option value="pay_at_laboratory">Pay at Diagnostic Laboratory</option>
                      <option value="cash_on_delivery">Cash on Delivery</option>
                      <option value="cash_counter">General Cash Counter</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={recordOfflineMutation.isPending}
                    className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700 transition-colors"
                  >
                    Confirm Offline Settlement
                  </button>
                </form>
              </div>

              {receiptInvoice && (
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4" /> Official Offline Cash Receipt
                    </span>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      <Printer className="w-3.5 h-3.5" /> Print
                    </button>
                  </div>
                  <div className="text-xs space-y-1 font-mono border-t border-b border-dashed border-slate-300 dark:border-slate-700 py-3">
                    <p>Receipt No: {receiptInvoice.receiptNumber}</p>
                    <p>Invoice ID: {receiptInvoice.id}</p>
                    <p>Patient: {receiptInvoice.patientName}</p>
                    <p>Facility: {receiptInvoice.facilityName}</p>
                    <p>Paid Amount: ₹{receiptInvoice.paidInr}</p>
                    <p>Mode: {receiptInvoice.paymentMode}</p>
                    <p>Verified By: {receiptInvoice.confirmedBy}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
