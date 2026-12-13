import { useEffect, useMemo, useRef } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import { MapPin, Navigation, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AmbulanceLocation, AmbulanceUnit, HospitalEmergencyUnit } from '../../types/healthcare';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

function decodeGooglePolyline(encoded: string): Array<{ lat: number; lng: number }> {
  const points: Array<{ lat: number; lng: number }> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    const dLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

interface GooglePolylineInstance {
  setMap: (map: unknown | null) => void;
}

interface GoogleMapsRuntime {
  maps?: {
    Polyline?: new (options: {
      path: Array<{ lat: number; lng: number }>;
      geodesic?: boolean;
      strokeColor?: string;
      strokeOpacity?: number;
      strokeWeight?: number;
    }) => GooglePolylineInstance;
  };
}

function RoutePolylineOverlay({ encodedPolyline }: { encodedPolyline?: string }) {
  const map = useMap();
  const polylineRef = useRef<GooglePolylineInstance | null>(null);

  useEffect(() => {
    const googleMaps = (window as unknown as { google?: GoogleMapsRuntime }).google?.maps;
    if (!map || !googleMaps?.Polyline) return;
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (!encodedPolyline) return;

    const path = decodeGooglePolyline(encodedPolyline);
    if (path.length === 0) return;

    const line = new googleMaps.Polyline({
      path,
      geodesic: true,
      strokeColor: '#2563EB',
      strokeOpacity: 0.9,
      strokeWeight: 5,
    });
    line.setMap(map);
    polylineRef.current = line;

    return () => {
      line.setMap(null);
      polylineRef.current = null;
    };
  }, [map, encodedPolyline]);

  return null;
}

function MapAutoPanner({ center }: { center: { lat: number; lng: number } }) {
  const map = useMap();
  const prevRef = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!map) return;
    if (
      prevRef.current &&
      Math.abs(prevRef.current.lat - center.lat) < 0.0001 &&
      Math.abs(prevRef.current.lng - center.lng) < 0.0001
    ) {
      return;
    }
    prevRef.current = center;
    map.panTo(center);
  }, [map, center]);

  return null;
}

export interface EmergencyTrackingMapProps {
  pickupLat: number | null;
  pickupLng: number | null;
  pickupLabel?: string;
  ambulanceLocation?: {
    lat: number;
    lng: number;
    accuracyMeters?: number;
    updatedAt?: string;
  } | null;
  ambulanceCallSign?: string | null;
  hospitalLat?: number | null;
  hospitalLng?: number | null;
  hospitalName?: string | null;
  encodedPolyline?: string;
  etaMinutes?: number | null;
  locationSharingActive: boolean;
  fleetMarkers?: Array<{
    ambulance: AmbulanceUnit;
    location?: AmbulanceLocation;
  }>;
  hospitalUnits?: HospitalEmergencyUnit[];
  heightClassName?: string;
}

