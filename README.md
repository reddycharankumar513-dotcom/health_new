# Bharat HealthConnect

**One Nation. One Connected Healthcare Ecosystem.**

Bharat HealthConnect is an integrated healthcare platform connecting patients, caregivers, doctors, nurses, hospitals, pharmacies, diagnostic laboratories, blood banks, ambulance fleets, home healthcare teams, insurance desks, and platform administrators across **28 independent role-based dashboards**, a **public real-time Emergency SOS & Ambulance Dispatch system**, a **26-agent Gemini Multi-Agent Assistant**, an **11-model Predictive Analytics engine**, and a companion **Python FastAPI ML & Medical Computer Vision microservice**.

---

## Architecture Overview

- **Frontend (`/src`)**: React 19 + TypeScript + Vite + Tailwind CSS v4 + Radix UI (`src/components/ui`) + Zustand + React Router + Three.js / React Three Fiber (`HealthcareHeroScene`, `WardBed3DScene`, `AiOrbCanvas`) + GSAP + Motion + Recharts + `@vis.gl/react-google-maps`.
- **Backend (`/server`)**: Express + TypeScript modular routers (`api.ts`, `clinicalOpsRoutes.ts`, `supplyDiagnosticsRoutes.ts`, `servicesDomainRoutes.ts`, `aiVisionAnalyticsRoutes.ts`), Firebase ID token verification, origin-allowlisted CORS, PII-redacted logging, transactional in-memory resource locks (`withResourceLock`), and real-time Server-Sent Events (`/api/v1/emergency/stream`).
- **Python FastAPI ML Service (`/services/ml_service`)**: Optional standalone FastAPI service (`main.py`) exposing `/health`, `/vision/analyze` (image resolution & metadata gate without fabricated pathology diagnoses), and `/analytics/forecast` (ARIMA/moving-average forecasting with MAE/RMSE & 80% uncertainty bands). Express bridges to it via `MEDICAL_VISION_API_URL` and degrades honestly to `awaiting_clinical_validation_and_external_endpoint` when unconfigured.
- **Firebase (`/firestore.rules`, `/storage.rules`, `/firebase-blueprint.json`, `/firestore.indexes.json`)**: Strict owner-isolated and role-verified Firestore rules, atomic `ambulanceAssignments` lock preventing duplicate dispatch, private Firebase Storage (`storage.rules`) for imaging/reports, and verified Super Admin bootstrap (`charankumarreddy149@gmail.com`).

---

## All 28 Role-Based Dashboards

| # | Dashboard | Primary Audience | Workspace Route |
|---|---|---|---|
| 1 | Super Admin | Platform Governance & Multi-Tenant Orgs | `/app` (`super_admin`) |
| 2 | Platform Admin | Onboarding Approvals, Flags, Security | `/app` (`platform_admin`) |
| 3 | Patient Portal | Profile, Booking, EHR, Family Consent, SOS | `/app` (`patient`) |
| 4 | Caregiver & Family | Authorized Dependent Tracking & Reminders | `/app` (`caregiver`) |
| 5 | Doctor Workspace | Consultations, Clinical Notes, Rx, Rounds | `/app` (`doctor`) |
| 6 | Hospital Administration | Network KPIs, Org Staff, Offline Revenue | `/app` (`hospital_admin`) |
| 7 | Reception & OPD | Walk-in Check-in, Tokens, Queue Transfers | `/app` (`reception_opd`) |
| 8 | Nursing Station | Vitals Escalation, MAR, Shift Handover | `/app` (`nursing`) |
| 9 | IPD, Bed & ICU | 3D Ward Map, Atomic Allocation & Transfers | `/app` (`ipd_bed_icu`) |
| 10 | Operation Theatre | OT Schedule & CSSD Sterilization Logs | `/app` (`operation_theatre`) |
| 11 | Pharmacy Admin | Batch Expiry/Recalls, GRNs, Supplier Orders | `/app` (`pharmacy_admin`) |
| 12 | Pharmacist & POS | Rx Verification, QR Scan, Atomic Cart POS | `/app` (`pharmacist_pos`) |
| 13 | Diagnostic Lab Admin | QC Analyzers, Barcoded LIMS, Versioned Reports | `/app` (`diagnostic_lab_admin`) |
| 14 | Laboratory Technician | Sample Collection -> Processing -> Entry | `/app` (`lab_technician`) |
| 15 | Medical Supplier & Distributors | Wholesale Catalogue & Receipt Confirmation | `/app` (`medical_supplier`) |
| 16 | Emergency Control Room | Live Dispatch Coordination & ED Coordination | `/app` (`emergency_control_room`) |
| 17 | Ambulance Operator | Online Toggle, Audible Alerts, Trip Lifecycle | `/app` (`ambulance_operator`) |
| 18 | Blood Bank | Screened Stock, Cold Chain, Cross-Match Alloc | `/app` (`blood_bank`) |
| 19 | Insurance & TPA | Policies, Cashless Pre-Auth & Offline Settlement | `/app` (`insurance`) |
| 20 | Telemedicine | Consult Sessions, Clinical Chat, Honest WebRTC State | `/app` (`telemedicine`) |
| 21 | Home Healthcare | Home Nurse / Physio Visits & Care Logs | `/app` (`home_healthcare`) |
| 22 | Medical Equipment Rental | Oxygen/Monitor Inventory & Return Inspection | `/app` (`equipment_rental`) |
| 23 | Vaccination & Immunization | Vaccine Lots, Cold Chain & Schedule Booking | `/app` (`vaccination`) |
| 24 | Offline Billing & Finance | Pay-at-Facility Receipts, Counter Refunds, Print | `/app` (`offline_billing`) |
| 25 | HR & Staff Management | Roster, Credentials, Attendance & Leave Queue | `/app` (`hr_staff`) |
| 26 | Maintenance & Housekeeping | Bed Turnaround & Biomedical Work Orders | `/app` (`maintenance_housekeeping`) |
| 27 | Support & Grievance | SLA Tickets, Escalations & Announcements | `/app` (`support_grievance`) |
| 28 | Multi-Agent AI / CV / Predictive | 26-Agent Orchestrator, Vision Queue, 11 Forecasts | `/app` (`ai_assistant`, `medical_vision`, `predictive_analytics`) |

Public unauthenticated SOS dispatch is available at `/emergency` and live family tracking at `/emergency/track/:token`.

---

## Clinical Safety & Payments Policy

- **Offline Billing Only**: Razorpay and all online payment gateways are strictly excluded (`pay_at_hospital`, `pay_at_pharmacy`, `pay_at_laboratory`, `cash_on_delivery`, `cash_counter`).
- **No Fabricated Medical Vision**: Imaging uploads pass validation and await qualified clinician sign-off (`awaiting_clinical_validation`) unless a clinically validated external endpoint is configured.
- **Confirmed Dispatch Integrity**: Ambulance operator acceptance uses transactional locking and clearly separates *alert sent* from *confirmed ambulance assignment*.

---

## Local Verification & Commands

```bash
# Install Node dependencies
npm install

# Run unit rules, Firestore security assertions, and API integration tests
npx tsx --test src/utils/domainRules.test.ts firestore.rules.test.ts server/api.test.ts

# TypeScript & Vite production build
npm run lint
npm run build

# Start development server (port 3000)
npm run dev

# Optional Python FastAPI ML & Medical Vision microservice
cd services/ml_service && pip install -r requirements.txt && uvicorn main:app --host 0.0.0.0 --port 8000
```
