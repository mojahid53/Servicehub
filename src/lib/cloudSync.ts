import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { apiRequest } from './api';
import type {
  AdminActionLog,
  AreaItem,
  EnrichedReview,
  PaymentRecord,
  PublicUser,
  ServiceItem,
  ServiceRequestRecord,
  SmsLogRecord,
} from '../types';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return cleaned && SAFE_ID_RE.test(cleaned)
    ? cleaned
    : `${fallbackPrefix}_${Date.now()}`;
}

function clampStr(raw: unknown, maxLen: number, fallback = ''): string {
  const str = typeof raw === 'string' ? raw.trim() : fallback;
  return str.slice(0, maxLen);
}

export interface PublicPlatformSettings {
  companyPaymentNumber: string;
  verifiedWorkers: number;
  completedJobs: number;
}

export interface CloudExportPayload {
  companyPaymentNumber: string;
  services: ServiceItem[];
  areas: AreaItem[];
  users: PublicUser[];
  requests: ServiceRequestRecord[];
  payments: PaymentRecord[];
  reviews: EnrichedReview[];
  smsLogs: SmsLogRecord[];
  adminLogs: AdminActionLog[];
}

export function subscribePublicServices(
  onData: (services: ServiceItem[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'services'),
    (snap) => {
      const items: ServiceItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          nameEn: String(data.nameEn || ''),
          nameBn: String(data.nameBn || data.nameEn || ''),
        };
      });
      if (items.length > 0) {
        onData(items);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'services');
    }
  );
}

export function subscribePublicAreas(
  onData: (areas: AreaItem[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'areas'),
    (snap) => {
      const items: AreaItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          nameEn: String(data.nameEn || ''),
          nameBn: String(data.nameBn || data.nameEn || ''),
        };
      });
      if (items.length > 0) {
        onData(items);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'areas');
    }
  );
}

export function subscribePublicReviews(
  onData: (reviews: EnrichedReview[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'public_reviews'),
    (snap) => {
      const items: EnrichedReview[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            requestId: String(data.requestId || ''),
            customerId: String(data.customerId || ''),
            workerId: String(data.workerId || ''),
            customerName: String(data.customerName || 'Sylhet Customer'),
            workerName: String(data.workerName || 'Verified Technician'),
            serviceNameEn: String(data.serviceNameEn || 'Home Service'),
            serviceNameBn: String(data.serviceNameBn || 'হোম সার্ভিস'),
            areaNameEn: String(data.areaNameEn || 'Sylhet'),
            areaNameBn: String(data.areaNameBn || 'সিলেট'),
            rating: Math.min(5, Math.max(1, Number(data.rating) || 5)),
            comment: String(data.comment || ''),
            createdAt: String(data.createdAtIso || new Date().toISOString()),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'public_reviews');
    }
  );
}

export function subscribePublicSettings(
  onData: (settings: PublicPlatformSettings | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'platform_settings', 'global'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        companyPaymentNumber: String(data.companyPaymentNumber || ''),
        verifiedWorkers: Number(data.verifiedWorkers) || 0,
        completedJobs: Number(data.completedJobs) || 0,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, 'platform_settings/global');
    }
  );
}

/**
 * Persists a single customer review directly to Firestore `public_reviews`
 * when the current browser has a verified Google Auth user.
 */
