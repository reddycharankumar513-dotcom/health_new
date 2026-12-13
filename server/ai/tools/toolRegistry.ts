import { z } from 'zod';
import type { AuthContext } from '../../middleware/auth';
import { appendAuditLog, store, type PendingAIAction } from '../../data/seedStore';
import { computeWaitTimeEstimate, isRoleAllowed } from '../../../src/utils/domainRules';

export interface ToolResult {
  toolName: string;
  ok: boolean;
  data: unknown;
  requiresConfirmation?: boolean;
  confirmationActionId?: string;
}

export async function executeAuthorizedTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  auth: AuthContext
): Promise<ToolResult> {
  appendAuditLog(auth.uid, auth.role, `AI_TOOL_${toolName}`, 'ai_orchestrator', 'allowed');

  switch (toolName) {
    case 'getPatientProfile': {
      const user = store.users.find((u) => u.uid === auth.uid) || store.users[0];
      return {
        toolName,
        ok: true,
        data: {
          uid: user.uid,
          displayName: user.displayName,
          city: user.city,
          role: auth.role,
          familyCount: store.familyMembers.filter((f) => f.ownerUid === auth.uid).length,
        },
      };
    }

    case 'getAuthorizedMedicalRecords': {
      const records = store.medicalRecords.filter((r) => r.patientUid === auth.uid);
      return { toolName, ok: true, data: records };
    }

    case 'searchHospitals': {
      const city = String(rawArgs.city || '').toLowerCase();
      const results = store.hospitals.filter(
        (h) => !city || h.city.toLowerCase().includes(city) || h.name.toLowerCase().includes(city)
      );
      return { toolName, ok: true, data: results };
    }

    case 'searchDoctors': {
      const specialty = String(rawArgs.specialty || '').toLowerCase();
      const city = String(rawArgs.city || '').toLowerCase();
      const results = store.doctors.filter(
        (d) =>
          (!specialty || d.specialty.toLowerCase().includes(specialty)) &&
          (!city || d.city.toLowerCase().includes(city))
      );
      return { toolName, ok: true, data: results };
    }

    case 'getDoctorAvailability': {
      const doctorId = String(rawArgs.doctorId || '');
      const doc = store.doctors.find((d) => d.id === doctorId);
      return {
        toolName,
        ok: Boolean(doc),
        data: doc ? { doctorId: doc.id, name: doc.name, availableSlots: doc.availableSlots } : { error: 'Doctor not found' },
      };
    }

    case 'prepareAppointment': {
      const schema = z.object({
        doctorId: z.string().min(1),
        slot: z.string().min(2),
        reason: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(rawArgs);
      if (!parsed.success) return { toolName, ok: false, data: { error: 'Invalid appointment arguments' } };
      const doc = store.doctors.find((d) => d.id === parsed.data.doctorId);
      if (!doc) return { toolName, ok: false, data: { error: 'Doctor not found' } };

      const action: PendingAIAction = {
        id: `ai-act-${Date.now()}`,
        ownerUid: auth.uid,
        actionType: 'book_appointment',
        summary: `Book OPD appointment with ${doc.name} (${doc.specialty}) at ${parsed.data.slot} · Fee ₹${doc.consultationFeeInr} (Pay at facility)`,
        payload: {
          doctorId: doc.id,
          slot: parsed.data.slot,
          reason: parsed.data.reason || 'Consultation requested via Bharat HealthConnect Assistant',
        },
        executed: false,
        createdAt: new Date().toISOString(),
      };
      store.pendingAIActions.push(action);
      return {
        toolName,
        ok: true,
        requiresConfirmation: true,
        confirmationActionId: action.id,
        data: action,
      };
    }

    case 'getQueueStatus': {
      const tokens = store.queueTokens.filter(
        (t) => t.ownerUid === auth.uid || isRoleAllowed(auth.role, 'manage_queues')
      );
      const waitingCount = store.queueTokens.filter((t) => t.status === 'waiting').length;
      const est = computeWaitTimeEstimate(waitingCount, 2, 10);
      return { toolName, ok: true, data: { tokens, estimate: est } };
    }

    case 'getAvailableBeds': {
      if (!isRoleAllowed(auth.role, 'manage_hospital_beds')) {
        return { toolName, ok: false, data: { error: 'Not authorized for hospital bed operations' } };
      }
      const summary = {
        total: store.beds.length,
        available: store.beds.filter((b) => b.status === 'available').length,
        occupied: store.beds.filter((b) => b.status === 'occupied').length,
        icuAvailable: store.beds.filter((b) => b.wardType === 'icu' && b.status === 'available').length,
      };
      return { toolName, ok: true, data: summary };
    }

    case 'searchMedicines':
    case 'getPharmacyStock': {
      const query = String(rawArgs.query || '').toLowerCase();
      const batches = store.medicineBatches.filter(
        (b) =>
          !b.recalled &&
          new Date(b.expiryDate) > new Date() &&
          (!query || b.medicineName.toLowerCase().includes(query))
      );
      return { toolName, ok: true, data: batches };
    }

    case 'prepareMedicineOrder': {
      const schema = z.object({
        batchId: z.string().min(1),
        quantity: z.number().int().min(1).max(20),
      });
      const parsed = schema.safeParse(rawArgs);
      if (!parsed.success) return { toolName, ok: false, data: { error: 'Invalid order details' } };
      const batch = store.medicineBatches.find((b) => b.id === parsed.data.batchId);
      if (!batch) return { toolName, ok: false, data: { error: 'Medicine batch not found' } };

      const action: PendingAIAction = {
        id: `ai-act-${Date.now()}`,
        ownerUid: auth.uid,
        actionType: 'order_medicine',
        summary: `Stage pharmacy order: ${parsed.data.quantity}x ${batch.medicineName} from ${batch.pharmacyName} (₹${batch.sellingPriceInr * parsed.data.quantity} · Pay at pharmacy)`,
        payload: { batchId: batch.id, quantity: parsed.data.quantity },
        executed: false,
        createdAt: new Date().toISOString(),
      };
      store.pendingAIActions.push(action);
      return {
        toolName,
        ok: true,
        requiresConfirmation: true,
        confirmationActionId: action.id,
        data: action,
      };
    }

    case 'searchDiagnosticTests': {
      const query = String(rawArgs.query || '').toLowerCase();
      const tests = store.diagnosticTests.filter(
        (t) => !query || t.name.toLowerCase().includes(query) || t.category.toLowerCase().includes(query)
      );
      return { toolName, ok: true, data: tests };
    }

    case 'prepareLabBooking': {
      const schema = z.object({
        testId: z.string().min(1),
        homeCollection: z.boolean().optional(),
      });
      const parsed = schema.safeParse(rawArgs);
      if (!parsed.success) return { toolName, ok: false, data: { error: 'Invalid lab booking arguments' } };
      const test = store.diagnosticTests.find((t) => t.id === parsed.data.testId);
      if (!test) return { toolName, ok: false, data: { error: 'Diagnostic test not found' } };

      const action: PendingAIAction = {
        id: `ai-act-${Date.now()}`,
        ownerUid: auth.uid,
        actionType: 'book_lab_test',
        summary: `Book ${test.name} at ${test.labName} (₹${test.priceInr} · Pay at lab)`,
        payload: { testId: test.id, homeCollection: Boolean(parsed.data.homeCollection) },
        executed: false,
        createdAt: new Date().toISOString(),
      };
      store.pendingAIActions.push(action);
      return {
        toolName,
        ok: true,
        requiresConfirmation: true,
        confirmationActionId: action.id,
        data: action,
      };
    }

    case 'getLabReportStatus':
    case 'getAuthorizedLabReport': {
      const bookings = store.labBookings.filter((b) => b.patientUid === auth.uid);
      return { toolName, ok: true, data: bookings };
    }

    case 'searchBloodBanks': {
      const city = String(rawArgs.city || '').toLowerCase();
      const banks = store.bloodBanks.filter((b) => !city || b.city.toLowerCase().includes(city));
      return { toolName, ok: true, data: banks };
    }

    case 'searchEmergencyHospitals': {
      const city = String(rawArgs.city || '').toLowerCase();
      const hospitals = store.hospitals.filter(
        (h) => h.emergencyAvailable && (!city || h.city.toLowerCase().includes(city))
      );
      const units = store.hospitalEmergencyUnits.filter(
        (u) => u.acceptingIncoming && (!city || u.city.toLowerCase().includes(city))
      );
      return { toolName, ok: true, data: { hospitals, units } };
    }

    case 'getEmergencyDispatchSnapshot': {
      return {
        toolName,
        ok: true,
        data: {
          availableAmbulances: store.ambulances.filter((a) => a.online && a.status === 'available').length,
          activeRequests: store.emergencyRequests.filter((r) => r.status !== 'completed' && r.status !== 'cancelled').length,
          hospitalUnits: store.hospitalEmergencyUnits.map((u) => ({
            hospitalName: u.hospitalName,
            traumaLevel: u.traumaLevel,
            availableEmergencyBeds: u.availableEmergencyBeds,
            availableIcuBeds: u.availableIcuBeds,
          })),
        },
      };
    }

    case 'prepareAmbulanceRequest': {
      const locationNote = String(rawArgs.locationNote || 'Current locality');
      const action: PendingAIAction = {
        id: `ai-act-${Date.now()}`,
        ownerUid: auth.uid,
        actionType: 'request_ambulance',
        summary: `Prepare emergency ambulance request at "${locationNote}". Dispatch alerts operators immediately; confirmed assignment occurs only upon operator acceptance.`,
        payload: { locationNote, city: String(rawArgs.city || 'Bengaluru') },
        executed: false,
        createdAt: new Date().toISOString(),
      };
      store.pendingAIActions.push(action);
      return {
        toolName,
        ok: true,
        requiresConfirmation: true,
        confirmationActionId: action.id,
        data: action,
      };
    }

    case 'getInsuranceClaimStatus': {
      const policies = store.insurancePolicies.filter((p) => p.patientUid === auth.uid);
      return { toolName, ok: true, data: policies };
    }

    case 'getHospitalAnalytics': {
      if (!isRoleAllowed(auth.role, 'manage_hospital_beds') && !isRoleAllowed(auth.role, 'manage_super_admin')) {
        return { toolName, ok: false, data: { error: 'Not authorized for hospital analytics' } };
      }
      return { toolName, ok: true, data: store.historicalDailyOpd };
    }

    case 'getInventorySummary': {
      if (!isRoleAllowed(auth.role, 'manage_pharmacy_inventory')) {
        return { toolName, ok: false, data: { error: 'Not authorized for pharmacy inventory' } };
      }
      const lowStock = store.medicineBatches.filter((b) => b.availableQuantity <= b.lowStockThreshold);
      return { toolName, ok: true, data: { totalBatches: store.medicineBatches.length, lowStock } };
    }

    default:
      return { toolName, ok: false, data: { error: `Unknown tool: ${toolName}` } };
  }
}
