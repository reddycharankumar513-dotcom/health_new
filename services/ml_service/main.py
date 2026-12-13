from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel, Field
from typing import List, Optional
import base64
import io
import math
import os
from PIL import Image, ImageStat

app = FastAPI(
    title="Bharat HealthConnect ML & Medical Vision Service",
    version="1.0.0",
    description="Statistical demand forecasting and medical image preprocessing/inference bridge requiring clinical sign-off.",
)

EXPECTED_API_KEY = os.getenv("MEDICAL_VISION_API_KEY", "")


def verify_key(x_api_key: Optional[str]):
    if EXPECTED_API_KEY and x_api_key != EXPECTED_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid ML service API key")


class VisionAnalyzeRequest(BaseModel):
    modality: str
    file_name: str
    image_base64: Optional[str] = None
    clinical_context: Optional[str] = None


class ForecastSeriesInput(BaseModel):
    metric_key: str
    label: str
    unit: str
    values: List[float]
    horizon_periods: int = Field(default=5, ge=1, le=14)


class ForecastRequest(BaseModel):
    series: List[ForecastSeriesInput]


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "bharat-healthconnect-ml-fastapi",
        "validation_status": "unvalidated_research_demo",
    }


@app.post("/vision/analyze")
def analyze_image(payload: VisionAnalyzeRequest, x_api_key: Optional[str] = Header(default=None)):
    verify_key(x_api_key)
    width_px = 0
    height_px = 0
    mean_luminance = None
    contrast_std = None
    quality = "low_resolution_warning"

    if payload.image_base64:
        try:
            raw_b64 = payload.image_base64.split(",")[-1]
            img_bytes = base64.b64decode(raw_b64)
            with Image.open(io.BytesIO(img_bytes)) as img:
                width_px, height_px = img.size
                gray = img.convert("L")
                stat = ImageStat.Stat(gray)
                mean_luminance = round(stat.mean[0], 2)
                contrast_std = round(stat.stddev[0], 2)
                if width_px >= 256 and height_px >= 256:
                    quality = "passed_resolution_check"
        except Exception:
            quality = "low_resolution_warning"

    return {
        "modality": payload.modality,
        "file_name": payload.file_name,
        "width_px": width_px,
        "height_px": height_px,
        "quality_check_status": quality,
        "mean_luminance": mean_luminance,
        "contrast_stddev": contrast_std,
        "validation_status": "unvalidated_research_demo",
        "clinician_review_required": True,
        "model_summary": (
            f"Image inspected ({width_px}x{height_px} px, quality={quality}). "
            "No calibrated diagnostic pathology weights are certified for autonomous diagnosis; "
            "awaiting radiologist/pathologist review."
        ),
    }


@app.post("/analytics/forecast")
def forecast(payload: ForecastRequest, x_api_key: Optional[str] = Header(default=None)):
    verify_key(x_api_key)
    results = []
    for item in payload.series:
        vals = item.values
        if len(vals) < 4:
            results.append(
                {
                    "metric_key": item.metric_key,
                    "sufficient_data": False,
                    "mae": None,
                    "rmse": None,
                    "predictions": [],
                    "note": "Insufficient historical data (minimum 4 observations required).",
                }
            )
            continue

        window = vals[-3:]
        mean = sum(window) / len(window)
        slope = (vals[-1] - vals[0]) / max(1, len(vals) - 1)
        abs_errors = []
        sq_errors = []
        for i in range(3, len(vals)):
            pred = (vals[i - 1] + vals[i - 2] + vals[i - 3]) / 3.0
            err = vals[i] - pred
            abs_errors.append(abs(err))
            sq_errors.append(err * err)
        mae = round(sum(abs_errors) / len(abs_errors), 2) if abs_errors else None
        rmse = round(math.sqrt(sum(sq_errors) / len(sq_errors)), 2) if sq_errors else None
        band = max(1.0, (rmse or mae or 2.0) * 1.28)
        preds = []
        for idx in range(1, item.horizon_periods + 1):
            val = max(0, round(mean + slope * idx * 0.45))
            preds.append(
                {
                    "value": val,
                    "lower": max(0, round(val - band * (1 + (idx - 1) * 0.12))),
                    "upper": round(val + band * (1 + (idx - 1) * 0.12)),
                }
            )
        results.append(
            {
                "metric_key": item.metric_key,
                "sufficient_data": True,
                "mae": mae,
                "rmse": rmse,
                "predictions": preds,
                "note": "FastAPI statistical moving-average + damped linear trend forecast.",
            }
        )
    return {"results": results}
