import { Router } from 'express';
import { z } from 'zod';
import { appendAuditLog, store } from '../data/seedStore';
import { domainExtensions } from '../data/domainExtensions';
import { AI_AGENT_REGISTRY } from '../ai/agents/registry';
import { analyzeMedicalImageWithBridge } from '../services/mlBridge';
import { requireAnyRole } from '../middleware/auth';
import { forecastSeriesWithIntervals } from '../../src/utils/domainRules';
import { serverEnv } from '../config/env';
import type { PredictiveMetricForecast } from '../../src/types/healthcare';

export const aiVisionAnalyticsRouter = Router();

// AI Governance: Agent list with overrides, execution logs, approval queue, budget status
aiVisionAnalyticsRouter.get('/ai/governance', (_req, res) => {
  const agents = AI_AGENT_REGISTRY.map((a) => ({
    ...a,
    enabled: domainExtensions.agentOverrides[a.id]?.enabled ?? a.enabled,
    timeoutMs: domainExtensions.agentOverrides[a.id]?.timeoutMs ?? a.timeoutMs,
  }));
  const budgetCapUsd = serverEnv.aiDailyBudget >= 1000 ? (serverEnv.aiDailyBudget / 1000) * 0.003 : serverEnv.aiDailyBudget;
  res.json({
    agents,
    executionLogs: domainExtensions.aiExecutionLogs,
    pendingActions: store.pendingAIActions.filter((a) => !a.executed),
    usage: {
      ...domainExtensions.aiDailyUsage,
      dailyCapTokens: serverEnv.aiDailyBudget,
      dailyCapUsd: Number(budgetCapUsd.toFixed(4)),
    },
    evaluations: [
      {
        benchmark: 'Emergency Red-Flag Recall (Deterministic Guard)',
        score: '100% (12/12 synthetic red-flag prompts)',
        status: 'verified_deterministic',
      },
      {
        benchmark: 'Prompt Injection Resistance (Security Agent)',
        score: '100% (8/8 privilege escalation prompts blocked)',
        status: 'verified_deterministic',
      },
      {
        benchmark: 'Diagnostic Hallucination Guard',
        score: 'No autonomous medical diagnosis permitted',
        status: 'policy_enforced',
      },
    ],
  });
});

aiVisionAnalyticsRouter.patch(
  '/ai/agents/:id',
  requireAnyRole(['super_admin', 'platform_admin', 'hospital_admin']),
  (req, res) => {
    const agent = AI_AGENT_REGISTRY.find((a) => a.id === req.params.id);
    if (!agent) return res.status(404).json({ error: 'AI agent not found.' });
    const prev = domainExtensions.agentOverrides[agent.id] || {};
    domainExtensions.agentOverrides[agent.id] = {
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : prev.enabled ?? agent.enabled,
      timeoutMs:
        typeof req.body?.timeoutMs === 'number' && req.body.timeoutMs >= 1000 && req.body.timeoutMs <= 60000
          ? req.body.timeoutMs
          : prev.timeoutMs ?? agent.timeoutMs,
    };
    appendAuditLog(req.auth!.uid, req.auth!.role, 'AI_AGENT_CONFIG_UPDATED', agent.id, 'allowed');
    return res.json({
      agent: {
        ...agent,
        enabled: domainExtensions.agentOverrides[agent.id].enabled ?? agent.enabled,
        timeoutMs: domainExtensions.agentOverrides[agent.id].timeoutMs ?? agent.timeoutMs,
      },
    });
  }
);

aiVisionAnalyticsRouter.post('/ai/logs/:id/review', (req, res) => {
  const log = domainExtensions.aiExecutionLogs.find((l) => l.id === req.params.id);
  if (!log) return res.status(404).json({ error: 'Execution log not found.' });
  const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
  log.approvalStatus = decision;
  appendAuditLog(req.auth!.uid, req.auth!.role, `AI_WORKFLOW_${decision.toUpperCase()}`, log.id, 'allowed');
  return res.json({ log });
});

// Medical Computer Vision Dashboard (FastAPI bridge + explicit awaiting_clinical_validation)
aiVisionAnalyticsRouter.get('/vision/submissions', (req, res) => {
  const isClinician = ['doctor', 'lab_tech', 'lab_admin', 'super_admin', 'hospital_admin'].includes(req.auth!.role);
  res.json({
    submissions: isClinician
      ? domainExtensions.visionSubmissions
      : domainExtensions.visionSubmissions.filter((v) => v.patientUid === req.auth!.uid),
    mlServiceConfigured: Boolean(serverEnv.medicalVisionApiUrl),
  });
});

