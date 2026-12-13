import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import { serverEnv } from '../config/env';
import { appendAuditLog, store } from '../data/seedStore';
import { hasAnyPermission, isRoleAllowed, type Permission } from '../../src/utils/domainRules';
import type { UserRole } from '../../src/types/healthcare';
import { ALL_USER_ROLES } from '../../src/types/healthcare';

export interface AuthContext {
  uid: string;
  email: string;
  role: UserRole;
  roles: UserRole[];
  displayName: string;
  organizationId?: string;
  isDemoSession: boolean;
  emailVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function redactPiiForLog(text: string): string {
  return text
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted-email]')
    .replace(/\+?\d[\d\s-]{8,14}\d/g, '[redacted-phone]');
}

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates');
  }
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: Date.now() + 3600 * 1000 };
  return certs;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as { alg?: string; kid?: string };
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) throw new Error('Invalid JWT header');
  const expectedIssuer = `https://securetoken.google.com/${serverEnv.firebaseProjectId}`;
  if (payload.aud !== serverEnv.firebaseProjectId || payload.iss !== expectedIssuer) {
    throw new Error('Token audience/issuer mismatch');
  }
  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    throw new Error('Token expired');
  }
  if (!payload.sub) throw new Error('Missing subject');

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) throw new Error('Unknown signing key');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  const valid = verifier.verify(cert, decodeBase64Url(sigB64));
  if (!valid) throw new Error('Invalid token signature');

  return {
    uid: payload.sub,
    email: payload.email || '',
    emailVerified: Boolean(payload.email_verified),
    name: payload.name,
  };
}

const VALID_ROLE_SET = new Set<UserRole>(ALL_USER_ROLES.map((r) => r.role));

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const decoded = await verifyFirebaseIdToken(token);
      const existingUser = store.users.find((u) => u.uid === decoded.uid || u.email === decoded.email);
      const isBootstrappedAdmin =
        decoded.emailVerified && decoded.email === 'charankumarreddy149@gmail.com';
      const userRoles: UserRole[] = existingUser?.roles?.length
        ? existingUser.roles
        : [isBootstrappedAdmin ? 'super_admin' : existingUser?.role || 'patient'];
      if (isBootstrappedAdmin && !userRoles.includes('super_admin')) {
        userRoles.unshift('super_admin');
      }

      const requestedHeaderRole = String(req.headers['x-demo-role'] || '') as UserRole;
      const activeRole: UserRole =
        VALID_ROLE_SET.has(requestedHeaderRole) && userRoles.includes(requestedHeaderRole)
          ? requestedHeaderRole
          : isBootstrappedAdmin
          ? 'super_admin'
          : existingUser?.role || userRoles[0] || 'patient';

      if (existingUser && existingUser.status === 'suspended') {
        return res.status(403).json({ error: 'Account is suspended by administrator.' });
      }

      req.auth = {
        uid: decoded.uid,
        email: decoded.email,
        role: activeRole,
        roles: userRoles,
        displayName: existingUser?.displayName || decoded.name || 'Authenticated User',
        organizationId: existingUser?.organizationId,
        isDemoSession: false,
        emailVerified: decoded.emailVerified,
      };
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  }

  // Strictly development-only demonstration mode context (disabled in production)
  if (serverEnv.demoMode) {
    const requestedRole = String(req.headers['x-demo-role'] || 'patient') as UserRole;
    const role: UserRole = VALID_ROLE_SET.has(requestedRole) ? requestedRole : 'patient';
    const matchingUser = store.users.find((u) => u.role === role || u.roles?.includes(role));
    const roleMeta = ALL_USER_ROLES.find((r) => r.role === role);
    const roles = matchingUser?.roles?.length ? Array.from(new Set([role, ...matchingUser.roles])) : [role];
    req.auth = {
      uid: matchingUser?.uid || `demo-${role}`,
      email: matchingUser?.email || `${role}@bharathealth.example`,
      role,
      roles,
      displayName: matchingUser?.displayName || `${roleMeta?.label || role} (Demo)`,
      organizationId: matchingUser?.organizationId,
      isDemoSession: true,
      emailVerified: true,
    };
    return next();
  }

  return res.status(401).json({ error: 'Authentication required.' });
}

export async function optionalAuthMiddleware(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const decoded = await verifyFirebaseIdToken(token);
      const existingUser = store.users.find((u) => u.uid === decoded.uid || u.email === decoded.email);
      const isBootstrappedAdmin =
        decoded.emailVerified && decoded.email === 'charankumarreddy149@gmail.com';
      const userRoles: UserRole[] = existingUser?.roles?.length
        ? existingUser.roles
        : [isBootstrappedAdmin ? 'super_admin' : existingUser?.role || 'patient'];
      const resolvedRole: UserRole = isBootstrappedAdmin
        ? 'super_admin'
        : existingUser?.role || 'patient';

      req.auth = {
        uid: decoded.uid,
        email: decoded.email,
        role: resolvedRole,
        roles: userRoles,
        displayName: existingUser?.displayName || decoded.name || 'Authenticated User',
        organizationId: existingUser?.organizationId,
        isDemoSession: false,
        emailVerified: decoded.emailVerified,
      };
      return next();
    } catch {
      // Fall through to guest context so emergency SOS is never blocked
    }
  }

  if (serverEnv.demoMode && req.headers['x-demo-role']) {
    const requestedRole = String(req.headers['x-demo-role']) as UserRole;
    const role: UserRole = VALID_ROLE_SET.has(requestedRole) ? requestedRole : 'patient';
    const matchingUser = store.users.find((u) => u.role === role || u.roles?.includes(role));
    const roleMeta = ALL_USER_ROLES.find((r) => r.role === role);
    req.auth = {
      uid: matchingUser?.uid || `demo-${role}`,
      email: matchingUser?.email || `${role}@bharathealth.example`,
      role,
      roles: [role],
      displayName: matchingUser?.displayName || `${roleMeta?.label || role} (Demo)`,
      organizationId: matchingUser?.organizationId,
      isDemoSession: true,
      emailVerified: true,
    };
    return next();
  }

  const clientGuestId = String(req.headers['x-guest-session'] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  req.auth = {
    uid: clientGuestId ? `guest-${clientGuestId}` : 'guest-unregistered',
    email: '',
    role: 'patient',
    roles: ['patient'],
    displayName: 'Unregistered Emergency Caller',
    isDemoSession: false,
    emailVerified: false,
  };
  return next();
}

export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!isRoleAllowed(req.auth.role, permission) && !hasAnyPermission(req.auth.roles, req.auth.role, permission)) {
      appendAuditLog(req.auth.uid, req.auth.role, `DENIED_${permission}`, req.path, 'denied');
      return res.status(403).json({
        error: `Role "${req.auth.role}" does not have "${permission}" authorization.`,
      });
    }
    return next();
  };
}

export function requireAnyRole(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return res.status(401).json({ error: 'Authentication required.' });
    const hasMatch =
      allowedRoles.includes(req.auth.role) || req.auth.roles.some((r) => allowedRoles.includes(r));
    if (!hasMatch) {
      appendAuditLog(req.auth.uid, req.auth.role, 'DENIED_ROLE_ACCESS', req.path, 'denied');
      return res.status(403).json({ error: `Role "${req.auth.role}" is not authorized for this resource.` });
    }
    return next();
  };
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(maxRequests = 120, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'global';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait briefly and retry.' });
    }
    return next();
  };
}
