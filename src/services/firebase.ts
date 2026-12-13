import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function signInWithGoogleAccount() {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  if (user && user.emailVerified) {
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          uid: user.uid,
          displayName: user.displayName || 'Bharat HealthConnect User',
          role: user.email === 'charankumarreddy149@gmail.com' ? 'super_admin' : 'patient',
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await setDoc(
        doc(db, 'users', user.uid, 'private', 'info'),
        {
          uid: user.uid,
          email: user.email || '',
          city: 'Bengaluru',
          pinCode: '560001',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // If user doc already exists with protected fields, ignore create/merge error silently
    }
  }
  return user;
}

export async function signOutAccount() {
  await signOut(auth);
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) throw new Error('No active signed-in user.');
  await sendEmailVerification(auth.currentUser);
}

export async function requestPasswordReset(email: string) {
  await sendPasswordResetEmail(auth, email.trim());
}

/**
 * Mirrors confirmed ambulance assignment atomically in Firestore (`ambulanceAssignments/{requestId}`)
 * using runTransaction when a verified Firebase user is signed in.
 */
export async function syncEmergencyAssignmentTransaction(params: {
  requestId: string;
  ambulanceId: string;
  providerId: string;
  driverId: string;
  driverName: string;
  callSign: string;
}): Promise<boolean> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    return false;
  }
  const assignmentRef = doc(db, 'ambulanceAssignments', params.requestId);
  const reqRef = doc(db, 'emergencyRequests', params.requestId);
  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(assignmentRef);
      if (existing.exists()) {
        throw new Error('Duplicate ambulance assignment prevented by Firestore transaction.');
      }
      tx.set(assignmentRef, {
        id: params.requestId,
        requestId: params.requestId,
        ambulanceId: params.ambulanceId,
        providerId: params.providerId,
        driverId: params.driverId,
        driverName: params.driverName,
        callSign: params.callSign,
        assignedBy: auth.currentUser?.uid,
        assignedAt: serverTimestamp(),
      });
      tx.set(
        reqRef,
        {
          id: params.requestId,
          ambulanceId: params.ambulanceId,
          status: 'ambulance_assigned',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });
    return true;
  } catch (err) {
    console.warn('Firestore assignment transaction sync skipped/denied:', err);
    return false;
  }
}

export function subscribeFirestoreAmbulanceLocations(
  onUpdate: (docs: Record<string, unknown>[]) => void
): Unsubscribe | null {
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    return null;
  }
  const q = query(collection(db, 'ambulanceLocations'), orderBy('updatedAt', 'desc'), limit(25));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'ambulanceLocations');
      } catch {
        // Non-blocking fallback to backend SSE stream
      }
    }
  );
}

