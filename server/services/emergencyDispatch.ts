import crypto from 'node:crypto';
import type { Response } from 'express';
import { serverEnv } from '../config/env';
import { appendAuditLog, store, withResourceLock } from '../data/seedStore';
import {
  canTransitionEmergencyStatus,
  haversineDistanceKm,
  isTerminalEmergencyStatus,
  matchEligibleAmbulances,
  parseRoutesDurationMinutes,
  selectSuitableHospitalUnit,
} from '../../src/utils/domainRules';
import type {
  AmbulanceAssignment,
  AmbulanceTrip,
  DispatchAttempt,
  EmergencyCategory,
  EmergencyNotification,
  EmergencyRequest,
  EmergencyWorkflowStatus,
  RouteEstimateResult,
  UserRole,
} from '../../src/types/healthcare';

const sseClients = new Set<Response>();
const failedRoutesApiKeys = new Map<string, string>();

export function registerEmergencySseClient(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: new Date().toISOString() })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(`event: ping\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 20_000);

  res.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
}

export function broadcastEmergencyUpdate(eventType: string, payload: Record<string, unknown>): void {
  const frame = `event: ${eventType}\ndata: ${JSON.stringify({ ...payload, timestamp: new Date().toISOString() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}

export function appendEmergencyAudit(
  requestId: string,
  actorUid: string,
  actorRole: string,
  eventType: string,
  detail: string
): void {
  store.emergencyAuditLogs.unshift({
    id: `eaud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    requestId,
    actorUid,
    actorRole,
    eventType,
    detail,
    timestamp: new Date().toISOString(),
  });
  if (store.emergencyAuditLogs.length > 300) {
    store.emergencyAuditLogs.length = 300;
  }
}

export async function computeRouteEstimate(params: {
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
}): Promise<RouteEstimateResult> {
  const straightKm = haversineDistanceKm(
    params.originLat,
    params.originLng,
    params.destinationLat,
    params.destinationLng
  );

  const apiKey = serverEnv.googleMapsApiKey.trim();
  if (!apiKey || apiKey === 'MY_GOOGLE_MAPS_API_KEY') {
    return {
      routesApiStatus: 'unconfigured',
      etaMinutes: null,
      distanceMeters: null,
      haversineDistanceKm: straightKm,
      quotaExceeded: false,
      message: 'Google Maps Routes API key is not configured on the server. Straight-line distance shown; ETA withheld.',
    };
  }

  const cachedFailure = failedRoutesApiKeys.get(apiKey);
  if (cachedFailure) {
    return {
      routesApiStatus: cachedFailure === 'quota_exceeded' ? 'quota_exceeded' : 'unavailable',
      etaMinutes: null,
      distanceMeters: null,
      haversineDistanceKm: straightKm,
      quotaExceeded: cachedFailure === 'quota_exceeded',
      message:
        cachedFailure === 'quota_exceeded'
          ? 'Google Maps Routes API quota exceeded for this key. Dispatch continues using straight-line GPS distance.'
          : 'Google Maps Routes API is unavailable for this key.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
      body: JSON.stringify({
        origin: {
          location: { latLng: { latitude: params.originLat, longitude: params.originLng } },
        },
        destination: {
          location: { latLng: { latitude: params.destinationLat, longitude: params.destinationLng } },
        },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
        computeAlternativeRoutes: false,
        languageCode: 'en-US',
        units: 'METRIC',
      }),
    });

    if (!resp.ok) {
      const errorText = await resp.text().catch(() => '');
      const isQuota =
        resp.status === 429 ||
        errorText.includes('RESOURCE_EXHAUSTED') ||
        errorText.includes('OVER_QUERY_LIMIT') ||
        errorText.includes('Quota');
      if (resp.status === 400 || resp.status === 403 || isQuota) {
        failedRoutesApiKeys.set(apiKey, isQuota ? 'quota_exceeded' : 'unavailable');
      }
      return {
        routesApiStatus: isQuota ? 'quota_exceeded' : 'unavailable',
        etaMinutes: null,
        distanceMeters: null,
        haversineDistanceKm: straightKm,
        quotaExceeded: isQuota,
        message: isQuota
          ? 'Google Maps Routes API rate limit or quota exceeded (HTTP 429).'
          : `Google Maps Routes API returned HTTP ${resp.status}; fallback straight-line distance active.`,
      };
    }

    const data = (await resp.json()) as {
      routes?: Array<{
        duration?: string;
        distanceMeters?: number;
        polyline?: { encodedPolyline?: string };
      }>;
    };
    const route = data.routes?.[0];
    if (!route) {
      return {
        routesApiStatus: 'unavailable',
        etaMinutes: null,
        distanceMeters: null,
        haversineDistanceKm: straightKm,
        quotaExceeded: false,
        message: 'No drivable route returned by Google Maps Routes API.',
      };
    }

    const etaMinutes = parseRoutesDurationMinutes(route.duration);
    return {
      routesApiStatus: 'ok',
      etaMinutes,
      distanceMeters: typeof route.distanceMeters === 'number' ? route.distanceMeters : null,
      encodedPolyline: route.polyline?.encodedPolyline,
      haversineDistanceKm: straightKm,
      quotaExceeded: false,
      message: etaMinutes ? `Routes API ETA: ~${etaMinutes} min` : 'Routes API distance calculated',
    };
  } catch (err) {
    return {
      routesApiStatus: 'unavailable',
      etaMinutes: null,
      distanceMeters: null,
      haversineDistanceKm: straightKm,
      quotaExceeded: false,
      message: err instanceof Error ? err.message : 'Google Maps Routes API request failed.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function sendEmergencyNotification(params: {
  requestId: string;
  recipientType: EmergencyNotification['recipientType'];
  recipientLabel: string;
  channel: EmergencyNotification['channel'];
  messageSummary: string;
  shareUrl?: string;
}): Promise<EmergencyNotification> {
  let deliveryStatus: EmergencyNotification['deliveryStatus'] = 'sent';
  if (params.channel === 'sms_webhook') {
    if (!serverEnv.smsWebhookUrl) {
      deliveryStatus = 'skipped_unconfigured';
    } else {
      try {
        const resp = await fetch(serverEnv.smsWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            recipient: params.recipientLabel,
            message: params.messageSummary,
            shareUrl: params.shareUrl,
            requestId: params.requestId,
          }),
        });
        deliveryStatus = resp.ok ? 'sent' : 'failed';
      } catch {
        deliveryStatus = 'failed';
      }
    }
  }

  const notif: EmergencyNotification = {
    id: `enotif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    requestId: params.requestId,
    recipientType: params.recipientType,
    recipientLabel: params.recipientLabel,
    channel: params.channel,
    deliveryStatus,
    messageSummary: params.messageSummary,
    shareUrl: params.shareUrl,
    createdAt: new Date().toISOString(),
  };
  store.emergencyNotifications.unshift(notif);
  if (store.emergencyNotifications.length > 200) {
    store.emergencyNotifications.length = 200;
  }
  return notif;
}

export async function dispatchContactAlerts(request: EmergencyRequest): Promise<EmergencyNotification[]> {
  if (!request.notifyContactsAuthorized) return [];
  const contacts = store.emergencyContacts.filter(
    (c) =>
      c.notifyOnSos &&
      c.authorizedForEmergencyShare &&
      (c.ownerUid === request.requesterUid || request.requesterUid.startsWith('guest-'))
  );
  if (contacts.length === 0) return [];

  const shareUrl = `/track/${request.shareToken}`;
  const created: EmergencyNotification[] = [];
  // Privacy rule: avoid exposing clinical diagnosis/medical details to emergency contacts
  const summary = `Emergency SOS (${request.status.replace(/_/g, ' ')}) for ${request.patientName} near ${request.locationNote}. Live time-limited tracking link active.`;

  for (const contact of contacts) {
    const channel: EmergencyNotification['channel'] =
      contact.preferredChannel === 'push' ? 'push' : 'sms_webhook';
    const notif = await sendEmergencyNotification({
      requestId: request.id,
      recipientType: 'emergency_contact',
      recipientLabel: `${contact.name} (${contact.relation})`,
      channel,
      messageSummary: summary,
      shareUrl,
    });
    created.push(notif);
  }
  appendEmergencyAudit(
    request.id,
    request.requesterUid,
    'system',
    'EMERGENCY_CONTACTS_NOTIFIED',
    `Notified ${created.length} authorized emergency contact(s) with time-limited tracking token.`
  );
  return created;
}

export async function createEmergencySosRequest(params: {
  idempotencyKey?: string;
  requesterUid: string;
  requesterRole: UserRole;
  isUnregisteredUser: boolean;
  requestedFor: 'self' | 'other';
  patientName: string;
  relationshipNote?: string;
  contactPhone?: string;
  emergencyCategory: EmergencyCategory;
  severity: 'critical' | 'urgent';
  city: string;
  locationNote: string;
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  locationSource: 'gps' | 'manual';
  notifyContactsAuthorized: boolean;
}): Promise<{
  emergencyRequest: EmergencyRequest;
  attempts: DispatchAttempt[];
  notifications: EmergencyNotification[];
  idempotentReplay: boolean;
}> {
  if (params.idempotencyKey) {
    const existing = store.emergencyRequests.find(
      (r) =>
        r.idempotencyKey === params.idempotencyKey &&
        !isTerminalEmergencyStatus(r.status)
    );
    if (existing) {
      return {
        emergencyRequest: existing,
        attempts: store.dispatchAttempts.filter((a) => a.requestId === existing.id),
        notifications: store.emergencyNotifications.filter((n) => n.requestId === existing.id),
        idempotentReplay: true,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const hasCoords =
    typeof params.lat === 'number' &&
    Number.isFinite(params.lat) &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lng);
  const locationAvailable = hasCoords || params.locationNote.trim().length >= 3;

  const hospitalMatch = selectSuitableHospitalUnit({
    emergencyLat: hasCoords ? params.lat : null,
    emergencyLng: hasCoords ? params.lng : null,
    emergencyCategory: params.emergencyCategory,
    severity: params.severity,
    city: params.city,
    units: store.hospitalEmergencyUnits,
  });

  const targetHospitalId = hospitalMatch.selectedUnit?.hospitalId || store.hospitals[0]?.id;
  const targetHospitalName =
    hospitalMatch.selectedUnit?.hospitalName || store.hospitals[0]?.name || 'Nearest Trauma ED';

  const reqId = `emg-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
  const shareToken = crypto.randomBytes(12).toString('hex');
  const trackingSecret = crypto.randomBytes(12).toString('hex');

  const initialStatus: EmergencyWorkflowStatus = !locationAvailable
    ? 'location_unavailable'
    : 'searching_ambulances';

  const emergencyRequest: EmergencyRequest = {
    id: reqId,
    idempotencyKey: params.idempotencyKey,
    requesterUid: params.requesterUid,
    isUnregisteredUser: params.isUnregisteredUser,
    requestedFor: params.requestedFor,
    patientName: params.patientName.trim(),
    relationshipNote: params.relationshipNote,
    contactPhone: params.contactPhone,
    emergencyCategory: params.emergencyCategory,
    severity: params.severity,
    city: params.city,
    locationNote: params.locationNote,
    lat: hasCoords ? params.lat : null,
    lng: hasCoords ? params.lng : null,
    accuracyMeters: params.accuracyMeters,
    locationSource: params.locationSource,
    locationAvailable,
    status: initialStatus,
    targetHospitalId,
    targetHospitalName,
    hospitalSelectionReason: hospitalMatch.reason,
    hospitalAcknowledged: false,
    etaMinutes: null,
    distanceMeters: null,
    routesApiStatus: 'pending',
    shareToken,
    trackingSecret,
    shareExpiresAt: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
    locationSharingActive: true,
    notifyContactsAuthorized: params.notifyContactsAuthorized,
    graceExpiresAt: new Date(Date.now() + 8000).toISOString(),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.emergencyRequests.unshift(emergencyRequest);
  appendEmergencyAudit(
    reqId,
    params.requesterUid,
    params.requesterRole,
    'SOS_ACTIVATED',
    `SOS activated (${params.requestedFor}) · category=${params.emergencyCategory} · locationSource=${params.locationSource}`
  );
  appendAuditLog(params.requesterUid, params.requesterRole, 'EMERGENCY_SOS_ACTIVATED', reqId, 'allowed');

  const attempts: DispatchAttempt[] = [];
  const notifications: EmergencyNotification[] = [];

  if (locationAvailable) {
    appendEmergencyAudit(
      reqId,
      params.requesterUid,
      params.requesterRole,
      'LOCATION_CAPTURED',
      hasCoords
        ? `Lat ${params.lat}, Lng ${params.lng} (±${params.accuracyMeters ?? 'n/a'}m)`
        : `Manual location: ${params.locationNote}`
    );

    const ranked = matchEligibleAmbulances({
      emergencyLat: emergencyRequest.lat,
      emergencyLng: emergencyRequest.lng,
      emergencyCategory: emergencyRequest.emergencyCategory,
      severity: emergencyRequest.severity,
      city: emergencyRequest.city,
      providers: store.ambulanceProviders,
      ambulances: store.ambulances,
      locations: store.ambulanceLocations,
    });

    if (ranked.length === 0) {
      emergencyRequest.status = 'no_ambulance_available';
      emergencyRequest.routesApiStatus = 'unavailable';
      const ctrlNotif = await sendEmergencyNotification({
        requestId: reqId,
        recipientType: 'control_room',
        recipientLabel: 'Emergency Control Room',
        channel: 'in_app_audio',
        messageSummary: `UNANSWERED SOS (${emergencyRequest.city}): No verified online ambulance available for ${reqId}. Manual dispatch required.`,
      });
      notifications.push(ctrlNotif);
      appendEmergencyAudit(
        reqId,
        'dispatch-engine',
        'system',
        'NO_AMBULANCE_AVAILABLE',
        'Zero verified online available ambulances matched criteria.'
      );
    } else {
      // Alert top 2 eligible ambulances so an operator can confirm atomically
      const topCandidates = ranked.slice(0, 2);
      for (let i = 0; i < topCandidates.length; i++) {
        const cand = topCandidates[i];
        const ambLoc = store.ambulanceLocations.find((l) => l.ambulanceId === cand.ambulance.id);
        let routeEst: RouteEstimateResult | null = null;
        if (i === 0 && hasCoords && params.lat !== null && params.lng !== null) {
          routeEst = await computeRouteEstimate({
            originLat: ambLoc?.lat ?? cand.ambulance.baseLat,
            originLng: ambLoc?.lng ?? cand.ambulance.baseLng,
            destinationLat: params.lat,
            destinationLng: params.lng,
          });
          emergencyRequest.etaMinutes = routeEst.etaMinutes;
          emergencyRequest.distanceMeters = routeEst.distanceMeters;
          emergencyRequest.routesApiStatus = routeEst.routesApiStatus;
          emergencyRequest.routeEncodedPolyline = routeEst.encodedPolyline;
        }

        const attempt: DispatchAttempt = {
          id: `att-${Date.now()}-${i + 1}`,
          requestId: reqId,
          ambulanceId: cand.ambulance.id,
          providerId: cand.ambulance.providerId,
          callSign: cand.ambulance.callSign,
          vehicleType: cand.ambulance.vehicleType,
          driverName: cand.ambulance.driverName,
          priorityRank: i + 1,
          distanceKm: cand.distanceKm,
          estimatedMinutes: routeEst?.etaMinutes ?? null,
          routesApiStatus: routeEst?.routesApiStatus ?? 'pending',
          status: 'alerted',
          alertedAt: new Date().toISOString(),
        };
        store.dispatchAttempts.unshift(attempt);
        attempts.push(attempt);

        const opNotif = await sendEmergencyNotification({
          requestId: reqId,
          recipientType: 'ambulance_operator',
          recipientLabel: `${cand.ambulance.callSign} (${cand.ambulance.driverName})`,
          channel: 'in_app_audio',
          messageSummary: `EMERGENCY ALERT [${emergencyRequest.severity.toUpperCase()}]: ${emergencyRequest.emergencyCategory} at ${emergencyRequest.locationNote}. Accept or decline immediately.`,
        });
        notifications.push(opNotif);
      }

      emergencyRequest.status = 'providers_alerted';
      emergencyRequest.updatedAt = new Date().toISOString();

      if (hospitalMatch.selectedUnit) {
        const hospNotif = await sendEmergencyNotification({
          requestId: reqId,
          recipientType: 'hospital_ed',
          recipientLabel: `${hospitalMatch.selectedUnit.hospitalName} Emergency Dept`,
          channel: 'push',
          messageSummary: `Pre-alert: ${emergencyRequest.severity} ${emergencyRequest.emergencyCategory} case staged. Pending ambulance acceptance.`,
        });
        notifications.push(hospNotif);
      }

      appendEmergencyAudit(
        reqId,
        'dispatch-engine',
        'system',
        'PROVIDERS_ALERTED',
        `Alerted ${attempts.length} eligible ambulance unit(s): ${attempts.map((a) => a.callSign).join(', ')}. Dispatch NOT yet confirmed.`
      );
    }
  }

  if (params.notifyContactsAuthorized) {
    const contactNotifs = await dispatchContactAlerts(emergencyRequest);
    notifications.push(...contactNotifs);
  }

  broadcastEmergencyUpdate('sos_created', { requestId: reqId, status: emergencyRequest.status });
  return { emergencyRequest, attempts, notifications, idempotentReplay: false };
}

export async function acceptDispatchAttempt(params: {
  requestId: string;
  attemptId?: string;
  ambulanceId?: string;
  actorUid: string;
  actorRole: UserRole;
  assignedBy?: AmbulanceAssignment['assignedBy'];
}): Promise<{
  emergencyRequest: EmergencyRequest;
  assignment: AmbulanceAssignment;
  trip: AmbulanceTrip;
}> {
  return withResourceLock(`emergency-assign:${params.requestId}`, async () => {
    const request = store.emergencyRequests.find((r) => r.id === params.requestId);
    if (!request) throw new Error('Emergency request not found.');
    if (isTerminalEmergencyStatus(request.status)) {
      throw new Error(`Emergency request ${request.id} is already "${request.status}".`);
    }

    // Atomic duplicate-assignment guard
    const existingAssignment = store.ambulanceAssignments.find((a) => a.requestId === request.id);
    if (existingAssignment) {
      throw new Error(
        `Duplicate assignment prevented: ambulance ${existingAssignment.callSign} is already assigned to ${request.id}.`
      );
    }

    let attempt: DispatchAttempt | undefined;
    if (params.attemptId) {
      attempt = store.dispatchAttempts.find(
        (a) => a.id === params.attemptId && a.requestId === request.id
      );
    }
    const targetAmbulanceId = params.ambulanceId || attempt?.ambulanceId;
    const ambulance = store.ambulances.find((a) => a.id === targetAmbulanceId);
    if (!ambulance) throw new Error('Ambulance unit not found.');
    if (!ambulance.online || (ambulance.status !== 'available' && ambulance.status !== 'alerted')) {
      throw new Error(`Ambulance ${ambulance.callSign} is not available for assignment (status: ${ambulance.status}).`);
    }

    const nowIso = new Date().toISOString();
    if (attempt) {
      attempt.status = 'accepted';
      attempt.respondedAt = nowIso;
    } else {
      const manualAttempt: DispatchAttempt = {
        id: `att-${Date.now()}`,
        requestId: request.id,
        ambulanceId: ambulance.id,
        providerId: ambulance.providerId,
        callSign: ambulance.callSign,
        vehicleType: ambulance.vehicleType,
        driverName: ambulance.driverName,
        priorityRank: 1,
        distanceKm: null,
        estimatedMinutes: request.etaMinutes ?? null,
        routesApiStatus: request.routesApiStatus ?? 'pending',
        status: 'accepted',
        alertedAt: nowIso,
        respondedAt: nowIso,
      };
      store.dispatchAttempts.unshift(manualAttempt);
    }

    // Supersede competing alerted attempts on this request
    for (const other of store.dispatchAttempts) {
      if (other.requestId === request.id && other.ambulanceId !== ambulance.id && other.status === 'alerted') {
        other.status = 'superseded';
        other.respondedAt = nowIso;
      }
    }

    const assignment: AmbulanceAssignment = {
      id: request.id,
      requestId: request.id,
      ambulanceId: ambulance.id,
      providerId: ambulance.providerId,
      driverId: ambulance.driverId,
      driverName: ambulance.driverName,
      callSign: ambulance.callSign,
      assignedBy: params.assignedBy || 'auto_operator_accept',
      assignedAt: nowIso,
      lockToken: `lock-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    };
    store.ambulanceAssignments.unshift(assignment);

    ambulance.status = 'assigned';
    request.status = 'ambulance_assigned';
    request.ambulanceId = ambulance.id;
    request.providerId = ambulance.providerId;
    request.driverId = ambulance.driverId;
    request.driverName = ambulance.driverName;
    request.assignedCallSign = ambulance.callSign;
    request.updatedAt = nowIso;

    // Recompute route estimate from assigned ambulance to pickup
    const ambLoc = store.ambulanceLocations.find((l) => l.ambulanceId === ambulance.id);
    if (request.lat !== null && request.lng !== null) {
      const routeEst = await computeRouteEstimate({
        originLat: ambLoc?.lat ?? ambulance.baseLat,
        originLng: ambLoc?.lng ?? ambulance.baseLng,
        destinationLat: request.lat,
        destinationLng: request.lng,
      });
      request.etaMinutes = routeEst.etaMinutes;
      request.distanceMeters = routeEst.distanceMeters;
      request.routesApiStatus = routeEst.routesApiStatus;
      request.routeEncodedPolyline = routeEst.encodedPolyline;
    }

    if (ambLoc) {
      ambLoc.requestId = request.id;
      ambLoc.sharingActive = true;
      ambLoc.updatedAt = nowIso;
    }

    const hospUnit =
      store.hospitalEmergencyUnits.find((h) => h.hospitalId === request.targetHospitalId) ||
      store.hospitalEmergencyUnits[0];

    const trip: AmbulanceTrip = {
      id: `trip-${request.id}`,
      requestId: request.id,
      ambulanceId: ambulance.id,
      driverId: ambulance.driverId,
      pickupLocationNote: request.locationNote,
      pickupLat: request.lat,
      pickupLng: request.lng,
      hospitalId: hospUnit.hospitalId,
      hospitalName: hospUnit.hospitalName,
      hospitalLat: hospUnit.lat,
      hospitalLng: hospUnit.lng,
      stage: 'assigned',
      startedAt: nowIso,
    };
    store.ambulanceTrips.unshift(trip);

    await sendEmergencyNotification({
      requestId: request.id,
      recipientType: 'hospital_ed',
      recipientLabel: `${hospUnit.hospitalName} Emergency Dept`,
      channel: 'push',
      messageSummary: `CONFIRMED DISPATCH (${ambulance.callSign}): ${request.emergencyCategory} incoming${request.etaMinutes ? ` · ETA ~${request.etaMinutes} min` : ''}. Please acknowledge bed readiness.`,
    });

    appendEmergencyAudit(
      request.id,
      params.actorUid,
      params.actorRole,
      'AMBULANCE_ASSIGNED',
      `Confirmed assignment ${ambulance.callSign} (${ambulance.driverName}) by ${assignment.assignedBy}.`
    );
    broadcastEmergencyUpdate('ambulance_assigned', { requestId: request.id, ambulanceId: ambulance.id });
    return { emergencyRequest: request, assignment, trip };
  });
}

export async function declineAndEscalateAttempt(params: {
  requestId: string;
  attemptId: string;
  reason?: string;
  actorUid: string;
  actorRole: UserRole;
}): Promise<{
  declinedAttempt: DispatchAttempt;
  escalatedAttempt: DispatchAttempt | null;
  emergencyRequest: EmergencyRequest;
}> {
  const request = store.emergencyRequests.find((r) => r.id === params.requestId);
  if (!request) throw new Error('Emergency request not found.');

  const attempt = store.dispatchAttempts.find(
    (a) => a.id === params.attemptId && a.requestId === request.id
  );
  if (!attempt) throw new Error('Dispatch attempt not found.');
  if (attempt.status !== 'alerted') {
    throw new Error(`Dispatch attempt is already "${attempt.status}".`);
  }

  const nowIso = new Date().toISOString();
  attempt.status = 'declined';
  attempt.declineReason = params.reason || 'Operator unavailable';
  attempt.respondedAt = nowIso;

  appendEmergencyAudit(
    request.id,
    params.actorUid,
    params.actorRole,
    'DISPATCH_DECLINED',
    `${attempt.callSign} declined: ${attempt.declineReason}`
  );

  // If another attempt on this request is still alerted, return it; otherwise escalate to next eligible ambulance
  const declinedIds = store.dispatchAttempts
    .filter((a) => a.requestId === request.id && (a.status === 'declined' || a.status === 'timed_out' || a.status === 'alerted'))
    .map((a) => a.ambulanceId);

  const candidates = matchEligibleAmbulances({
    emergencyLat: request.lat,
    emergencyLng: request.lng,
    emergencyCategory: request.emergencyCategory,
    severity: request.severity,
    city: request.city,
    providers: store.ambulanceProviders,
    ambulances: store.ambulances,
    locations: store.ambulanceLocations,
    excludedAmbulanceIds: declinedIds,
  });

  let escalatedAttempt: DispatchAttempt | null = null;
  if (candidates.length > 0) {
    const nextAmb = candidates[0];
    const ambLoc = store.ambulanceLocations.find((l) => l.ambulanceId === nextAmb.ambulance.id);
    let etaMinutes: number | null = null;
    let routesApiStatus: EmergencyRequest['routesApiStatus'] = 'pending';
    if (request.lat !== null && request.lng !== null) {
      const est = await computeRouteEstimate({
        originLat: ambLoc?.lat ?? nextAmb.ambulance.baseLat,
        originLng: ambLoc?.lng ?? nextAmb.ambulance.baseLng,
        destinationLat: request.lat,
        destinationLng: request.lng,
      });
      etaMinutes = est.etaMinutes;
      routesApiStatus = est.routesApiStatus;
    }

    const maxRank = store.dispatchAttempts
      .filter((a) => a.requestId === request.id)
      .reduce((max, a) => Math.max(max, a.priorityRank), 0);

    escalatedAttempt = {
      id: `att-${Date.now()}-esc`,
      requestId: request.id,
      ambulanceId: nextAmb.ambulance.id,
      providerId: nextAmb.ambulance.providerId,
      callSign: nextAmb.ambulance.callSign,
      vehicleType: nextAmb.ambulance.vehicleType,
      driverName: nextAmb.ambulance.driverName,
      priorityRank: maxRank + 1,
      distanceKm: nextAmb.distanceKm,
      estimatedMinutes: etaMinutes,
      routesApiStatus,
      status: 'alerted',
      alertedAt: new Date().toISOString(),
    };
    store.dispatchAttempts.unshift(escalatedAttempt);
    request.status = 'providers_alerted';
    request.updatedAt = new Date().toISOString();

    await sendEmergencyNotification({
      requestId: request.id,
      recipientType: 'ambulance_operator',
      recipientLabel: `${nextAmb.ambulance.callSign} (${nextAmb.ambulance.driverName})`,
      channel: 'in_app_audio',
      messageSummary: `ESCALATED EMERGENCY ALERT: ${request.emergencyCategory} at ${request.locationNote}. Previous unit declined.`,
    });

    appendEmergencyAudit(
      request.id,
      'dispatch-engine',
      'system',
      'DISPATCH_ESCALATED',
      `Auto-escalated to ${nextAmb.ambulance.callSign} (${nextAmb.ambulance.vehicleType}).`
    );
  } else {
    const remainingAlerted = store.dispatchAttempts.some(
      (a) => a.requestId === request.id && a.status === 'alerted'
    );
    if (!remainingAlerted && !request.ambulanceId) {
      request.status = 'no_ambulance_available';
      request.updatedAt = new Date().toISOString();
      await sendEmergencyNotification({
        requestId: request.id,
        recipientType: 'control_room',
        recipientLabel: 'Emergency Control Room',
        channel: 'in_app_audio',
        messageSummary: `ESCALATION EXHAUSTED (${request.id}): All alerted units declined. Immediate Control Room manual intervention required.`,
      });
      appendEmergencyAudit(
        request.id,
        'dispatch-engine',
        'system',
        'DISPATCH_EXHAUSTED',
        'All eligible units declined; moved to no_ambulance_available for manual control room dispatch.'
      );
    }
  }

  broadcastEmergencyUpdate('dispatch_escalated', { requestId: request.id, status: request.status });
  return { declinedAttempt: attempt, escalatedAttempt, emergencyRequest: request };
}

export async function advanceEmergencyTripStage(params: {
  requestId: string;
  nextStatus: 'en_route' | 'arrived_at_pickup' | 'patient_transport' | 'hospital_arrival' | 'completed';
  actorUid: string;
  actorRole: UserRole;
}): Promise<{ emergencyRequest: EmergencyRequest; trip?: AmbulanceTrip }> {
  const request = store.emergencyRequests.find((r) => r.id === params.requestId);
  if (!request) throw new Error('Emergency request not found.');

  if (!canTransitionEmergencyStatus(request.status, params.nextStatus)) {
    throw new Error(
      `Invalid emergency workflow transition from "${request.status}" to "${params.nextStatus}".`
    );
  }

  const nowIso = new Date().toISOString();
  request.status = params.nextStatus;
  request.updatedAt = nowIso;

  const trip = store.ambulanceTrips.find((t) => t.requestId === request.id);
  if (trip) {
    trip.stage = params.nextStatus;
    if (params.nextStatus === 'arrived_at_pickup') trip.arrivedPickupAt = nowIso;
    if (params.nextStatus === 'patient_transport') trip.transportStartedAt = nowIso;
    if (params.nextStatus === 'hospital_arrival') trip.hospitalArrivedAt = nowIso;
    if (params.nextStatus === 'completed') trip.completedAt = nowIso;
  }

  const ambulance = store.ambulances.find((a) => a.id === request.ambulanceId);
  if (ambulance) {
    if (params.nextStatus === 'completed') {
      ambulance.status = 'available';
    } else {
      ambulance.status = 'en_route';
    }
  }

  // Recompute ETA to hospital during patient_transport
  if (params.nextStatus === 'patient_transport' && trip && request.ambulanceId) {
    const ambLoc = store.ambulanceLocations.find((l) => l.ambulanceId === request.ambulanceId);
    if (ambLoc) {
      const est = await computeRouteEstimate({
        originLat: ambLoc.lat,
        originLng: ambLoc.lng,
        destinationLat: trip.hospitalLat,
        destinationLng: trip.hospitalLng,
      });
      request.etaMinutes = est.etaMinutes;
      request.distanceMeters = est.distanceMeters;
      request.routesApiStatus = est.routesApiStatus;
      request.routeEncodedPolyline = est.encodedPolyline;
    }
  }

  // Safety & Privacy requirement: stop live location sharing when workflow completes
  if (params.nextStatus === 'completed') {
    request.completedAt = nowIso;
    request.locationSharingActive = false;
    const ambLoc = store.ambulanceLocations.find((l) => l.ambulanceId === request.ambulanceId);
    if (ambLoc) {
      ambLoc.sharingActive = false;
      ambLoc.requestId = null;
      ambLoc.speedKmh = 0;
      ambLoc.updatedAt = nowIso;
    }
  }

  appendEmergencyAudit(
    request.id,
    params.actorUid,
    params.actorRole,
    `TRIP_${params.nextStatus.toUpperCase()}`,
    `Emergency request transitioned to ${params.nextStatus}${params.nextStatus === 'completed' ? ' (live location sharing stopped)' : ''}.`
  );
  broadcastEmergencyUpdate('trip_stage_updated', {
    requestId: request.id,
    status: request.status,
    locationSharingActive: request.locationSharingActive,
  });
  return { emergencyRequest: request, trip };
}

export function cancelEmergencyRequest(params: {
  requestId: string;
  reason?: string;
  actorUid: string;
  actorRole: UserRole;
  trackingSecret?: string;
}): EmergencyRequest {
  const request = store.emergencyRequests.find((r) => r.id === params.requestId);
  if (!request) throw new Error('Emergency request not found.');
  if (isTerminalEmergencyStatus(request.status)) {
    throw new Error(`Request ${request.id} is already "${request.status}".`);
  }

  const isPrivileged = ['super_admin', 'platform_admin', 'ambulance_operator', 'hospital_admin'].includes(
    params.actorRole
  );
  const isOwner =
    request.requesterUid === params.actorUid ||
    (Boolean(params.trackingSecret) && request.trackingSecret === params.trackingSecret);
  if (!isOwner && !isPrivileged) {
    throw new Error('Only the emergency requester or authorized dispatch staff may cancel this request.');
  }

  const nowIso = new Date().toISOString();
  request.status = 'cancelled';
  request.cancelReason = params.reason || 'Cancelled by requester';
  request.locationSharingActive = false;
  request.updatedAt = nowIso;

  for (const att of store.dispatchAttempts) {
    if (att.requestId === request.id && att.status === 'alerted') {
      att.status = 'superseded';
      att.respondedAt = nowIso;
    }
  }
  if (request.ambulanceId) {
    const amb = store.ambulances.find((a) => a.id === request.ambulanceId);
    if (amb) amb.status = 'available';
    const loc = store.ambulanceLocations.find((l) => l.ambulanceId === request.ambulanceId);
    if (loc) {
      loc.sharingActive = false;
      loc.requestId = null;
      loc.speedKmh = 0;
      loc.updatedAt = nowIso;
    }
  }
  const trip = store.ambulanceTrips.find((t) => t.requestId === request.id);
  if (trip && trip.stage !== 'completed') {
    trip.stage = 'cancelled';
  }

  appendEmergencyAudit(
    request.id,
    params.actorUid,
    params.actorRole,
    'SOS_CANCELLED',
    `Emergency request cancelled (${request.cancelReason}); live location sharing stopped.`
  );
  broadcastEmergencyUpdate('sos_cancelled', { requestId: request.id });
  return request;
}
