# Bharat HealthConnect FastAPI ML & Medical Vision Microservice

Standalone Python service providing image preprocessing/quality checks (`/vision/analyze`) and statistical demand forecasting (`/analytics/forecast`).

## Run Locally
```bash
cd services/ml_service
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001
```

Configure the Express backend with:
```bash
MEDICAL_VISION_API_URL=http://localhost:8001
MEDICAL_VISION_API_KEY=your-shared-secret
```

All outputs from `/vision/analyze` are tagged `validation_status: "unvalidated_research_demo"` and require qualified clinician sign-off before clinical use.