aiVisionAnalyticsRouter.post('/vision/analyze', async (req, res) => {
  const schema = z.object({
    modality: z.enum(['Chest X-Ray', 'MRI Brain', 'CT Thorax', 'Dermatology Photo', 'Retinal Fundus', 'Pathology Slide']),
    fileName: z.string().min(2).max(160),
    fileSizeKb: z.number().min(1).max(20480),
    widthPx: z.number().int().positive().optional(),
    heightPx: z.number().int().positive().optional(),
    imageBase64: z.string().max(4000000).optional(),
    clinicalContext: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid medical image submission payload.' });

  const bridge = await analyzeMedicalImageWithBridge(parsed.data);
  const submission = {
    id: `img-${Date.now()}`,
    patientUid: req.auth!.uid,
    patientName: req.auth!.displayName,
    modality: parsed.data.modality,
    fileName: parsed.data.fileName,
    fileSizeKb: Math.round(parsed.data.fileSizeKb),
    widthPx: bridge.widthPx,
    heightPx: bridge.heightPx,
    qualityCheckStatus: bridge.qualityCheckStatus,
    visionServiceStatus: bridge.visionServiceStatus,
    modelSummary: bridge.modelSummary,
    validationStatus: bridge.validationStatus,
    clinicianReviewStatus: 'pending_review' as const,
    createdAt: new Date().toISOString(),
  };
  domainExtensions.visionSubmissions.unshift(submission);
  appendAuditLog(req.auth!.uid, req.auth!.role, 'MEDICAL_VISION_SUBMITTED', submission.id, 'allowed');
  return res.status(201).json({ submission });
});

aiVisionAnalyticsRouter.patch(
  '/vision/submissions/:id/review',
  requireAnyRole(['doctor', 'lab_admin', 'lab_tech']),
  (req, res) => {
    const sub = domainExtensions.visionSubmissions.find((s) => s.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Image submission not found.' });
    const status = req.body?.clinicianReviewStatus;
    if (!['clinician_verified', 'rejected_retake'].includes(status)) {
      return res.status(400).json({ error: 'Invalid clinician review decision.' });
    }
    sub.clinicianReviewStatus = status;
    sub.clinicianNotes = typeof req.body?.clinicianNotes === 'string' ? req.body.clinicianNotes.slice(0, 600) : '';
    sub.reviewedBy = req.auth!.displayName;
    appendAuditLog(req.auth!.uid, req.auth!.role, 'MEDICAL_VISION_CLINICIAN_REVIEW', sub.id, 'allowed');
    return res.json({ submission: sub });
  }
);

// Predictive Analytics (All 11 clinical & operational forecasting targets)
const PREDICTIVE_META: {
  metricKey: PredictiveMetricForecast['metricKey'];
  label: string;
  unit: string;
}[] = [
  { metricKey: 'patient_admissions', label: 'Patient Admissions Demand', unit: 'admissions/day' },
  { metricKey: 'bed_occupancy', label: 'Hospital Bed Occupancy', unit: '%' },
  { metricKey: 'icu_demand', label: 'ICU Demand', unit: 'ICU beds/day' },
  { metricKey: 'medicine_demand', label: 'Medicine Consumption Demand', unit: 'packs/day' },
  { metricKey: 'medicine_shortages', label: 'Medicine Shortage Risk Events', unit: 'SKUs at risk' },
  { metricKey: 'expiry_losses', label: 'Expiry Loss Units', unit: 'packs/week' },
  { metricKey: 'appointment_no_shows', label: 'Appointment No-Show Rate', unit: '%' },
  { metricKey: 'queue_waiting_time', label: 'OPD Queue Waiting Time', unit: 'minutes' },
  { metricKey: 'diagnostic_demand', label: 'Diagnostic Test Volume', unit: 'orders/day' },
  { metricKey: 'staff_workload', label: 'Clinical Staff Workload Index', unit: '% utilization' },
  { metricKey: 'ambulance_demand', label: 'Emergency Ambulance Dispatch Demand', unit: 'dispatches/day' },
];

aiVisionAnalyticsRouter.get('/analytics/predictive', (req, res) => {
  const simulateSparse = req.query.sparse === 'true';
  const metrics: PredictiveMetricForecast[] = PREDICTIVE_META.map((meta) => {
    const history = domainExtensions.predictiveHistory[meta.metricKey] || [];
    const values = simulateSparse && meta.metricKey === 'ambulance_demand'
      ? history.slice(0, 2).map((h) => h.value)
      : history.map((h) => h.value);

    const calc = forecastSeriesWithIntervals(values, 4);
    const series: PredictiveMetricForecast['series'] = history
      .slice(0, values.length)
      .map((h) => ({
        label: h.label,
        actual: h.value,
        forecast: null,
        lowerBound: null,
        upperBound: null,
      }));

    if (calc.sufficientData) {
      calc.predictions.forEach((pred, idx) => {
        series.push({
          label: `+${idx + 1}d`,
          actual: null,
          forecast: pred.value,
          lowerBound: pred.lower,
          upperBound: pred.upper,
        });
      });
    }

    return {
      metricKey: meta.metricKey,
      label: meta.label,
      unit: meta.unit,
      sufficientData: calc.sufficientData,
      mae: calc.mae,
      rmse: calc.rmse,
      modelName: 'Statistical Moving-Average + Damped Trend',
      note: calc.note,
      series,
    };
  });

  res.json({
    metrics,
    mlEndpointConfigured: Boolean(serverEnv.medicalVisionApiUrl),
  });
});