export function EmergencyTrackingMap({
  pickupLat,
  pickupLng,
  pickupLabel = 'SOS Pickup Location',
  ambulanceLocation,
  ambulanceCallSign,
  hospitalLat,
  hospitalLng,
  hospitalName,
  encodedPolyline,
  etaMinutes,
  locationSharingActive,
  fleetMarkers = [],
  hospitalUnits = [],
  heightClassName = 'h-[320px]',
}: EmergencyTrackingMapProps) {
  const center = useMemo(() => {
    if (locationSharingActive && ambulanceLocation) {
      return { lat: ambulanceLocation.lat, lng: ambulanceLocation.lng };
    }
    if (pickupLat !== null && pickupLng !== null) {
      return { lat: pickupLat, lng: pickupLng };
    }
    if (hospitalLat && hospitalLng) {
      return { lat: hospitalLat, lng: hospitalLng };
    }
    if (fleetMarkers[0]?.location) {
      return { lat: fleetMarkers[0].location.lat, lng: fleetMarkers[0].location.lng };
    }
    return { lat: 12.9716, lng: 77.6192 };
  }, [locationSharingActive, ambulanceLocation, pickupLat, pickupLng, hospitalLat, hospitalLng, fleetMarkers]);

  return (
    <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
      <div className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-semibold">
          {locationSharingActive ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
              <Navigation className="w-3.5 h-3.5" />
              Live GPS Tracking Active
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
              Live Location Sharing Stopped (Trip Closed)
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
          {etaMinutes !== null && etaMinutes !== undefined && locationSharingActive && (
            <span className="font-bold text-[#2563EB] dark:text-[#22D3EE]">
              ETA ~{etaMinutes} min
            </span>
          )}
          {ambulanceLocation && locationSharingActive && (
            <>
              <span>GPS ±{ambulanceLocation.accuracyMeters ?? 12}m</span>
              {ambulanceLocation.updatedAt && (
                <span>Updated {new Date(ambulanceLocation.updatedAt).toLocaleTimeString()}</span>
              )}
            </>
          )}
        </div>
      </div>

      {!MAPS_API_KEY ? (
        <div className={`${heightClassName} p-5 flex flex-col items-center justify-center text-center gap-2`}>
          <ShieldAlert className="w-6 h-6 text-amber-600" />
          <p className="text-sm font-semibold">Google Maps Key Pending Configuration</p>
          <p className="text-xs text-slate-500 max-w-md">
            Dispatch continues normally without map tiles. Pickup: {pickupLat?.toFixed(4) ?? '—'}, {pickupLng?.toFixed(4) ?? '—'}
            {ambulanceLocation && locationSharingActive
              ? ` · Ambulance: ${ambulanceLocation.lat.toFixed(4)}, ${ambulanceLocation.lng.toFixed(4)}`
              : ''}
          </p>
        </div>
      ) : (
        <div className={`relative w-full ${heightClassName}`}>
          <APIProvider apiKey={MAPS_API_KEY}>
            <GoogleMap
              defaultCenter={center}
              defaultZoom={13}
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              gestureHandling="greedy"
              disableDefaultUI={false}
              className="w-full h-full"
            >
              <MapAutoPanner center={center} />
              {encodedPolyline && locationSharingActive && (
                <RoutePolylineOverlay encodedPolyline={encodedPolyline} />
              )}

              {pickupLat !== null && pickupLng !== null && (
                <AdvancedMarker position={{ lat: pickupLat, lng: pickupLng }} title={pickupLabel}>
                  <Pin background="#DC2626" borderColor="#7F1D1D" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              )}

              {locationSharingActive && ambulanceLocation && (
                <AdvancedMarker
                  position={{ lat: ambulanceLocation.lat, lng: ambulanceLocation.lng }}
                  title={ambulanceCallSign || 'Assigned Ambulance'}
                >
                  <Pin background="#2563EB" borderColor="#1E3A8A" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              )}

              {hospitalLat && hospitalLng && (
                <AdvancedMarker
                  position={{ lat: hospitalLat, lng: hospitalLng }}
                  title={hospitalName || 'Receiving Hospital ED'}
                >
                  <Pin background="#059669" borderColor="#064E3B" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              )}

              {fleetMarkers.map((item) => {
                const lat = item.location?.lat ?? item.ambulance.baseLat;
                const lng = item.location?.lng ?? item.ambulance.baseLng;
                if (item.location && !item.location.sharingActive && !item.ambulance.online) return null;
                return (
                  <AdvancedMarker
                    key={item.ambulance.id}
                    position={{ lat, lng }}
                    title={`${item.ambulance.callSign} (${item.ambulance.status})`}
                  >
                    <Pin
                      background={item.ambulance.status === 'available' ? '#0D9488' : '#2563EB'}
                      borderColor="#0F172A"
                      glyphColor="#FFFFFF"
                    />
                  </AdvancedMarker>
                );
              })}

              {hospitalUnits.map((unit) => (
                <AdvancedMarker
                  key={unit.id}
                  position={{ lat: unit.lat, lng: unit.lng }}
                  title={`${unit.hospitalName} (${unit.availableEmergencyBeds} ED / ${unit.availableIcuBeds} ICU beds)`}
                >
                  <Pin background="#059669" borderColor="#064E3B" glyphColor="#FFFFFF" />
                </AdvancedMarker>
              ))}
            </GoogleMap>
          </APIProvider>

          <div className="absolute bottom-2 left-2 z-10 px-2.5 py-1.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-[11px] flex flex-wrap items-center gap-3 shadow-sm">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 text-red-600" /> Pickup SOS
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 text-[#2563EB]" /> Ambulance
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 text-emerald-600" /> Hospital ED
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