export async function syncSingleReviewToCloud(review: EnrichedReview): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return false;
  const id = sanitizeId(review.id, 'rev');
  const docPath = `public_reviews/${id}`;
  try {
    await setDoc(doc(db, 'public_reviews', id), {
      id,
      requestId: sanitizeId(review.requestId, 'req'),
      customerId: sanitizeId(review.customerId, 'usr'),
      workerId: sanitizeId(review.workerId, 'wrk'),
      customerName: clampStr(review.customerName, 100, 'Sylhet Customer') || 'Sylhet Customer',
      workerName: clampStr(review.workerName, 100, 'Verified Technician') || 'Verified Technician',
      serviceNameEn: clampStr(review.serviceNameEn, 120, 'Home Service') || 'Home Service',
      serviceNameBn: clampStr(review.serviceNameBn, 120, 'হোম সার্ভিস') || 'হোম সার্ভিস',
      areaNameEn: clampStr(review.areaNameEn, 120, 'Sylhet') || 'Sylhet',
      areaNameBn: clampStr(review.areaNameBn, 120, 'সিলেট') || 'সিলেট',
      rating: Math.min(5, Math.max(1, Math.round(Number(review.rating) || 5))),
      comment: clampStr(review.comment, 1000, 'Great service') || 'Great service',
      authorUid: fbUser.uid,
      createdAtIso: clampStr(review.createdAt, 40, new Date().toISOString()),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

async function deleteStaleDocs(collectionName: string, validIds: Set<string>) {
  try {
    const snap = await getDocs(collection(db, collectionName));
    const toDelete = snap.docs.filter((d) => !validIds.has(d.id));
    for (let i = 0; i < toDelete.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of toDelete.slice(i, i + 400)) {
        batch.delete(doc(db, collectionName, d.id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, collectionName);
  }
}

/**
 * Exports all non-secret state from the Express store and persists every collection
 * to Firestore (strictly adhering to firebase-blueprint.json & firestore.rules).
 */
export async function pushAdminSnapshotToCloud(): Promise<{
  syncedReviews: number;
  syncedRequests: number;
  syncedUsers: number;
}> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Verified Google sign-in required for cloud sync.');
  }

  const exported = await apiRequest<CloudExportPayload>('/api/admin/cloud-sync/export');
  const ownerUid = fbUser.uid;

  // Fetch existing public_reviews to preserve immutable createdAt / authorUid on updates
  let existingReviewMeta = new Map<string, { createdAt: unknown; authorUid: string }>();
  try {
    const existingRevSnap = await getDocs(collection(db, 'public_reviews'));
    existingReviewMeta = new Map(
      existingRevSnap.docs.map((d) => [
        d.id,
        {
          createdAt: d.data().createdAt,
          authorUid: String(d.data().authorUid || ownerUid),
        },
      ])
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'public_reviews');
  }

  // Helper to commit chunks safely (Firestore batch limit = 500 ops)
  const ops: Array<{ path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  const serviceIds = new Set<string>();
  for (const s of exported.services) {
    const id = sanitizeId(s.id, 'svc');
    serviceIds.add(id);
    ops.push({
      path: `services/${id}`,
      ref: doc(db, 'services', id),
      data: {
        id,
        nameEn: clampStr(s.nameEn, 120, 'Service') || 'Service',
        nameBn: clampStr(s.nameBn || s.nameEn, 120, 'সেবা') || 'সেবা',
        updatedAt: serverTimestamp(),
      },
    });
  }

  const areaIds = new Set<string>();
  for (const a of exported.areas) {
    const id = sanitizeId(a.id, 'area');
    areaIds.add(id);
    ops.push({
      path: `areas/${id}`,
      ref: doc(db, 'areas', id),
      data: {
        id,
        nameEn: clampStr(a.nameEn, 120, 'Sylhet') || 'Sylhet',
        nameBn: clampStr(a.nameBn || a.nameEn, 120, 'সিলেট') || 'সিলেট',
        updatedAt: serverTimestamp(),
      },
    });
  }

  const userIds = new Set<string>();
  for (const u of exported.users) {
    const id = sanitizeId(u.id, 'usr');
    userIds.add(id);
    const payload: Record<string, unknown> = {
      id,
      ownerUid,
      role: u.role === 'admin' || u.role === 'worker' ? u.role : 'customer',
      name: clampStr(u.name, 120, 'User') || 'User',
      phone: clampStr(u.phone, 30, '01700000000') || '01700000000',
      address: clampStr(u.address, 300, ''),
      blocked: Boolean(u.blocked),
      createdAtIso: clampStr(u.createdAt, 40, new Date().toISOString()),
      updatedAt: serverTimestamp(),
    };
    if (u.areaId) payload.areaId = clampStr(u.areaId, 80);
    if (u.nidNumber) payload.nidNumber = clampStr(u.nidNumber, 30);
    if (u.nidPhoto) payload.nidPhoto = clampStr(u.nidPhoto, 200);
    if (u.profilePhoto) payload.profilePhoto = clampStr(u.profilePhoto, 200);
    if (Array.isArray(u.skills)) {
      payload.skills = u.skills.slice(0, 20).map((sk) => clampStr(sk, 80));
    }
    if (typeof u.experienceYears === 'number' && Number.isFinite(u.experienceYears)) {
      payload.experienceYears = Math.min(80, Math.max(0, Math.round(u.experienceYears)));
    }
    if (typeof u.workHistory === 'string') {
      payload.workHistory = clampStr(u.workHistory, 1000);
    }
    if (
      u.approvalStatus === 'pending' ||
      u.approvalStatus === 'approved' ||
      u.approvalStatus === 'rejected'
    ) {
      payload.approvalStatus = u.approvalStatus;
    }
    if (typeof u.available === 'boolean') {
      payload.available = u.available;
    }
    ops.push({ path: `users/${id}`, ref: doc(db, 'users', id), data: payload });
  }

  const requestIds = new Set<string>();
  for (const r of exported.requests) {
    const id = sanitizeId(r.id, 'req');
    requestIds.add(id);
    const payload: Record<string, unknown> = {
      id,
      customerId: sanitizeId(r.customerId, 'usr'),
      customerUid: ownerUid,
      serviceId: sanitizeId(r.serviceId, 'svc'),
      areaId: sanitizeId(r.areaId, 'area'),
      address: clampStr(r.address, 300, 'Sylhet') || 'Sylhet',
      problem: clampStr(r.problem, 2000, 'Service request') || 'Service request',
      preferredDateTime: clampStr(r.preferredDateTime, 60, 'Flexible') || 'Flexible',
      status: r.status,
      price: Math.max(0, Math.min(10000000, Number(r.price) || 0)),
      createdAtIso: clampStr(r.createdAt, 40, new Date().toISOString()),
      updatedAtIso: clampStr(r.updatedAt, 40, new Date().toISOString()),
      updatedAt: serverTimestamp(),
    };
    if (r.issuePhoto) payload.issuePhoto = clampStr(r.issuePhoto, 200);
    if (r.rejectReason) payload.rejectReason = clampStr(r.rejectReason, 500);
    if (r.workerId) payload.workerId = clampStr(r.workerId, 80);
    if (typeof r.workerCompleted === 'boolean') payload.workerCompleted = r.workerCompleted;
    if (r.workerCompletedAt) payload.workerCompletedAt = clampStr(r.workerCompletedAt, 40);
    if (typeof r.customerCompleted === 'boolean') payload.customerCompleted = r.customerCompleted;
    if (r.customerCompletedAt) payload.customerCompletedAt = clampStr(r.customerCompletedAt, 40);
    ops.push({ path: `requests/${id}`, ref: doc(db, 'requests', id), data: payload });
  }

  const paymentIds = new Set<string>();
  for (const p of exported.payments) {
    const id = sanitizeId(p.id, 'pay');
    paymentIds.add(id);
    const payload: Record<string, unknown> = {
      id,
      requestId: sanitizeId(p.requestId, 'req'),
      customerId: sanitizeId(p.customerId, 'usr'),
      customerUid: ownerUid,
      amount: Math.max(0, Math.min(10000000, Number(p.amount) || 0)),
      method: p.method,
      trxId: clampStr(p.trxId, 100),
      senderNumber: clampStr(p.senderNumber, 30),
      status: p.status,
      createdAtIso: clampStr(p.createdAt, 40, new Date().toISOString()),
      updatedAt: serverTimestamp(),
    };
    if (p.confirmedAt) payload.confirmedAtIso = clampStr(p.confirmedAt, 40);
    ops.push({ path: `payments/${id}`, ref: doc(db, 'payments', id), data: payload });
  }

  const reviewIds = new Set<string>();
  for (const rv of exported.reviews) {
    const id = sanitizeId(rv.id, 'rev');
    reviewIds.add(id);
    const prevMeta = existingReviewMeta.get(id);
    ops.push({
      path: `public_reviews/${id}`,
      ref: doc(db, 'public_reviews', id),
      data: {
        id,
        requestId: sanitizeId(rv.requestId, 'req'),
        customerId: sanitizeId(rv.customerId, 'usr'),
        workerId: sanitizeId(rv.workerId, 'wrk'),
        customerName: clampStr(rv.customerName, 100, 'Sylhet Customer') || 'Sylhet Customer',
        workerName: clampStr(rv.workerName, 100, 'Verified Technician') || 'Verified Technician',
        serviceNameEn: clampStr(rv.serviceNameEn, 120, 'Home Service') || 'Home Service',
        serviceNameBn: clampStr(rv.serviceNameBn, 120, 'হোম সার্ভিস') || 'হোম সার্ভিস',
        areaNameEn: clampStr(rv.areaNameEn, 120, 'Sylhet') || 'Sylhet',
        areaNameBn: clampStr(rv.areaNameBn, 120, 'সিলেট') || 'সিলেট',
        rating: Math.min(5, Math.max(1, Math.round(Number(rv.rating) || 5))),
        comment: clampStr(rv.comment, 1000, 'Great service') || 'Great service',
        authorUid: prevMeta?.authorUid || ownerUid,
        createdAtIso: clampStr(rv.createdAt, 40, new Date().toISOString()),
        createdAt: prevMeta?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  const adminLogIds = new Set<string>();
  for (const lg of exported.adminLogs.slice(0, 80)) {
    const id = sanitizeId(lg.id, 'act');
    adminLogIds.add(id);
    ops.push({
      path: `admin_logs/${id}`,
      ref: doc(db, 'admin_logs', id),
      data: {
        id,
        category: lg.category,
        action: clampStr(lg.action, 150, 'Action') || 'Action',
        detail: clampStr(lg.detail, 600, 'Details') || 'Details',
        createdAtIso: clampStr(lg.createdAt, 40, new Date().toISOString()),
        updatedAt: serverTimestamp(),
      },
    });
  }

  const smsLogIds = new Set<string>();
  for (const sms of exported.smsLogs.slice(0, 60)) {
    const id = sanitizeId(sms.id, 'sms');
    smsLogIds.add(id);
    ops.push({
      path: `sms_logs/${id}`,
      ref: doc(db, 'sms_logs', id),
      data: {
        id,
        phone: clampStr(sms.phone, 30, '01700000000') || '01700000000',
        message: clampStr(sms.message, 600, 'SMS') || 'SMS',
        sentAtIso: clampStr(sms.sentAt, 40, new Date().toISOString()),
        updatedAt: serverTimestamp(),
      },
    });
  }

  const verifiedWorkers = exported.users.filter(
    (u) => u.role === 'worker' && u.approvalStatus === 'approved' && !u.blocked
  ).length;
  const completedJobs = exported.requests.filter(
    (r) => r.status === 'Completed' || r.status === 'Paid'
  ).length;

  ops.push({
    path: 'platform_settings/global',
    ref: doc(db, 'platform_settings', 'global'),
    data: {
      companyPaymentNumber:
        clampStr(exported.companyPaymentNumber, 25, '01700-112233') || '01700-112233',
      verifiedWorkers,
      completedJobs,
      updatedByUid: ownerUid,
      updatedAt: serverTimestamp(),
    },
  });

  // Commit in batches of 400
  for (let i = 0; i < ops.length; i += 400) {
    const chunk = ops.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(op.ref, op.data);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, chunk[0]?.path || 'batch');
    }
  }

  // Clean up deleted/reset items across all collections so deletions and resets persist permanently
  await Promise.all([
    deleteStaleDocs('services', serviceIds),
    deleteStaleDocs('areas', areaIds),
    deleteStaleDocs('users', userIds),
    deleteStaleDocs('requests', requestIds),
    deleteStaleDocs('payments', paymentIds),
    deleteStaleDocs('public_reviews', reviewIds),
    deleteStaleDocs('admin_logs', adminLogIds),
    deleteStaleDocs('sms_logs', smsLogIds),
  ]);

  return {
    syncedReviews: reviewIds.size,
    syncedRequests: requestIds.size,
    syncedUsers: userIds.size,
  };
}

/**
 * Pulls permanently saved data from Firestore and hydrates the server store
 * so page reloads and container restarts never lose reviews, jobs, workers, or edits.
 * If Firestore is empty (very first run), seeds Firestore from the current server state instead.
 */
export async function hydrateServerFromCloudOrSeed(): Promise<{
  mode: 'hydrated' | 'seeded';
  reviewCount: number;
  requestCount: number;
}> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Verified Google sign-in required.');
  }

  let servicesSnap,
    areasSnap,
    reviewsSnap,
    usersSnap,
    requestsSnap,
    paymentsSnap,
    smsSnap,
    adminLogsSnap,
    settingsSnap;

  try {
    [
      servicesSnap,
      areasSnap,
      reviewsSnap,
      usersSnap,
      requestsSnap,
      paymentsSnap,
      smsSnap,
      adminLogsSnap,
      settingsSnap,
    ] = await Promise.all([
      getDocs(collection(db, 'services')),
      getDocs(collection(db, 'areas')),
      getDocs(collection(db, 'public_reviews')),
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'requests')),
      getDocs(collection(db, 'payments')),
      getDocs(collection(db, 'sms_logs')),
      getDocs(collection(db, 'admin_logs')),
      getDocs(collection(db, 'platform_settings')),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'cloud-hydrate');
  }

  const hasCloudData =
    usersSnap.size > 0 ||
    requestsSnap.size > 0 ||
    reviewsSnap.size > 0 ||
    servicesSnap.size > 0 ||
    settingsSnap.size > 0;

  if (!hasCloudData) {
    const pushed = await pushAdminSnapshotToCloud();
    return {
      mode: 'seeded',
      reviewCount: pushed.syncedReviews,
      requestCount: pushed.syncedRequests,
    };
  }

  const globalSetting = settingsSnap.docs.find((d) => d.id === 'global')?.data();

  const hydratePayload = {
    replaceFromCloud: true,
    companyPaymentNumber: globalSetting?.companyPaymentNumber,
    services: servicesSnap.docs.map((d) => {
      const x = d.data();
      return { id: String(x.id || d.id), nameEn: String(x.nameEn), nameBn: String(x.nameBn || x.nameEn) };
    }),
    areas: areasSnap.docs.map((d) => {
      const x = d.data();
      return { id: String(x.id || d.id), nameEn: String(x.nameEn), nameBn: String(x.nameBn || x.nameEn) };
    }),
    users: usersSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: String(x.id || d.id),
        role: x.role,
        name: x.name,
        phone: x.phone,
        address: x.address,
        blocked: x.blocked,
        createdAt: x.createdAtIso,
        areaId: x.areaId,
        nidNumber: x.nidNumber,
        nidPhoto: x.nidPhoto,
        profilePhoto: x.profilePhoto,
        skills: x.skills,
        experienceYears: x.experienceYears,
        workHistory: x.workHistory,
        approvalStatus: x.approvalStatus,
        available: x.available,
      };
    }),
    requests: requestsSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: String(x.id || d.id),
        customerId: x.customerId,
        serviceId: x.serviceId,
        areaId: x.areaId,
        address: x.address,
        problem: x.problem,
        issuePhoto: x.issuePhoto,
        preferredDateTime: x.preferredDateTime,
        status: x.status,
        price: x.price,
        rejectReason: x.rejectReason,
        workerId: x.workerId,
        workerCompleted: x.workerCompleted,
        workerCompletedAt: x.workerCompletedAt,
        customerCompleted: x.customerCompleted,
        customerCompletedAt: x.customerCompletedAt,
        createdAt: x.createdAtIso,
        updatedAt: x.updatedAtIso,
      };
    }),
    payments: paymentsSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: String(x.id || d.id),
        requestId: x.requestId,
        customerId: x.customerId,
        amount: x.amount,
        method: x.method,
        trxId: x.trxId,
        senderNumber: x.senderNumber,
        status: x.status,
        createdAt: x.createdAtIso,
        confirmedAt: x.confirmedAtIso,
      };
    }),
    reviews: reviewsSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: String(x.id || d.id),
        requestId: x.requestId,
        customerId: x.customerId,
        workerId: x.workerId,
        rating: x.rating,
        comment: x.comment,
        createdAt: x.createdAtIso,
      };
    }),
    smsLogs: smsSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: String(x.id || d.id),
        phone: x.phone,
        message: x.message,
        sentAt: x.sentAtIso,
      };
    }),
    adminLogs: adminLogsSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: String(x.id || d.id),
        category: x.category,
        action: x.action,
        detail: x.detail,
        createdAt: x.createdAtIso,
      };
    }),
  };

  const res = await apiRequest<{
    ok: boolean;
    reviewCount: number;
    requestCount: number;
  }>('/api/admin/cloud-sync/hydrate', {
    method: 'POST',
    body: hydratePayload,
  });

  // Also push back any newly added local reviews/records merged on the server
  await pushAdminSnapshotToCloud();

  return {
    mode: 'hydrated',
    reviewCount: res.reviewCount,
    requestCount: res.requestCount,
  };
}
