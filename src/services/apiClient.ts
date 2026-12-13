import { auth } from './firebase';
import { useAppStore } from '../stores/appStore';

export function getGuestSessionId(): string {
  if (typeof window === 'undefined') return 'server';
  const key = 'bhc_emergency_guest_id';
  let existing = window.localStorage.getItem(key);
  if (!existing) {
    existing = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(key, existing);
  }
  return existing;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { allowUnregistered?: boolean } = {}
): Promise<T> {
  const { demoRole } = useAppStore.getState();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('x-guest-session', getGuestSessionId());

  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const token = await currentUser.getIdToken();
      headers.set('Authorization', `Bearer ${token}`);
    } catch {
      if (!options.allowUnregistered) {
        headers.set('x-demo-role', demoRole);
      }
    }
  } else if (!options.allowUnregistered) {
    headers.set('x-demo-role', demoRole);
  }

  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (response.status === 429 && (data as { quotaExceeded?: boolean }).quotaExceeded) {
    window.dispatchEvent(
      new CustomEvent('gmp-quota-exceeded', { detail: { reason: 'Routes API HTTP 429' } })
    );
  }
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  return data as T;
}
