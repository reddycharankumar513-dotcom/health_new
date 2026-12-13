import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprintText = fs.readFileSync(blueprintPath, 'utf8');
const blueprint = JSON.parse(blueprintText) as {
  entities: Record<string, { properties: Record<string, unknown> }>;
  firestore: Record<string, unknown>;
};

test('Firestore rules enforce default deny fallback at root', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('Firestore rules enforce verified email, owner isolation, and prevent client role/status privilege escalation', () => {
  assert.match(rulesText, /function isVerifiedUser\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;/);
  assert.match(rulesText, /incoming\(\)\.role == 'patient' && incoming\(\)\.status == 'active'/);
  assert.match(rulesText, /incoming\(\)\.role == existing\(\)\.role && incoming\(\)\.status == existing\(\)\.status/);
  assert.match(rulesText, /match \/private\/\{docId\}/);
});

test('Firestore rules protect clinical verification, pharmacist sign-off, and offline-only billing immutability', () => {
  assert.match(rulesText, /incoming\(\)\.verifiedByClinician == false/);
  assert.match(rulesText, /incoming\(\)\.verifiedByClinician == existing\(\)\.verifiedByClinician/);
  assert.match(rulesText, /incoming\(\)\.pharmacistVerified == false/);
  assert.match(rulesText, /!\(existing\(\)\.status in \['paid_offline', 'refund_recorded'\]\)/);
  assert.match(rulesText, /pay_at_hospital.*pay_at_pharmacy.*pay_at_laboratory.*cash_on_delivery.*cash_counter/);
});

test('Firestore rules and blueprint contain zero online payment gateway fields', () => {
  const combined = `${rulesText}\n${blueprintText}`.toLowerCase();
  for (const forbidden of ['razorpay', 'stripe', 'paypal', 'cashfree', 'payu', 'cardnumber', 'cvv']) {
    assert.equal(combined.includes(forbidden), false, `Unexpected payment keyword: ${forbidden}`);
  }
});

test('Firestore rules enforce request.time server timestamps and key-allowlisting across collections', () => {
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time && incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt && incoming\(\)\.updatedAt == request\.time/);
  assert.ok(Object.keys(blueprint.entities).length >= 22);
});

test('Firestore rules and blueprint cover all 12 Emergency SOS and Ambulance Dispatch collections', () => {
  const requiredCollections = [
    'emergencyRequests',
    'ambulanceProviders',
    'ambulances',
    'ambulanceDrivers',
    'ambulanceLocations',
    'dispatchAttempts',
    'ambulanceAssignments',
    'ambulanceTrips',
    'emergencyContacts',
    'hospitalEmergencyUnits',
    'emergencyNotifications',
    'emergencyAuditLogs',
  ];
  for (const col of requiredCollections) {
    assert.ok(rulesText.includes(`match /${col}/`), `Missing Firestore rule match for ${col}`);
    assert.ok(
      Object.keys(blueprint.firestore).some((p) => p.startsWith(`/${col}/`)),
      `Missing firebase-blueprint.json entry for ${col}`
    );
  }
  // Atomic assignment lock & immutable audit logs
  assert.match(rulesText, /!exists\(\/databases\/\$\(database\)\/documents\/ambulanceAssignments\/\$\(requestId\)\)/);
  assert.match(rulesText, /match \/emergencyAuditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
});

test('Firestore rules and blueprint cover organizations, supportTickets, and medicalImageSubmissions', () => {
  for (const col of ['organizations', 'supportTickets', 'medicalImageSubmissions']) {
    assert.ok(rulesText.includes(`match /${col}/`), `Missing Firestore rule match for ${col}`);
    assert.ok(
      Object.keys(blueprint.firestore).some((p) => p.startsWith(`/${col}/`)),
      `Missing firebase-blueprint.json entry for ${col}`
    );
  }
  assert.match(rulesText, /validationStatus in \['unvalidated_research_demo', 'awaiting_clinical_validation'\]/);
  assert.match(rulesText, /clinicianReviewStatus == 'pending_review'/);
});

test('Firebase Storage rules and composite indexes exist and enforce private object access', () => {
  const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  assert.match(storageRules, /allow read, write: if false;/);
  assert.match(storageRules, /match \/patients\/\{patientUid\}\/medical-media\/\{fileName\}/);
  assert.match(storageRules, /match \/reports\/\{patientUid\}\/\{fileName\}/);
  assert.match(storageRules, /request\.auth\.uid == patientUid/);
  assert.ok(!storageRules.includes('allow read: if true'), 'Public read must never exist in storage.rules');

  const indexes = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8')) as {
    indexes: unknown[];
  };
  assert.ok(Array.isArray(indexes.indexes) && indexes.indexes.length >= 4);
});


