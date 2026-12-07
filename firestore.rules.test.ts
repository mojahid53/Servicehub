/**
 * Phase 0 Payload-First Security Test Specification for ServiceHub Firestore Rules.
 * Verifies the "Dirty Dozen" adversarial payloads against the Eight Pillars invariants.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: {
    uid: string;
    email: string;
    email_verified: boolean;
  } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Unverified Admin Email Spoof',
    collectionPath: 'services/svc_spoof',
    operation: 'create',
    auth: { uid: 'attacker_1', email: 'mojahidul3474@gmail.com', email_verified: false },
    payload: { id: 'svc_spoof', nameEn: 'Fake', nameBn: 'ফেক' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Public Review',
    collectionPath: 'public_reviews/rev_shadow',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: {
      id: 'rev_shadow',
      requestId: 'req_1',
      rating: 5,
      comment: 'Great',
      authorUid: 'cust_1',
      isAdminVerified: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Review Author UID Spoofing',
    collectionPath: 'public_reviews/rev_spoof',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { id: 'rev_spoof', requestId: 'req_1', rating: 5, comment: 'Spoof', authorUid: 'victim_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Out-of-Bounds Rating Value',
    collectionPath: 'public_reviews/rev_oob',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { id: 'rev_oob', requestId: 'req_1', rating: 99, comment: 'Invalid', authorUid: 'cust_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'PII Blanket Read on Another User',
    collectionPath: 'users/usr_cust_1',
    operation: 'get',
    auth: { uid: 'other_user', email: 'other@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Self-Role Escalation to Admin',
    collectionPath: 'users/usr_cust_1',
    operation: 'update',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Document ID Poisoning',
    collectionPath: 'public_reviews/invalid id with spaces and $$$',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { id: 'invalid id', rating: 5, comment: 'Bad ID', authorUid: 'cust_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Value Poisoning Oversized Comment',
    collectionPath: 'public_reviews/rev_big',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { id: 'rev_big', rating: 5, comment: 'A'.repeat(5000), authorUid: 'cust_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    collectionPath: 'public_reviews/rev_ts',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { id: 'rev_ts', rating: 5, comment: 'Forged time', createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Terminal Paid Request Mutation by Non-Admin',
    collectionPath: 'requests/req_1006',
    operation: 'update',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { status: 'Pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unbounded Skills Array Injection',
    collectionPath: 'users/usr_work_1',
    operation: 'update',
    auth: { uid: 'work_1', email: 'work@example.com', email_verified: true },
    payload: { skills: Array.from({ length: 25 }, (_, i) => `svc_${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unauthorized Admin Log Scraping',
    collectionPath: 'admin_logs',
    operation: 'list',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
