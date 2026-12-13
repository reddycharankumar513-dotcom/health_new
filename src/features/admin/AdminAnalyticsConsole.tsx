import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, BellRing, LockKeyhole, ShieldAlert, ToggleRight, UserCheck } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { isRoleAllowed } from '../../utils/domainRules';
import type { AIAgentDefinition, AuditLog, Organization, ProviderApplication, UserProfile, UserRole } from '../../types/healthcare';

export function AdminAnalyticsConsole({ mode }: { mode: 'admin' | 'analytics' }) {
  const qc = useQueryClient();
  const { demoRole } = useAppStore();
  const canManageAdmin = isRoleAllowed(demoRole, 'manage_super_admin');

  const [annForm, setAnnForm] = useState({ title: '', body: '' });
  const [orgForm, setOrgForm] = useState({
    name: '',
    orgType: 'hospital' as Organization['orgType'],
    city: 'Bengaluru',
    state: 'Karnataka',
    registrationNumber: '',
  });
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { data: analyticsData } = useQuery<{
    historical: { day: string; opdVisits: number; bedOccupancyPct: number }[];
    opdForecast: {
      sufficientData: boolean;
      predictedValues: number[];
      maeError: number | null;
      explanation: string;
    };
    bedForecast: {
      sufficientData: boolean;
      predictedValues: number[];
      maeError: number | null;
      explanation: string;
    };
    lastUpdatedAt: string;
    insufficientDataSample: {
      sufficientData: boolean;
      explanation: string;
    };
  }>({
    queryKey: ['analytics-overview'],
    queryFn: () => apiRequest('/analytics/overview'),
    enabled: mode === 'analytics',
  });

  const {
    data: adminData,
    error: adminError,
    isLoading: adminLoading,
  } = useQuery<{
    users: UserProfile[];
    organizations: Organization[];
    providerApplications: ProviderApplication[];
    featureFlags: Record<string, boolean>;
    auditLogs: AuditLog[];
    supportTickets: { id: string; submitterName: string; email: string; subject: string; status: string }[];
    announcements: { id: string; title: string; body: string; audience: string }[];
    agents: AIAgentDefinition[];
  }>({
    queryKey: ['admin-overview', demoRole],
    queryFn: () => apiRequest('/admin/overview'),
    enabled: mode === 'admin' && canManageAdmin,
    retry: false,
  });

  const createOrgMutation = useMutation({
    mutationFn: () =>
      apiRequest('/admin/organizations', {
        method: 'POST',
        body: JSON.stringify(orgForm),
      }),
    onSuccess: () => {
      setOrgForm({ name: '', orgType: 'hospital', city: 'Bengaluru', state: 'Karnataka', registrationNumber: '' });
      setNotice({ type: 'ok', text: 'Verified organization tenant registered.' });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const addRoleMutation = useMutation({
    mutationFn: ({ uid, roles }: { uid: string; roles: UserRole[] }) =>
      apiRequest(`/admin/users/${uid}/roles`, {
        method: 'PATCH',
        body: JSON.stringify({ roles }),
      }),
    onSuccess: () => {
      setNotice({ type: 'ok', text: 'Multi-role access list updated.' });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const appDecisionMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'approved' | 'rejected' }) =>
      apiRequest(`/admin/applications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      setNotice({ type: 'ok', text: 'Provider credential decision recorded and logged.' });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const userStatusMutation = useMutation({
    mutationFn: ({ uid, status }: { uid: string; status: 'active' | 'suspended' }) =>
      apiRequest(`/admin/users/${uid}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-overview'] }),
  });

  const toggleFlagMutation = useMutation({
    mutationFn: (key: string) => apiRequest(`/admin/feature-flags/${key}`, { method: 'PATCH' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-overview'] }),
  });

  const createAnnouncementMutation = useMutation({
    mutationFn: () =>
      apiRequest('/admin/announcements', {
        method: 'POST',
        body: JSON.stringify(annForm),
      }),
    onSuccess: () => {
      setAnnForm({ title: '', body: '' });
      setNotice({ type: 'ok', text: 'Platform announcement broadcast published.' });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  if (mode === 'analytics') {
    const forecastPoints = (analyticsData?.opdForecast.predictedValues || []).map((val, idx) => ({
      day: `Forecast +${idx + 1}`,
      opdVisits: val,
      bedOccupancyPct: analyticsData?.bedForecast.predictedValues[idx] ?? 0,
    }));
    const chartData = [
      ...(analyticsData?.historical || []),
      ...forecastPoints,
    ];

    return (
      <div className="space-y-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#2563EB]" />
              <span>Operational Analytics & Honest Demand Forecasting</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Moving-average statistical baseline computed strictly from historical series with explicit MAE error tracking and model limitations.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500">
            Last Computed: {analyticsData?.lastUpdatedAt ? new Date(analyticsData.lastUpdatedAt).toLocaleTimeString() : '—'}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">OPD Daily Volume + 3-Day Forecast</h3>
              <span className="text-xs font-mono text-[#2563EB] dark:text-[#22D3EE]">
                MAE: {analyticsData?.opdForecast.maeError ?? '—'} visits
              </span>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="opdVisits" stroke="#2563EB" fill="#2563EB" fillOpacity={0.18} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-slate-500">{analyticsData?.opdForecast.explanation}</p>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Ward Bed Occupancy % Trend + Forecast</h3>
              <span className="text-xs font-mono text-[#0D9488]">
                MAE: {analyticsData?.bedForecast.maeError ?? '—'}%
              </span>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} domain={[0, 100]} />
                  <Tooltip />
                  <Bar dataKey="bedOccupancyPct" fill="#0D9488" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-slate-500">{analyticsData?.bedForecast.explanation}</p>
          </div>
        </div>

        {/* Explicit Insufficient Data Guard Demo */}
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-semibold">Low-Sample Safeguard Check (2-day synthetic department series):</p>
          <p className="mt-0.5">{analyticsData?.insufficientDataSample.explanation}</p>
        </div>
      </div>
    );
  }

  // Super Admin Mode
  if (!canManageAdmin || adminError) {
    return (
      <div className="p-6 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
          <LockKeyhole className="w-4 h-4" />
          <span>Super Admin / Platform Admin Authorization Required</span>
        </div>
        <p className="text-xs text-amber-800 dark:text-amber-300">
          Current role ({demoRole}) is blocked by RBAC{adminError instanceof Error ? `: ${adminError.message}` : '.'} Switch to Super Administrator or Platform Administrator in the top Sandbox Role Switcher to manage approvals and audit logs.
        </p>
      </div>
    );
  }

  if (adminLoading || !adminData) {
    return <p className="text-sm text-slate-500">Loading Super Admin governance console...</p>;
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-sm font-medium text-emerald-800 dark:text-emerald-200">
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Provider Credential Approvals */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#2563EB]" />
            <span>Provider Verification Approvals ({adminData.providerApplications.length})</span>
          </h3>
          <div className="space-y-3">
            {adminData.providerApplications.map((app) => (
              <div key={app.id} className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <p className="text-sm font-semibold">{app.applicantName} · {app.requestedRole}</p>
                  <p className="text-slate-600 dark:text-slate-300">{app.organizationName} ({app.city})</p>
                  <p className="font-mono text-slate-500">Reg: {app.registrationNumber} · Status: {app.status}</p>
                </div>
                {app.status === 'pending' && (
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => appDecisionMutation.mutate({ id: app.id, status: 'approved' })}
                      className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#10B981] text-white hover:bg-emerald-700"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => appDecisionMutation.mutate({ id: app.id, status: 'rejected' })}
                      className="px-3 py-1.5 text-xs font-semibold rounded-md bg-red-600 text-white hover:bg-red-700"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Feature Flags & Announcements */}
        <div className="lg:col-span-5 space-y-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <ToggleRight className="w-4 h-4 text-[#0D9488]" />
              <span>Platform Feature Flags</span>
            </h3>
            <div className="space-y-2">
              {Object.entries(adminData.featureFlags).map(([key, enabled]) => (
                <div key={key} className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                  <span className="font-mono font-medium">{key}</span>
                  <button
                    type="button"
                    onClick={() => toggleFlagMutation.mutate(key)}
                    className={`px-3 py-1 font-semibold rounded-md ${
                      enabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#2563EB]" />
              <span>Broadcast Platform Announcement</span>
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createAnnouncementMutation.mutate();
              }}
              className="space-y-2.5"
            >
              <input
                type="text"
                required
                placeholder="Announcement headline"
                value={annForm.title}
                onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <textarea
                rows={2}
                required
                placeholder="Notice body..."
                value={annForm.body}
                onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
              >
                Publish Notice
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* User Directory, Multi-Role & Security Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-base font-semibold">User Directory & Multi-Role Assignment</h3>
          <div className="space-y-2">
            {adminData.users.map((u) => {
              const effectiveRoles = u.roles?.length ? u.roles : [u.role];
              return (
                <div key={u.uid} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold">{u.displayName}</p>
                    <p className="font-mono text-slate-500">{effectiveRoles.join(', ')} · {u.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Assign additional role to ${u.displayName}`}
                      defaultValue=""
                      onChange={(e) => {
                        const r = e.target.value as UserRole;
                        if (r) addRoleMutation.mutate({ uid: u.uid, roles: Array.from(new Set([...effectiveRoles, r])) });
                      }}
                      className="rounded-md border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">+ Add Role</option>
                      <option value="doctor">Doctor</option>
                      <option value="hospital_admin">Hospital Admin</option>
                      <option value="pharmacist">Pharmacist</option>
                      <option value="lab_tech">Lab Tech</option>
                      <option value="ambulance_operator">Ambulance Op</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        userStatusMutation.mutate({
                          uid: u.uid,
                          status: u.status === 'active' ? 'suspended' : 'active',
                        })
                      }
                      className={`px-2.5 py-1 font-semibold rounded-md ${
                        u.status === 'active'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                      }`}
                    >
                      {u.status}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <span>Security, Least-Privilege & Access Audit Log</span>
          </h3>
          <p className="text-xs text-slate-500">
            Central administrators cannot inspect private patient clinical records without patient consent; denied attempts appear below.
          </p>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {adminData.auditLogs.map((log) => (
              <div key={log.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs font-mono flex items-center justify-between gap-2">
                <div className="truncate">
                  <span className="font-bold">{log.action}</span> · {log.actorRole} · {log.resource}
                </div>
                <span className={log.outcome === 'allowed' ? 'text-emerald-600' : 'text-red-600'}>
                  {log.outcome}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Organization Management */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h3 className="text-base font-semibold">Organization & Network Tenant Management ({adminData.organizations?.length || 0})</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createOrgMutation.mutate();
          }}
          className="grid gap-3 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            placeholder="Facility / Organization name"
            value={orgForm.name}
            onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent sm:col-span-2"
          />
          <select
            value={orgForm.orgType}
            onChange={(e) => setOrgForm({ ...orgForm, orgType: e.target.value as Organization['orgType'] })}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            <option value="hospital">Hospital</option>
            <option value="pharmacy">Pharmacy</option>
            <option value="diagnostic_lab">Diagnostic Lab</option>
            <option value="blood_bank">Blood Bank</option>
            <option value="ambulance_provider">Ambulance Provider</option>
          </select>
          <input
            type="text"
            required
            placeholder="Reg. No."
            value={orgForm.registrationNumber}
            onChange={(e) => setOrgForm({ ...orgForm, registrationNumber: e.target.value })}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
          />
          <button type="submit" className="px-3 py-2 text-xs font-semibold rounded-lg bg-[#0B4D8C] text-white">
            Register Org
          </button>
        </form>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(adminData.organizations || []).map((org) => (
            <div key={org.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <p className="font-bold">{org.name}</p>
              <p className="text-slate-500">{org.orgType} · {org.city}, {org.state}</p>
              <p className="font-mono text-[11px] text-slate-400">{org.registrationNumber}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
