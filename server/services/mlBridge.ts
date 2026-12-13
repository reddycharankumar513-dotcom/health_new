import { serverEnv } from '../config/env';

export interface VisionBridgeResult {
  visionServiceStatus: 'ml_service_result' | 'awaiting_clinical_validation_and_external_endpoint';
  validationStatus: 'unvalidated_research_demo' | 'awaiting_clinical_validation';
  qualityCheckStatus: 'passed_resolution_check' | 'low_resolution_warning';
  widthPx?: number;
  heightPx?: number;
  modelSummary: string;
}

export async function analyzeMedicalImageWithBridge(params: {
  modality: string;
  fileName: string;
  fileSizeKb: number;
  widthPx?: number;
  heightPx?: number;
  imageBase64?: string;
  clinicalContext?: string;
}): Promise<VisionBridgeResult> {
  const localQuality: 'passed_resolution_check' | 'low_resolution_warning' =
    (params.widthPx && params.heightPx && params.widthPx >= 256 && params.heightPx >= 256) ||
    params.fileSizeKb >= 24
      ? 'passed_resolution_check'
      : 'low_resolution_warning';

  if (!serverEnv.medicalVisionApiUrl) {
    return {
      visionServiceStatus: 'awaiting_clinical_validation_and_external_endpoint',
      validationStatus: 'awaiting_clinical_validation',
      qualityCheckStatus: localQuality,
      widthPx: params.widthPx,
      heightPx: params.heightPx,
      modelSummary:
        'Submission recorded with metadata quality check. Automated CV inference awaits MEDICAL_VISION_API_URL (FastAPI ML microservice) and qualified clinician sign-off. General-purpose LLM vision is intentionally disabled for diagnostic claims.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(`${serverEnv.medicalVisionApiUrl.replace(/\/$/, '')}/vision/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(serverEnv.medicalVisionApiKey ? { 'X-API-Key': serverEnv.medicalVisionApiKey } : {}),
      },
      body: JSON.stringify({
        modality: params.modality,
        file_name: params.fileName,
        image_base64: params.imageBase64,
        clinical_context: params.clinicalContext,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      throw new Error(`FastAPI ML endpoint responded ${resp.status}`);
    }
    const data = (await resp.json()) as {
      quality_check_status?: 'passed_resolution_check' | 'low_resolution_warning';
      width_px?: number;
      height_px?: number;
      validation_status?: 'unvalidated_research_demo' | 'awaiting_clinical_validation';
      model_summary?: string;
    };

    return {
      visionServiceStatus: 'ml_service_result',
      validationStatus: data.validation_status || 'unvalidated_research_demo',
      qualityCheckStatus: data.quality_check_status || localQuality,
      widthPx: data.width_px ?? params.widthPx,
      heightPx: data.height_px ?? params.heightPx,
      modelSummary:
        data.model_summary ||
        'Analyzed by FastAPI ML microservice. Unvalidated research preview — clinician review required.',
    };
  } catch {
    return {
      visionServiceStatus: 'awaiting_clinical_validation_and_external_endpoint',
      validationStatus: 'awaiting_clinical_validation',
      qualityCheckStatus: localQuality,
      widthPx: params.widthPx,
      heightPx: params.heightPx,
      modelSummary:
        'External FastAPI ML endpoint was unreachable; image queued safely with awaiting_clinical_validation status for manual specialist inspection.',
    };
  }
}
