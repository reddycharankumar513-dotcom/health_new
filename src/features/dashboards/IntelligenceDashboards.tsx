import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Eye, LineChart as LineChartIcon, Scan, ShieldAlert, UploadCloud } from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input, SelectInput } from '../../components/ui/input';
import { KpiCard } from '../../components/shared/KpiCard';
import type { MedicalImageSubmission, PredictiveMetricForecast } from '../../types/healthcare';

export function MedicalVisionDashboard() {
  const qc = useQueryClient();
  const [modality, setModality] = useState<MedicalImageSubmission['modality']>('Chest X-Ray');
  const [fileName, setFileName] = useState('chest_study_01.png');
  const [fileSizeKb, setFileSizeKb] = useState(480);
  const [widthPx, setWidthPx] = useState(1024);
  const [heightPx, setHeightPx] = useState(1024);
  const [clinicalContext, setClinicalContext] = useState('Routine outpatient respiratory check');
  const [imageBase64, setImageBase64] = useState<string | undefined>(undefined);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  const { data } = useQuery<{
    submissions: MedicalImageSubmission[];
    mlServiceConfigured: boolean;
  }>({
    queryKey: ['vision-submissions'],
    queryFn: () => apiRequest('/vision/submissions'),
  });

  const submitVision = useMutation({
    mutationFn: () =>
      apiRequest('/vision/analyze', {
        method: 'POST',
        body: JSON.stringify({
          modality,
          fileName,
          fileSizeKb: Number(fileSizeKb),
          widthPx: Number(widthPx),
          heightPx: Number(heightPx),
          imageBase64,
          clinicalContext,
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['vision-submissions'] }),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'clinician_verified' | 'rejected_retake' }) =>
      apiRequest(`/vision/submissions/${id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          clinicianReviewStatus: status,
          clinicianNotes: reviewNotes[id] || 'Reviewed by specialist clinician.',
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['vision-submissions'] }),
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setFileSizeKb(Math.max(1, Math.round(file.size / 1024)));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageBase64(reader.result);
        const img = new Image();
        img.onload = () => {
          setWidthPx(img.naturalWidth || 512);
          setHeightPx(img.naturalHeight || 512);
        };
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex items-center gap-2">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        <span>
          <strong>Clinical Imaging Safety Guard:</strong> Automated computer vision outputs are tagged <code className="font-mono">awaiting_clinical_validation</code> / <code className="font-mono">unvalidated_research_demo</code>. General LLM vision is never used for autonomous diagnosis; qualified clinician sign-off is required.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="FastAPI ML Bridge" value={data?.mlServiceConfigured ? 'Connected' : 'Fallback Mode'} tone={data?.mlServiceConfigured ? 'teal' : 'warning'} icon={<Scan className="h-4 w-4" />} />
        <KpiCard label="Total Image Submissions" value={data?.submissions.length || 0} tone="info" />
        <KpiCard label="Pending Clinician Review" value={(data?.submissions || []).filter((s) => s.clinicianReviewStatus === 'pending_review').length} tone="warning" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UploadCloud className="h-5 w-5 text-[#0B4D8C]" />
            <span>Submit Medical Study for Quality Check & FastAPI Vision Pipeline</span>
          </CardTitle>
          <CardDescription>Select modality, attach a study image (or inspect metadata), and queue for radiologist/pathologist sign-off.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitVision.mutate();
            }}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <SelectInput value={modality} onChange={(e) => setModality(e.target.value as MedicalImageSubmission['modality'])}>
              <option value="Chest X-Ray">Chest X-Ray</option>
              <option value="MRI Brain">MRI Brain</option>
              <option value="CT Thorax">CT Thorax</option>
              <option value="Dermatology Photo">Dermatology Photo</option>
              <option value="Retinal Fundus">Retinal Fundus</option>
              <option value="Pathology Slide">Pathology Slide</option>
            </SelectInput>
            <Input type="file" accept="image/*" onChange={handleFileChange} />
            <Input value={clinicalContext} onChange={(e) => setClinicalContext(e.target.value)} placeholder="Clinical context" />
            <Button type="submit" disabled={submitVision.isPending}>Run Quality & Vision Check</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Imaging Queue & Clinician Verification</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(data?.submissions || []).map((s) => (
            <div key={s.id} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-sm">{s.modality}</span>
                  <span className="ml-2 font-mono text-slate-500">{s.fileName} ({s.widthPx || '?'}×{s.heightPx || '?'} px)</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant={s.qualityCheckStatus === 'passed_resolution_check' ? 'success' : 'warning'}>
                    {s.qualityCheckStatus.replace(/_/g, ' ')}
                  </Badge>
                  <Badge variant="warning">{s.validationStatus}</Badge>
                  <Badge variant={s.clinicianReviewStatus === 'clinician_verified' ? 'success' : s.clinicianReviewStatus === 'rejected_retake' ? 'danger' : 'info'}>
                    {s.clinicianReviewStatus.replace(/_/g, ' ')}
                  </Badge>
                </div>
              </div>
              <p className="text-slate-600 dark:text-slate-300">{s.modelSummary}</p>
              {s.clinicianReviewStatus === 'pending_review' ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Input
                    placeholder="Radiologist / Specialist findings note..."
                    value={reviewNotes[s.id] || ''}
                    onChange={(e) => setReviewNotes((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    className="max-w-md"
                  />
                  <Button size="sm" onClick={() => reviewMutation.mutate({ id: s.id, status: 'clinician_verified' })}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Sign Off Clinically
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => reviewMutation.mutate({ id: s.id, status: 'rejected_retake' })}>
                    Request Retake
                  </Button>
                </div>
              ) : (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5" />
                  Signed by {s.reviewedBy}: {s.clinicianNotes}
                </p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

export function PredictiveAnalyticsDashboard() {
  const [simulateSparse, setSimulateSparse] = useState(false);

  const { data } = useQuery<{
    metrics: PredictiveMetricForecast[];
    mlEndpointConfigured: boolean;
  }>({
    queryKey: ['analytics-predictive-11', simulateSparse],
    queryFn: () => apiRequest(`/analytics/predictive?sparse=${simulateSparse}`),
  });

  const metrics = data?.metrics || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F2337]">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <LineChartIcon className="h-5 w-5 text-[#0B4D8C]" />
            <span>11-Model Clinical & Operational Forecasting Suite</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Statistical moving-average + damped linear trend with 80% uncertainty bands, MAE/RMSE metrics, and honest insufficient-data guard (&lt; 4 observations).
          </p>
        </div>
        <Button size="sm" variant={simulateSparse ? 'default' : 'outline'} onClick={() => setSimulateSparse((p) => !p)}>
          {simulateSparse ? 'Restore Ambulance Series' : 'Test Insufficient-Data State'}
        </Button>
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {metrics.map((m) => (
          <Card key={m.metricKey}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-sm">{m.label}</CardTitle>
                  <CardDescription className="font-mono text-[11px]">{m.unit}</CardDescription>
                </div>
                {m.sufficientData ? (
                  <Badge variant="info" className="font-mono shrink-0 whitespace-nowrap text-[10px]">
                    MAE {m.mae ?? '—'} · RMSE {m.rmse ?? '—'}
                  </Badge>
                ) : (
                  <Badge variant="warning" className="shrink-0 whitespace-nowrap text-[10px]">Insufficient Data</Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {!m.sufficientData ? (
                <div className="flex h-44 flex-col items-center justify-center rounded-lg border border-dashed border-amber-300 bg-amber-50/40 p-4 text-center text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-200">
                  <p className="font-bold">Forecast Refused Honestly</p>
                  <p className="mt-1">{m.note}</p>
                </div>
              ) : (
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={m.series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} width={34} />
                      <Tooltip />
                      <Area type="monotone" dataKey="upperBound" stroke="none" fill="#BAE6FD" fillOpacity={0.35} name="Upper Band" />
                      <Line type="monotone" dataKey="actual" stroke="#0B4D8C" strokeWidth={2} dot={{ r: 2.5 }} name="Observed" />
                      <Line type="monotone" dataKey="forecast" stroke="#0F766E" strokeWidth={2} strokeDasharray="4 4" dot={{ r: 2.5 }} name="Forecast" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
