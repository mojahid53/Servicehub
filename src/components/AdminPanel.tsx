import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  RotateCcw,
  Search,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useFirebaseCloud } from '../context/FirebaseContext';
import {
  areaName,
  formatBDT,
  serviceName,
  statusColorClass,
  statusLabel,
  t,
} from '../i18n';
import { apiRequest, fetchAuthorizedBlobUrl } from '../lib/api';
import type {
  AdminActionLog,
  AdminStats,
  AreaItem,
  EnrichedPayment,
  EnrichedRequest,
  EnrichedReview,
  Lang,
  PublicUser,
  RequestStatus,
  ServiceItem,
  SmsLogRecord,
  WorkerApprovalStatus,
} from '../types';
import {
  AdminCloudSaveBar,
  AdminOverviewDesk,
  AdminOverviewSkeleton,
  type CloudSaveBarProps,
} from './AdminOverviewDesk';
import { AdminTopBar } from './AdminTopBar';
import { IssuePhotoViewer } from './IssuePhotoViewer';

interface AdminPanelProps {
  lang: Lang;
  adminUser?: PublicUser | null;
  cloudHydrationVersion?: number;
  onToggleLang?: (next: Lang) => void;
  onNavigate?: (route: string) => void;
  onLogout?: () => void;
  onCatalogChanged: () => void;
  onFlash: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface AdminOverviewPayload {
  stats: AdminStats;
  workers: PublicUser[];
  users: PublicUser[];
  requests: EnrichedRequest[];
  payments: EnrichedPayment[];
  reviews: EnrichedReview[];
  services: ServiceItem[];
  areas: AreaItem[];
  smsLogs: SmsLogRecord[];
  adminLogs: AdminActionLog[];
  companyPaymentNumber: string;
}

type AdminSection =
  | 'overview'
  | 'requests'
  | 'assign'
  | 'verification'
  | 'payments'
  | 'users'
  | 'reviews'
  | 'catalog'
  | 'security';

const INCOMING_REQUEST_STATUSES: RequestStatus[] = ['Pending', 'Priced'];

function getNextStepInfo(req: EnrichedRequest): {
  owner: string;
  detail: string;
  toneClass: string;
} {
  switch (req.status) {
    case 'Pending':
      return {
        owner: 'Next: Admin',
        detail: 'Set the final BDT price or reject this request with a reason.',
        toneClass: 'bg-amber-50/70 border-amber-200 text-[#92400E]',
      };
    case 'Priced':
      return {
        owner: 'Next: Customer',
        detail: 'Waiting for customer to accept or reject the final price.',
        toneClass: 'bg-sky-50/70 border-sky-200 text-[#075985]',
      };
    case 'Confirmed':
      return {
        owner: 'Next: Admin',
        detail:
          'Customer accepted the price. Select and assign your preferred technician.',
        toneClass: 'bg-teal-50/70 border-teal-200 text-[#115E59]',
      };
    case 'Assigned':
      return {
        owner: 'Next: Technician',
        detail:
          'Waiting for assigned technician to turn on In Progress from their Worker Panel.',
        toneClass: 'bg-indigo-50/70 border-indigo-200 text-[#3730A3]',
      };
    case 'In Progress':
      return {
        owner: 'Next: Dual Completion',
        detail: `Technician: ${
          req.workerCompleted ? 'Completed ✓' : 'Pending'
        } · Customer: ${
          req.customerCompleted ? 'Completed ✓' : 'Pending'
        } — Counts as Completed (Unpaid) once both confirm.`,
        toneClass: 'bg-amber-50/70 border-amber-200 text-[#92400E]',
      };
    case 'Completed':
      if (req.payment && req.payment.status !== 'Paid') {
        return {
          owner: 'Next: Admin (Payment Submitted)',
          detail: `Customer submitted ${req.payment.method} (TrxID: ${req.payment.trxId}). Verify and mark Paid.`,
          toneClass: 'bg-teal-50/70 border-teal-200 text-[#115E59]',
        };
      }
      return {
        owner: 'Next: Customer Payment (Completed — Unpaid)',
        detail:
          'Both confirmed work finished. Waiting for customer payment, or mark Cash Paid once received.',
        toneClass: 'bg-slate-50 border-slate-200 text-[#0F2544]',
      };
    case 'Paid':
      return {
        owner: 'Paid & Finished',
        detail:
          'Payment confirmed and counted in revenue. Customer can submit a 1–5 star rating.',
        toneClass: 'bg-emerald-50/70 border-emerald-200 text-[#065F46]',
      };
    case 'Rejected':
    case 'Cancelled':
    default:
      return {
        owner: 'Closed',
        detail: 'Request is closed (rejected or cancelled) with no further actions.',
        toneClass: 'bg-slate-100 border-slate-200 text-slate-600',
      };
  }
}

export function AdminPanel({
  lang,
  adminUser = null,
  cloudHydrationVersion = 0,
  onToggleLang,
  onNavigate,
  onLogout,
  onCatalogChanged,
  onFlash,
}: AdminPanelProps) {
  const {
    firebaseUser,
    isCloudAdmin,
    syncStatus,
    lastSyncedAt,
    syncError,
    connectGoogleCloud,
    pushAdminCloudBackup,
    hydrateAdminCloud,
  } = useFirebaseCloud();
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [data, setData] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters for Requests, Workers, & Users
  const [filterStatus, setFilterStatus] = useState('');
  const [filterArea, setFilterArea] = useState('');
  const [filterService, setFilterService] = useState('');
  const [requestSearch, setRequestSearch] = useState('');
  const [workerStatusFilter, setWorkerStatusFilter] = useState<
    'all' | WorkerApprovalStatus
  >('all');
  const [userSearch, setUserSearch] = useState('');
  const [userImgFailed, setUserImgFailed] = useState<Record<string, boolean>>(
    {}
  );
  const [assignTab, setAssignTab] = useState<'confirmed' | 'assigned'>(
    'confirmed'
  );

  // Inline request pricing / rejection / assignment inputs keyed by request id
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({});
  const [rejectInputs, setRejectInputs] = useState<Record<string, string>>({});
  const [assignInputs, setAssignInputs] = useState<Record<string, string>>({});
  const [reqInlineErrors, setReqInlineErrors] = useState<Record<string, string>>(
    {}
  );

  // Private NID + Profile Photo side-by-side verification modal state
  const [nidPreviewWorker, setNidPreviewWorker] = useState<PublicUser | null>(
    null
  );
  const [nidBlobUrl, setNidBlobUrl] = useState<string | null>(null);
  const [nidLoading, setNidLoading] = useState(false);
  const [nidLoadError, setNidLoadError] = useState<string | null>(null);
  const [profileImgFailed, setProfileImgFailed] = useState(false);

  // Selective Admin Data Reset state
  const [resetSelection, setResetSelection] = useState({
    clearRequests: true,
    clearPayments: true,
    clearReviews: true,
    clearWorkers: false,
    clearCustomers: false,
    clearLogs: true,
    restoreDefaultCatalog: false,
  });
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // Mutation guards & inline delete confirmation
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(
    null
  );

  // Catalog forms & inline edit states
  const [newSvcEn, setNewSvcEn] = useState('');
  const [newSvcBn, setNewSvcBn] = useState('');
  const [editingSvcId, setEditingSvcId] = useState<string | null>(null);
  const [editSvcEn, setEditSvcEn] = useState('');
  const [editSvcBn, setEditSvcBn] = useState('');

  const [newAreaEn, setNewAreaEn] = useState('');
  const [newAreaBn, setNewAreaBn] = useState('');
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [editAreaEn, setEditAreaEn] = useState('');
  const [editAreaBn, setEditAreaBn] = useState('');

  const [paymentNumberInput, setPaymentNumberInput] = useState('');
  const [paymentNumberSaved, setPaymentNumberSaved] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Admin Secret PIN / Password update state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [savingPin, setSavingPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSuccess, setPinSuccess] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await apiRequest<AdminOverviewPayload>('/api/admin/overview');
        setData(res);
        setPaymentNumberInput(res.companyPaymentNumber);
      } catch (err) {
        onFlash(
          'error',
          err instanceof Error ? err.message : 'Failed to load admin console.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onFlash]
  );

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (cloudHydrationVersion > 0) {
      loadOverview(true);
    }
  }, [cloudHydrationVersion, loadOverview]);

  const syncAfterMutation = useCallback(() => {
    if (isCloudAdmin) {
      void pushAdminCloudBackup();
    }
  }, [isCloudAdmin, pushAdminCloudBackup]);

  const handleConnectCloudSave = async () => {
    const signed = await connectGoogleCloud();
    if (!signed) return;
    if (signed.email?.toLowerCase() !== 'mojahidul3474@gmail.com') {
      onFlash(
        'info',
        `Signed in as ${signed.email}. Full Admin cloud backup requires the owner Google account.`
      );
      return;
    }
    const mode = await hydrateAdminCloud();
    await loadOverview(true);
    onCatalogChanged();
    onFlash(
      'success',
      mode === 'hydrated'
        ? 'Connected to Firebase Firestore and restored all saved cloud records.'
        : 'Connected to Firebase Firestore! All current reviews, requests, workers, and settings are now saved permanently.'
    );
  };

  const handleManualCloudBackup = async () => {
    const ok = await pushAdminCloudBackup();
    if (ok) {
      onFlash(
        'success',
        'All changes (reviews, requests, workers, payments, and catalog) saved permanently to Firebase Firestore.'
      );
    } else if (syncError) {
      onFlash('error', syncError);
    }
  };

  const handleManualCloudRestore = async () => {
    const mode = await hydrateAdminCloud();
    if (mode) {
      await loadOverview(true);
      onCatalogChanged();
      onFlash(
        'success',
        'Synchronized with Firebase Firestore — all permanently saved records are up to date.'
      );
    }
  };

  const handleExecuteReset = async () => {
    if (resetting) return;
    if (resetConfirmText.trim() !== 'RESET') {
      setResetError('Please type RESET in capital letters to confirm.');
      return;
    }
    const anySelected = Object.values(resetSelection).some(Boolean);
    if (!anySelected) {
      setResetError('Select at least one category to clear.');
      return;
    }

    setResetting(true);
    setResetError(null);
    try {
      await apiRequest('/api/admin/reset', {
        method: 'POST',
        body: {
          confirmText: resetConfirmText.trim(),
          ...resetSelection,
        },
      });

      let cloudCleared = false;
      if (isCloudAdmin) {
        cloudCleared = await pushAdminCloudBackup();
      }

      await loadOverview(true);
      onCatalogChanged();
      setResetModalOpen(false);
      setResetConfirmText('');
      onFlash(
        'success',
        cloudCleared
          ? 'Selected data has been permanently cleared from both the server and Firebase Cloud.'
          : 'Selected data cleared from the server. Connect Google Cloud Save if you also need to clear saved Firebase Cloud records.'
      );
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Failed to reset selected data.'
      );
    } finally {
      setResetting(false);
    }
  };

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setProfileImgFailed(false);
    if (!nidPreviewWorker?.nidPhotoUrl) {
      setNidBlobUrl(null);
      setNidLoadError(null);
      setNidLoading(false);
      return;
    }
    setNidLoading(true);
    setNidLoadError(null);
    setNidBlobUrl(null);
    fetchAuthorizedBlobUrl(nidPreviewWorker.nidPhotoUrl)
      .then((blobUrl) => {
        if (!active) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        createdUrl = blobUrl;
        setNidBlobUrl(blobUrl);
      })
      .catch(() => {
        if (active) {
          setNidLoadError('Unable to load private NID image.');
        }
      })
      .finally(() => {
        if (active) setNidLoading(false);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [nidPreviewWorker]);

  // Requests & Dispatch strictly shows incoming customer requests awaiting price or customer acceptance
  const filteredRequests = useMemo(() => {
    if (!data) return [];
    const q = requestSearch.trim().toLowerCase();
    return data.requests.filter((r) => {
      if (r.status !== 'Pending' && r.status !== 'Priced') return false;
      if (filterStatus && r.status !== filterStatus) return false;
      if (filterArea && r.areaId !== filterArea) return false;
      if (filterService && r.serviceId !== filterService) return false;
      if (q) {
        const hay =
          `${r.id} ${r.customerName} ${r.customerPhone} ${r.serviceNameEn} ${r.areaNameEn} ${r.problem} ${r.address}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, filterStatus, filterArea, filterService, requestSearch]);

  const filteredWorkers = useMemo(() => {
    if (!data) return [];
    return data.workers
      .filter((w) =>
        workerStatusFilter === 'all'
          ? true
          : w.approvalStatus === workerStatusFilter
      )
      .slice()
      .sort((a, b) => {
        const rank = (s?: string) => (s === 'pending' ? 0 : s === 'approved' ? 1 : 2);
        return rank(a.approvalStatus) - rank(b.approvalStatus);
      });
  }, [data, workerStatusFilter]);

  const segmentedUsers = useMemo(() => {
    if (!data) {
      return {
        customers: [] as PublicUser[],
        workers: [] as PublicUser[],
        blocked: [] as PublicUser[],
      };
    }
    const q = userSearch.trim().toLowerCase();
    const matchesSearch = (u: PublicUser) => {
      if (!q) return true;
      const skillText = (u.skills || [])
        .map((sid) => {
          const svc = data.services.find((s) => s.id === sid);
          return svc ? `${svc.nameEn} ${svc.nameBn}` : sid;
        })
        .join(' ');
      const hay =
        `${u.name} ${u.phone} ${u.role} ${u.address} ${u.areaNameEn ?? ''} ${u.areaNameBn ?? ''} ${u.workHistory ?? ''} ${skillText}`.toLowerCase();
      return hay.includes(q);
    };

    const matched = data.users.filter(matchesSearch);
    return {
      customers: matched.filter((u) => u.role === 'customer' && !u.blocked),
      workers: matched.filter((u) => u.role === 'worker' && !u.blocked),
      blocked: matched.filter((u) => Boolean(u.blocked)),
    };
  }, [data, userSearch]);

  const getEligibleWorkers = (
    serviceId: string,
    preferredAreaId?: string
  ): PublicUser[] => {
    if (!data) return [];
    return data.workers
      .filter(
        (w) =>
          w.approvalStatus === 'approved' &&
          w.available &&
          !w.blocked &&
          w.skills?.includes(serviceId)
      )
      .sort((a, b) => {
        if (preferredAreaId) {
          const aMatch = a.areaId === preferredAreaId ? 1 : 0;
          const bMatch = b.areaId === preferredAreaId ? 1 : 0;
          if (aMatch !== bMatch) return bMatch - aMatch;
        }
        return (b.experienceYears || 0) - (a.experienceYears || 0);
      });
  };

  // ---------------- ACTIONS ----------------
  const handleVerifyWorker = async (
    id: string,
    decision: 'approve' | 'reject'
  ) => {
    setBusyAction(`verify_${id}`);
    try {
      await apiRequest(`/api/admin/workers/${id}/${decision}`, {
        method: 'POST',
      });
      onFlash(
        'success',
        decision === 'approve'
          ? 'Worker NID approved! Approved Workers count updated and technician can now receive jobs.'
          : 'Worker application rejected and counts updated.'
      );
      setNidPreviewWorker(null);
      await loadOverview(true);
      onCatalogChanged();
      syncAfterMutation();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Verification update failed.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleWorkerAvailability = async (id: string) => {
    setBusyAction(`avail_${id}`);
    try {
      await apiRequest(`/api/admin/workers/${id}/toggle-availability`, {
        method: 'POST',
      });
      onFlash('info', 'Technician availability updated.');
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not toggle availability.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetPrice = async (reqId: string, existingPrice?: number) => {
    setReqInlineErrors((prev) => ({ ...prev, [reqId]: '' }));
    const raw =
      priceInputs[reqId] !== undefined
        ? priceInputs[reqId]
        : existingPrice
        ? String(existingPrice)
        : '';
    const price = Number(raw);
    if (!price || price <= 0) {
      setReqInlineErrors((prev) => ({
        ...prev,
        [reqId]: 'Enter a valid final price in BDT (e.g. 1200).',
      }));
      return;
    }
    setBusyAction(`price_${reqId}`);
    try {
      await apiRequest(`/api/admin/requests/${reqId}/price`, {
        method: 'POST',
        body: { price },
      });
      onFlash(
        'success',
        existingPrice
          ? `Final price updated to ${formatBDT(price)}.`
          : `Final price (${formatBDT(price)}) sent to customer.`
      );
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setReqInlineErrors((prev) => ({
        ...prev,
        [reqId]: err instanceof Error ? err.message : 'Could not set price.',
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRejectRequest = async (reqId: string) => {
    setReqInlineErrors((prev) => ({ ...prev, [reqId]: '' }));
    const reason = (rejectInputs[reqId] || '').trim();
    if (reason.length < 3) {
      setReqInlineErrors((prev) => ({
        ...prev,
        [reqId]: 'Enter a rejection reason (at least 3 characters) before rejecting.',
      }));
      return;
    }
    setBusyAction(`reject_${reqId}`);
    try {
      await apiRequest(`/api/admin/requests/${reqId}/reject`, {
        method: 'POST',
        body: { reason },
      });
      onFlash('info', 'Request rejected with reason.');
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setReqInlineErrors((prev) => ({
        ...prev,
        [reqId]: err instanceof Error ? err.message : 'Could not reject request.',
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignWorker = async (
    reqId: string,
    isReassign = false
  ) => {
    setReqInlineErrors((prev) => ({ ...prev, [reqId]: '' }));
    const workerId = (assignInputs[reqId] || '').trim();
    if (!workerId) {
      setReqInlineErrors((prev) => ({
        ...prev,
        [reqId]: isReassign
          ? 'Please choose a different technician from the dropdown to reassign.'
          : 'Please choose a technician from the dropdown before assigning.',
      }));
      return;
    }
    setBusyAction(`assign_${reqId}`);
    try {
      const res = await apiRequest<{ smsLog: SmsLogRecord }>(
        `/api/admin/requests/${reqId}/assign`,
        { method: 'POST', body: { workerId } }
      );
      setAssignInputs((prev) => {
        const next = { ...prev };
        delete next[reqId];
        return next;
      });
      onFlash(
        'success',
        `${isReassign ? 'Technician reassigned' : 'Technician assigned'}! Dispatch SMS logged for ${res.smsLog.phone}.`
      );
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setReqInlineErrors((prev) => ({
        ...prev,
        [reqId]: err instanceof Error ? err.message : 'Could not assign worker.',
      }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmPayment = async (payId: string) => {
    setBusyAction(`pay_${payId}`);
    try {
      await apiRequest(`/api/admin/payments/${payId}/confirm`, {
        method: 'POST',
      });
      onFlash(
        'success',
        'Payment confirmed! Job marked Paid and revenue counters updated.'
      );
      await loadOverview(true);
      onCatalogChanged();
      syncAfterMutation();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not confirm payment.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleBlock = async (userId: string) => {
    setBusyAction(`block_${userId}`);
    try {
      await apiRequest(`/api/admin/users/${userId}/toggle-block`, {
        method: 'POST',
      });
      onFlash('info', 'User access status and active counts updated.');
      await loadOverview(true);
      onCatalogChanged();
      syncAfterMutation();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not update user.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    setBusyAction(`del_${userId}`);
    try {
      await apiRequest(`/api/admin/users/${userId}`, { method: 'DELETE' });
      setConfirmDeleteUserId(null);
      onFlash('info', 'User account deleted and live counts updated.');
      await loadOverview(true);
      onCatalogChanged();
      syncAfterMutation();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not delete user.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddService = async (e: FormEvent) => {
    e.preventDefault();
    setCatalogError(null);
    if (newSvcEn.trim().length < 2) {
      setCatalogError('Enter a service name in English.');
      return;
    }
    try {
      await apiRequest('/api/admin/services', {
        method: 'POST',
        body: { nameEn: newSvcEn.trim(), nameBn: newSvcBn.trim() },
      });
      setNewSvcEn('');
      setNewSvcBn('');
      onFlash('success', 'Service added and saved.');
      onCatalogChanged();
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Could not add service.'
      );
    }
  };

  const handleSaveServiceEdit = async (id: string) => {
    setCatalogError(null);
    if (editSvcEn.trim().length < 2) {
      setCatalogError('Service English name must be at least 2 characters.');
      return;
    }
    try {
      await apiRequest(`/api/admin/services/${id}`, {
        method: 'PUT',
        body: { nameEn: editSvcEn.trim(), nameBn: editSvcBn.trim() },
      });
      setEditingSvcId(null);
      onFlash('success', 'Service updated.');
      onCatalogChanged();
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Could not update service.'
      );
    }
  };

  const handleDeleteService = async (id: string) => {
    setCatalogError(null);
    try {
      await apiRequest(`/api/admin/services/${id}`, { method: 'DELETE' });
      onFlash('info', 'Service removed.');
      onCatalogChanged();
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Could not remove service.'
      );
    }
  };

  const handleAddArea = async (e: FormEvent) => {
    e.preventDefault();
    setCatalogError(null);
    if (newAreaEn.trim().length < 2) {
      setCatalogError('Enter a Sylhet thana or area name in English.');
      return;
    }
    try {
      await apiRequest('/api/admin/areas', {
        method: 'POST',
        body: { nameEn: newAreaEn.trim(), nameBn: newAreaBn.trim() },
      });
      setNewAreaEn('');
      setNewAreaBn('');
      onFlash('success', 'Sylhet area added and saved.');
      onCatalogChanged();
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Could not add area.'
      );
    }
  };

  const handleSaveAreaEdit = async (id: string) => {
    setCatalogError(null);
    if (editAreaEn.trim().length < 2) {
      setCatalogError('Area English name must be at least 2 characters.');
      return;
    }
    try {
      await apiRequest(`/api/admin/areas/${id}`, {
        method: 'PUT',
        body: { nameEn: editAreaEn.trim(), nameBn: editAreaBn.trim() },
      });
      setEditingAreaId(null);
      onFlash('success', 'Sylhet area updated.');
      onCatalogChanged();
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Could not update area.'
      );
    }
  };

  const handleDeleteArea = async (id: string) => {
    setCatalogError(null);
    try {
      await apiRequest(`/api/admin/areas/${id}`, { method: 'DELETE' });
      onFlash('info', 'Area removed.');
      onCatalogChanged();
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Could not remove area.'
      );
    }
  };

  const handleSavePaymentNumber = async (e: FormEvent) => {
    e.preventDefault();
    setCatalogError(null);
    setPaymentNumberSaved(false);
    const cleaned = paymentNumberInput.trim();
    if (!/^[\d+\-\s]{7,20}$/.test(cleaned)) {
      setCatalogError(
        'Enter a valid bKash/Nagad number (digits/dashes, e.g. 01700-112233).'
      );
      return;
    }
    setBusyAction('save_pay_num');
    try {
      await apiRequest('/api/admin/settings/payment-number', {
        method: 'PUT',
        body: { companyPaymentNumber: cleaned },
      });
      setPaymentNumberSaved(true);
      onFlash('success', `Company bKash/Nagad number updated to ${cleaned}.`);
      onCatalogChanged();
      await loadOverview(true);
      syncAfterMutation();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Could not update payment number.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangeAdminPin = async (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    setPinSuccess(null);
    if (!currentPin) {
      setPinError('Enter your current Admin Secret PIN or password.');
      return;
    }
    if (newPin.length < 4) {
      setPinError('New Secret PIN / password must be at least 4 characters.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('Confirmation does not match the new Secret PIN.');
      return;
    }
    setSavingPin(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: currentPin, newPassword: newPin },
      });
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setPinSuccess(
        'Admin Secret PIN updated and saved securely. Use it next time you sign in.'
      );
      onCatalogChanged();
    } catch (err) {
      setPinError(
        err instanceof Error ? err.message : 'Could not update Admin Secret PIN.'
      );
    } finally {
      setSavingPin(false);
    }
  };

  type SidebarNavItem = {
    id: AdminSection;
    label: string;
    count?: number;
    urgent?: boolean;
  };

  const overviewNavItem: SidebarNavItem = {
    id: 'overview',
    label: t(lang, 'adminOverviewTab'),
  };

  const operationsNavItems: SidebarNavItem[] = [
    {
      id: 'verification',
      label: t(lang, 'adminVerificationTab'),
      count: data?.stats.pendingWorkers,
      urgent: true,
    },
    {
      id: 'requests',
      label: t(lang, 'adminRequestsTab'),
      count: data?.stats.pendingRequests,
    },
    {
      id: 'assign',
      label: t(lang, 'adminAssignTab'),
      count: data?.stats.confirmedRequests,
      urgent: true,
    },
    {
      id: 'payments',
      label: t(lang, 'adminPaymentsTab'),
      count: data?.stats.awaitingPayments,
    },
  ];

  const manageNavItems: SidebarNavItem[] = [
    {
      id: 'users',
      label: t(lang, 'adminUsersTab'),
      count: data ? data.users.length : 0,
    },
    {
      id: 'reviews',
      label: t(lang, 'adminReviewsTab'),
      count: data?.reviews.length,
    },
    { id: 'catalog', label: t(lang, 'adminCatalogTab') },
    { id: 'security', label: t(lang, 'adminPinResetTab') },
  ];

  const renderSidebarIcon = (id: AdminSection) => {
    const cls = 'w-[17px] h-[17px] shrink-0';
    switch (id) {
      case 'overview':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="3" width="7" height="7" rx="1.5" />
            <rect x="3" y="14" width="7" height="7" rx="1.5" />
            <rect x="14" y="14" width="7" height="7" rx="1.5" />
          </svg>
        );
      case 'requests':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M8 8h8" />
            <path d="M8 12h8" />
            <path d="M8 16h5" />
          </svg>
        );
      case 'assign':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="m16 11 2 2 4-4" />
          </svg>
        );
      case 'verification':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        );
      case 'payments':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M2 10h20" />
            <path d="M6 15h4" />
          </svg>
        );
      case 'users':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        );
      case 'reviews':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        );
      case 'catalog':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
          </svg>
        );
      case 'security':
      default:
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="7.5" cy="15.5" r="5.5" />
            <path d="m21 2-9.6 9.6" />
            <path d="m15.5 7.5 3 3L22 7l-3-3" />
          </svg>
        );
    }
  };

  const renderNavButton = (item: SidebarNavItem) => {
    const active = section === item.id;
    const showBadge = item.count !== undefined && item.count > 0;
    const isRedBadge = showBadge && item.urgent;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setSection(item.id);
          setMobileSidebarOpen(false);
        }}
        aria-current={active ? 'page' : undefined}
        className={`admin-nav-item w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-[12px] text-[13px] cursor-pointer text-left ${
          active
            ? 'admin-nav-item-active bg-[#EAF1FF] text-[#2563EB] font-bold'
            : 'text-[#334155] font-semibold hover:bg-[#F4F7FC] hover:text-[#2563EB]'
        }`}
      >
        <span className="inline-flex items-center gap-2.5 min-w-0">
          <span className={active ? 'text-[#2563EB]' : 'text-[#64748B]'}>
            {renderSidebarIcon(item.id)}
          </span>
          <span className="truncate">{item.label}</span>
        </span>
        {showBadge && (
          <span
            className={`inline-flex items-center justify-center min-w-[22px] h-[20px] px-1.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 ${
              isRedBadge
                ? 'bg-[#E11D48] text-white'
                : active
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#EEF2F7] text-[#475569]'
            }`}
          >
            {item.count}
          </span>
        )}
      </button>
    );
  };

  if (loading && !data) {
    return (
      <div className="admin-corporate-shell min-h-screen bg-[#F1F4F9]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <AdminOverviewSkeleton />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { stats } = data;
  const approvedCount = data.workers.filter(
    (w) => w.approvalStatus === 'approved'
  ).length;
  const pendingWorkerCount = stats.pendingWorkers;
  const rejectedWorkerCount = stats.rejectedWorkers;

  const cloudSaveProps: CloudSaveBarProps = {
    isCloudAdmin,
    syncStatus,
    firebaseEmail: firebaseUser?.email,
    lastSyncedAt,
    onConnectCloud: handleConnectCloudSave,
    onBackupNow: handleManualCloudBackup,
    onSyncFromCloud: handleManualCloudRestore,
    onResetData: () => setSection('security'),
  };

  return (
    <div className="admin-corporate-shell min-h-screen flex bg-[#F1F4F9] text-[#0F172A]">
      {/* Mobile Sidebar Backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/45 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar (248px, white, 1px right border, light shadow) */}
      <aside
        aria-label="Admin navigation"
        className={`fixed inset-y-0 left-0 z-50 w-[248px] shrink-0 bg-white border-r border-[#E2E8F0] shadow-[2px_0_18px_rgba(15,23,42,0.04)] flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Row */}
        <div className="px-5 pt-5 pb-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSection('overview');
              setMobileSidebarOpen(false);
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer group focus:outline-none"
          >
            <span className="w-9 h-9 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
              <img
                src="/brand/servicehub-mark.png"
                alt=""
                aria-hidden="true"
                className="w-9 h-9 object-contain"
                draggable={false}
              />
            </span>
            <span className="text-[18px] font-extrabold tracking-[-0.03em] text-[#0F172A]">
              ServiceHub
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden w-8 h-8 rounded-[10px] inline-flex items-center justify-center text-[#5A667E] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        {/* Sylhet HQ Card */}
        <div className="px-4 pb-4">
          <div className="rounded-[14px] bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-[#5A667E] leading-tight">
              Sylhet HQ
            </div>
            <div className="text-[13px] font-extrabold text-[#0F172A] tracking-[-0.02em] mt-0.5 leading-snug">
              {t(lang, 'adminPanelTitle')}
            </div>
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 pb-6 space-y-5">
          <div>{renderNavButton(overviewNavItem)}</div>

          <div>
            <div className="px-3 mb-2 text-[10.5px] font-extrabold uppercase tracking-[0.09em] text-[#64748B]">
              {t(lang, 'adminNavOperations')}
            </div>
            <div className="space-y-1">
              {operationsNavItems.map(renderNavButton)}
            </div>
          </div>

          <div>
            <div className="px-3 mb-2 text-[10.5px] font-extrabold uppercase tracking-[0.09em] text-[#64748B]">
              {t(lang, 'adminNavManage')}
            </div>
            <div className="space-y-1">
              {manageNavItems.map(renderNavButton)}
            </div>
          </div>
        </nav>
      </aside>

      {/* Main Operations Viewport */}
      <div className="flex-1 min-w-0">
        <div className="max-w-[1192px] mx-auto px-4 sm:px-6 lg:px-7 pb-10">
          {/* Global Top Bar (68px transparent) */}
          <AdminTopBar
            lang={lang}
            stats={stats}
            requests={data.requests}
            workers={data.workers}
            users={data.users}
            adminUser={adminUser}
            onToggleLang={onToggleLang}
            onNavigate={onNavigate}
            onLogout={onLogout}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onOpenRequest={(req) => {
              if (req.status === 'Pending' || req.status === 'Priced') {
                setFilterStatus('');
                setRequestSearch(req.customerName || req.id);
                setSection('requests');
              } else if (req.status === 'Confirmed') {
                setAssignTab('confirmed');
                setSection('assign');
              } else if (req.status === 'Assigned') {
                setAssignTab('assigned');
                setSection('assign');
              } else {
                setSection('payments');
              }
            }}
            onOpenWorker={(w) => {
              setWorkerStatusFilter(w.approvalStatus || 'all');
              setSection('verification');
              setNidPreviewWorker(w);
            }}
            onOpenUser={(q) => {
              setUserSearch(q);
              setSection('users');
            }}
            onNavigatePending={(target) => {
              if (target === 'pending_requests') {
                setFilterStatus('Pending');
                setSection('requests');
              } else if (target === 'assign') {
                setAssignTab('confirmed');
                setSection('assign');
              } else if (target === 'pending_workers') {
                setWorkerStatusFilter('pending');
                setSection('verification');
              } else {
                setSection('payments');
              }
            }}
          />

          {/* Compact Cloud Save Bar on non-overview operational sections */}
          {section !== 'overview' && (
            <div className="mb-5">
              <AdminCloudSaveBar lang={lang} cloudSave={cloudSaveProps} />
            </div>
          )}

          {/* SECTION: OVERVIEW */}
          {section === 'overview' && (
            <AdminOverviewDesk
              lang={lang}
              stats={stats}
              companyPaymentNumber={data.companyPaymentNumber}
              requests={data.requests}
              payments={data.payments}
              workers={data.workers}
              users={data.users}
              services={data.services}
              smsLogs={data.smsLogs}
              adminLogs={data.adminLogs}
              refreshing={refreshing}
              cloudSave={cloudSaveProps}
              onRefresh={() => loadOverview(true)}
              onEditCatalog={() => setSection('catalog')}
              onOpenCustomers={() => {
                setUserSearch('');
                setSection('users');
              }}
              onOpenWorkers={(filter) => {
                setWorkerStatusFilter(filter);
                setSection('verification');
              }}
              onInspectWorker={(w) => {
                setWorkerStatusFilter(w.approvalStatus || 'pending');
                setSection('verification');
                setNidPreviewWorker(w);
              }}
              onOpenRequests={(statusFilter) => {
                if (statusFilter === 'Paid' || statusFilter === 'Completed') {
                  setSection('payments');
                } else if (statusFilter === 'Confirmed') {
                  setAssignTab('confirmed');
                  setSection('assign');
                } else if (
                  statusFilter === 'Assigned' ||
                  statusFilter === '__ACTIVE__'
                ) {
                  setAssignTab('assigned');
                  setSection('assign');
                } else {
                  setFilterStatus(
                    statusFilter === 'Pending' || statusFilter === 'Priced'
                      ? statusFilter
                      : ''
                  );
                  setSection('requests');
                }
              }}
              onOpenAssign={() => {
                setAssignTab('confirmed');
                setSection('assign');
              }}
              onOpenPayments={() => setSection('payments')}
            />
          )}

          {/* SECTION: REQUESTS & DISPATCH (Incoming Customer Requests & Pricing Only) */}
          {section === 'requests' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-[#0F2544]">
                    {t(lang, 'adminRequestsTab')} ({filteredRequests.length})
                  </h1>
                  <p className="text-xs text-slate-500 mt-1">
                    Receive incoming customer requests and set the final BDT price. Once a customer accepts, the job moves automatically to{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setAssignTab('confirmed');
                        setSection('assign');
                      }}
                      className="font-semibold text-[#0D9488] hover:text-[#0F2544] cursor-pointer"
                    >
                      Assign Worker ({stats.confirmedRequests} ready) →
                    </button>
                  </p>
                </div>

                {/* Search + Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={requestSearch}
                      onChange={(e) => setRequestSearch(e.target.value)}
                      placeholder="Search ID, customer, problem..."
                      className="pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg w-52 focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                    />
                  </div>
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">All Incoming (Pending &amp; Priced)</option>
                    {INCOMING_REQUEST_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {statusLabel(lang, st)}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterArea}
                    onChange={(e) => setFilterArea(e.target.value)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">{t(lang, 'filterArea')}</option>
                    {data.areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {areaName(lang, a)}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterService}
                    onChange={(e) => setFilterService(e.target.value)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">{t(lang, 'filterService')}</option>
                    {data.services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {serviceName(lang, s)}
                      </option>
                    ))}
                  </select>

                  {(filterStatus ||
                    filterArea ||
                    filterService ||
                    requestSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterStatus('');
                        setFilterArea('');
                        setFilterService('');
                        setRequestSearch('');
                      }}
                      className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-[#0F2544] cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {filteredRequests.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
                  <p className="text-sm font-semibold text-[#0F2544]">
                    No pending or priced customer requests right now.
                  </p>
                  <p className="text-xs text-slate-500">
                    New customer requests appear here for pricing. Accepted jobs wait inside Assign Worker.
                  </p>
                  {stats.confirmedRequests > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAssignTab('confirmed');
                        setSection('assign');
                      }}
                      className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 bg-[#FACC15] hover:bg-[#EAB308] text-[#0F2544] text-xs font-bold rounded-lg cursor-pointer"
                    >
                      Go to Assign Worker ({stats.confirmedRequests} accepted)
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredRequests.map((req) => {
                    const nextStep = getNextStepInfo(req);

                    return (
                      <article
                        key={req.id}
                        className="bg-white border border-slate-200 rounded-xl p-5"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                              <span className="font-mono">#{req.id}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-bold ${statusColorClass(req.status)}`}
                              >
                                {statusLabel(lang, req.status)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {lang === 'bn' ? req.areaNameBn : req.areaNameEn}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">
                                {req.preferredDateTime}
                              </span>
                            </div>

                            <h3 className="mt-1.5 text-base font-bold text-[#0F2544]">
                              {lang === 'bn'
                                ? req.serviceNameBn
                                : req.serviceNameEn}
                            </h3>
                            <p className="mt-1 text-sm text-slate-700">
                              {req.problem}
                            </p>
                            <IssuePhotoViewer
                              photoUrl={req.issuePhotoUrl}
                              lang={lang}
                              caption={`${req.customerName || 'Customer'} · ${
                                lang === 'bn'
                                  ? req.serviceNameBn
                                  : req.serviceNameEn
                              }`}
                              compact
                            />
                            <div className="mt-2 text-xs text-slate-600">
                              <span className="font-semibold text-[#0F2544]">
                                {req.customerName}
                              </span>{' '}
                              (<span className="font-mono">{req.customerPhone}</span>)
                              — {req.address}
                            </div>
                          </div>

                          <div className="lg:text-right shrink-0">
                            <div className="text-xs text-slate-500">
                              Final Price
                            </div>
                            <div className="font-mono tabular-nums text-lg font-bold text-[#0F2544]">
                              {req.price > 0 ? formatBDT(req.price) : 'Unpriced'}
                            </div>
                          </div>
                        </div>

                        {/* Live Next-Step Guide Banner */}
                        <div
                          className={`mt-3 px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center gap-x-2 gap-y-1 ${nextStep.toneClass}`}
                        >
                          <span className="font-bold whitespace-nowrap">
                            {nextStep.owner}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{nextStep.detail}</span>
                        </div>

                        {reqInlineErrors[req.id] && (
                          <div
                            role="alert"
                            className="mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-xs font-medium flex items-center gap-2"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
                            <span>{reqInlineErrors[req.id]}</span>
                          </div>
                        )}

                        {/* Pending OR Priced — Set/Update Price or Reject */}
                        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={1}
                              placeholder={
                                req.status === 'Priced'
                                  ? `New price (current ${req.price} BDT)`
                                  : 'Final price (BDT)'
                              }
                              value={
                                priceInputs[req.id] ??
                                (req.price > 0 ? String(req.price) : '')
                              }
                              onChange={(e) =>
                                setPriceInputs((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              className="flex-1 px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                            />
                            <button
                              type="button"
                              disabled={busyAction === `price_${req.id}`}
                              onClick={() =>
                                handleSetPrice(
                                  req.id,
                                  req.status === 'Priced' ? req.price : undefined
                                )
                              }
                              className="px-4 py-2 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              {req.status === 'Priced'
                                ? 'Update Price'
                                : t(lang, 'setFinalPriceBtn')}
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              placeholder="Rejection reason..."
                              value={rejectInputs[req.id] || ''}
                              onChange={(e) =>
                                setRejectInputs((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                            />
                            <button
                              type="button"
                              disabled={busyAction === `reject_${req.id}`}
                              onClick={() => handleRejectRequest(req.id)}
                              className="px-4 py-2 bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              {t(lang, 'rejectReqBtn')}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SECTION: ASSIGN WORKER (Dedicated Queue for Customer-Accepted Jobs + Reassignment) */}
          {section === 'assign' && (() => {
            const confirmedJobs = data.requests.filter(
              (r) => r.status === 'Confirmed'
            );
            const assignedJobs = data.requests.filter(
              (r) => r.status === 'Assigned'
            );
            const visibleJobs =
              assignTab === 'confirmed' ? confirmedJobs : assignedJobs;

            return (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold text-[#0F2544]">
                      Assign Worker
                    </h1>
                    <p className="text-sm text-slate-600 mt-1">
                      When a customer accepts your final price, their job appears
                      here immediately so you can select and dispatch your
                      preferred technician.
                    </p>
                  </div>

                  <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start">
                    <button
                      type="button"
                      onClick={() => setAssignTab('confirmed')}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        assignTab === 'confirmed'
                          ? 'bg-white text-[#0F2544] shadow-2xs'
                          : 'text-slate-600 hover:text-[#0F2544]'
                      }`}
                    >
                      Ready to Assign ({confirmedJobs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssignTab('assigned')}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        assignTab === 'assigned'
                          ? 'bg-white text-[#0F2544] shadow-2xs'
                          : 'text-slate-600 hover:text-[#0F2544]'
                      }`}
                    >
                      Assigned / Reassign ({assignedJobs.length})
                    </button>
                  </div>
                </div>

                {visibleJobs.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                    <p className="text-base font-semibold text-[#0F2544]">
                      {assignTab === 'confirmed'
                        ? 'No customer-confirmed jobs are waiting for assignment right now.'
                        : 'No assigned jobs awaiting work start right now.'}
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      {assignTab === 'confirmed'
                        ? 'Once a customer accepts a quoted price, their request will show up right here.'
                        : 'Jobs you assign will appear here until the technician marks them In Progress.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {visibleJobs.map((req) => {
                      const isReassignMode = req.status === 'Assigned';
                      const eligibleWorkers = getEligibleWorkers(
                        req.serviceId,
                        req.areaId
                      );
                      const assignableWorkers = isReassignMode
                        ? eligibleWorkers.filter((w) => w.id !== req.workerId)
                        : eligibleWorkers;
                      const rawSelected = assignInputs[req.id] || '';
                      const selectedWorker = assignableWorkers.some(
                        (w) => w.id === rawSelected
                      )
                        ? rawSelected
                        : '';
                      const chosenWorkerObj = assignableWorkers.find(
                        (w) => w.id === selectedWorker
                      );
                      const nextStep = getNextStepInfo(req);

                      return (
                        <article
                          key={req.id}
                          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
                        >
                          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                                <span className="font-mono">#{req.id}</span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`font-bold ${statusColorClass(req.status)}`}
                                >
                                  {req.status === 'Confirmed'
                                    ? 'Price Accepted by Customer'
                                    : statusLabel(lang, req.status)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#0F2544]">
                                  {lang === 'bn' ? req.areaNameBn : req.areaNameEn}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">
                                  {req.preferredDateTime}
                                </span>
                              </div>

                              <h2 className="mt-1.5 text-lg font-bold text-[#0F2544]">
                                {lang === 'bn'
                                  ? req.serviceNameBn
                                  : req.serviceNameEn}
                              </h2>
                              <p className="mt-1 text-sm text-slate-700">
                                {req.problem}
                              </p>
                              <IssuePhotoViewer
                                photoUrl={req.issuePhotoUrl}
                                lang={lang}
                                caption={`${req.customerName || 'Customer'} · ${
                                  lang === 'bn'
                                    ? req.serviceNameBn
                                    : req.serviceNameEn
                                }`}
                                compact
                              />
                              <div className="mt-2 text-xs text-slate-600">
                                Customer:{' '}
                                <span className="font-semibold text-[#0F2544]">
                                  {req.customerName}
                                </span>{' '}
                                (
                                <span className="font-mono">
                                  {req.customerPhone}
                                </span>
                                ) — {req.address}
                              </div>

                              {isReassignMode && req.workerName && (
                                <div className="mt-2 text-xs font-semibold text-[#0D9488]">
                                  Currently Assigned: {req.workerName} (
                                  <span className="font-mono">
                                    {req.workerPhone}
                                  </span>
                                  )
                                </div>
                              )}
                            </div>

                            <div className="lg:text-right shrink-0">
                              <div className="text-xs text-slate-500">
                                Accepted Final Price
                              </div>
                              <div className="font-mono tabular-nums text-xl font-bold text-[#0F2544]">
                                {formatBDT(req.price)}
                              </div>
                            </div>
                          </div>

                          <div
                            className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center gap-x-2 gap-y-1 ${nextStep.toneClass}`}
                          >
                            <span className="font-bold whitespace-nowrap">
                              {nextStep.owner}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{nextStep.detail}</span>
                          </div>

                          {reqInlineErrors[req.id] && (
                            <div
                              role="alert"
                              className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-xs font-medium flex items-center gap-2"
                            >
                              <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
                              <span>{reqInlineErrors[req.id]}</span>
                            </div>
                          )}

                          {/* Selectable Technician Picker */}
                          <div className="pt-4 border-t border-slate-100 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#0F2544]">
                                {isReassignMode
                                  ? `Choose a different technician to reassign (${assignableWorkers.length} available)`
                                  : `Choose your preferred technician (${assignableWorkers.length} matching skill)`}
                              </span>
                              <button
                                type="button"
                                onClick={() => setSection('verification')}
                                className="text-xs font-semibold text-[#0D9488] hover:text-[#0F2544] cursor-pointer"
                              >
                                Manage technician availability / approvals →
                              </button>
                            </div>

                            {assignableWorkers.length === 0 ? (
                              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-[#92400E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <span>
                                  {isReassignMode
                                    ? 'No other approved & available technician matches this service skill right now.'
                                    : 'No approved & available technician currently matches this service skill. Approve a pending applicant or mark a technician Available.'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setSection('verification')}
                                  className="px-3 py-1.5 bg-white border border-amber-300 text-[#0F2544] font-semibold rounded-md whitespace-nowrap cursor-pointer"
                                >
                                  Open Worker Verification
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  {assignableWorkers.map((w) => {
                                    const isChosen = selectedWorker === w.id;
                                    const sameArea = w.areaId === req.areaId;
                                    const areaText =
                                      lang === 'bn'
                                        ? w.areaNameBn || 'Sylhet'
                                        : w.areaNameEn || 'Sylhet';
                                    return (
                                      <button
                                        key={w.id}
                                        type="button"
                                        onClick={() => {
                                          setReqInlineErrors((prev) => ({
                                            ...prev,
                                            [req.id]: '',
                                          }));
                                          setAssignInputs((prev) => ({
                                            ...prev,
                                            [req.id]: w.id,
                                          }));
                                        }}
                                        className={`text-left p-3.5 rounded-xl border transition-all flex items-center gap-3 cursor-pointer ${
                                          isChosen
                                            ? 'border-[#0D9488] bg-teal-50/70 ring-1 ring-[#0D9488]'
                                            : 'border-slate-200 bg-[#F8FAFC] hover:border-[#0D9488]/60 hover:bg-white'
                                        }`}
                                      >
                                        {w.profilePhotoUrl ? (
                                          <img
                                            src={w.profilePhotoUrl}
                                            alt={w.name}
                                            referrerPolicy="no-referrer"
                                            className="w-12 h-12 aspect-square rounded-lg object-cover border border-slate-200 shrink-0"
                                          />
                                        ) : (
                                          <div className="w-12 h-12 aspect-square rounded-lg bg-white border border-slate-200 flex items-center justify-center font-bold text-[#0F2544] shrink-0">
                                            {w.name.slice(0, 1).toUpperCase()}
                                          </div>
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-sm font-bold text-[#0F2544] truncate">
                                              {w.name}
                                            </span>
                                            {isChosen && (
                                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0D9488] shrink-0">
                                                <Check className="w-3.5 h-3.5" />
                                                Selected
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-xs font-mono text-slate-600 mt-0.5">
                                            {w.phone}
                                          </div>
                                          <div className="text-[11px] text-slate-600 mt-0.5">
                                            {areaText} · {w.experienceYears ?? 0}{' '}
                                            yrs exp
                                            {sameArea && (
                                              <span className="ml-1.5 font-semibold text-[#0D9488]">
                                                · Same Area
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>

                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                                  <div className="text-xs text-slate-600">
                                    {chosenWorkerObj ? (
                                      <span>
                                        Ready to dispatch:{' '}
                                        <strong className="text-[#0F2544]">
                                          {chosenWorkerObj.name}
                                        </strong>{' '}
                                        (
                                        <span className="font-mono">
                                          {chosenWorkerObj.phone}
                                        </span>
                                        )
                                      </span>
                                    ) : (
                                      <span>
                                        Click a technician card above to select
                                        who you want to assign.
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={
                                      !selectedWorker ||
                                      busyAction === `assign_${req.id}`
                                    }
                                    onClick={() =>
                                      handleAssignWorker(req.id, isReassignMode)
                                    }
                                    className="px-5 py-2.5 bg-[#FACC15] hover:bg-[#EAB308] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-[#0F2544] text-xs font-bold rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                                  >
                                    {busyAction === `assign_${req.id}`
                                      ? isReassignMode
                                        ? 'Reassigning...'
                                        : 'Assigning...'
                                      : isReassignMode
                                      ? 'Reassign Selected Worker'
                                      : 'Assign Selected Worker'}
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* SECTION: WORKER NID VERIFICATION */}
          {section === 'verification' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-[#0F2544]">
                    {t(lang, 'adminVerificationTab')}
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Approved active technicians:{' '}
                    <span className="font-mono font-bold text-[#0D9488]">
                      {stats.workers}
                    </span>{' '}
                    · Available:{' '}
                    <span className="font-mono font-bold text-[#0F2544]">
                      {stats.availableWorkers}
                    </span>{' '}
                    · Pending:{' '}
                    <span className="font-mono font-bold text-[#B45309]">
                      {pendingWorkerCount}
                    </span>
                  </p>
                </div>

                {/* Status Filter Bar */}
                <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start">
                  {(
                    [
                      { id: 'all', label: `All (${data.workers.length})` },
                      { id: 'pending', label: `Pending (${pendingWorkerCount})` },
                      { id: 'approved', label: `Approved (${approvedCount})` },
                      { id: 'rejected', label: `Rejected (${rejectedWorkerCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWorkerStatusFilter(tab.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        workerStatusFilter === tab.id
                          ? 'bg-white text-[#0F2544] shadow-2xs'
                          : 'text-slate-600 hover:text-[#0F2544]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredWorkers.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
                  No technicians in this approval state.
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredWorkers.map((w) => {
                    const skillNames = (w.skills || [])
                      .map((sid) => {
                        const found = data.services.find((s) => s.id === sid);
                        return found ? serviceName(lang, found) : sid;
                      })
                      .join(', ');
                    return (
                      <article
                        key={w.id}
                        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                      >
                        <div className="flex items-start gap-4 min-w-0">
                          <button
                            type="button"
                            onClick={() => setNidPreviewWorker(w)}
                            title="Inspect Profile Photo & NID Photo side-by-side"
                            className="shrink-0 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488] cursor-pointer group"
                          >
                            {w.profilePhotoUrl ? (
                              <img
                                src={w.profilePhotoUrl}
                                alt={w.name}
                                referrerPolicy="no-referrer"
                                className="w-16 h-16 aspect-square rounded-lg object-cover border border-slate-200 group-hover:border-[#0D9488] transition-colors"
                              />
                            ) : (
                              <div className="w-16 h-16 aspect-square rounded-lg bg-slate-100 border border-slate-200 group-hover:border-[#0D9488] flex items-center justify-center text-sm font-bold text-[#0F2544] transition-colors">
                                {w.name.slice(0, 1).toUpperCase()}
                              </div>
                            )}
                          </button>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                              <span className="font-mono text-slate-600">
                                {w.phone}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-bold ${
                                  w.approvalStatus === 'approved'
                                    ? 'text-[#15803D]'
                                    : w.approvalStatus === 'rejected'
                                    ? 'text-[#B91C1C]'
                                    : 'text-[#B45309]'
                                }`}
                              >
                                {w.approvalStatus?.toUpperCase()}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-semibold ${
                                  w.available
                                    ? 'text-[#0D9488]'
                                    : 'text-slate-500'
                                }`}
                              >
                                {w.available ? 'Available' : 'Busy'}
                              </span>
                              {w.blocked && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-bold text-[#B91C1C]">
                                    BLOCKED
                                  </span>
                                </>
                              )}
                            </div>

                            <h3 className="text-base font-bold text-[#0F2544] mt-1">
                              {w.name}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              Area:{' '}
                              {lang === 'bn' ? w.areaNameBn : w.areaNameEn} ·{' '}
                              {w.experienceYears} yrs exp ·{' '}
                              {w.nidNumber ? (
                                <>
                                  NID:{' '}
                                  <span className="font-mono font-semibold text-[#0F2544]">
                                    {w.nidNumber}
                                  </span>
                                </>
                              ) : (
                                <span className="font-semibold text-[#0D9488]">
                                  NID Photo Submitted
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-[#0D9488] font-medium mt-1">
                              Skills: {skillNames}
                            </p>
                            <p className="text-xs text-slate-600 mt-1">
                              {w.workHistory}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setNidPreviewWorker(w)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 text-[#0F2544] hover:border-[#0D9488] rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#0D9488]" />
                            <span>Verify Photos (Profile &amp; NID)</span>
                          </button>
                          {w.approvalStatus === 'approved' && (
                            <button
                              type="button"
                              disabled={busyAction === `avail_${w.id}`}
                              onClick={() =>
                                handleToggleWorkerAvailability(w.id)
                              }
                              className="px-3.5 py-2 text-xs font-semibold border border-slate-300 text-[#0F2544] hover:border-[#0D9488] disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              {w.available ? 'Mark Busy' : 'Mark Available'}
                            </button>
                          )}
                          {w.approvalStatus !== 'approved' && (
                            <button
                              type="button"
                              disabled={busyAction === `verify_${w.id}`}
                              onClick={() => handleVerifyWorker(w.id, 'approve')}
                              className="px-4 py-2 text-xs font-semibold bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              {t(lang, 'approveNidBtn')}
                            </button>
                          )}
                          {w.approvalStatus !== 'rejected' && (
                            <button
                              type="button"
                              disabled={busyAction === `verify_${w.id}`}
                              onClick={() => handleVerifyWorker(w.id, 'reject')}
                              className="px-3.5 py-2 text-xs font-semibold bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              {t(lang, 'rejectNidBtn')}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SECTION: PAYMENTS */}
          {section === 'payments' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-[#0F2544]">
                    {t(lang, 'adminPaymentsTab')}
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Verify bKash, Nagad, or Cash receipts to mark jobs Paid.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div>
                    <span className="text-slate-500">Awaiting: </span>
                    <span className="font-mono font-bold text-[#B45309]">
                      {stats.awaitingPayments}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Paid Jobs: </span>
                    <span className="font-mono font-bold text-[#15803D]">
                      {stats.paidJobs}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Total Collected: </span>
                    <span className="font-mono font-bold text-[#0F2544]">
                      {formatBDT(stats.totalRevenue)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {data.payments.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-600">
                    No payment submissions yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-3 px-4">Request &amp; Service</th>
                          <th className="py-3 px-4">Customer</th>
                          <th className="py-3 px-4">Method &amp; TrxID</th>
                          <th className="py-3 px-4 text-right">Amount</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {data.payments.map((pay) => (
                          <tr key={pay.id} className="hover:bg-slate-50/70">
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-[#0F2544]">
                                {lang === 'bn'
                                  ? pay.serviceNameBn
                                  : pay.serviceNameEn}
                              </div>
                              <div className="font-mono text-xs text-slate-500">
                                #{pay.requestId} ·{' '}
                                {new Date(pay.createdAt).toLocaleDateString()}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-slate-800">
                                {pay.customerName}
                              </div>
                              <div className="font-mono text-xs text-slate-500">
                                {pay.customerPhone}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-[#0F2544]">
                                {pay.method}
                              </div>
                              <div className="font-mono text-xs text-slate-600">
                                Trx: {pay.trxId} · From: {pay.senderNumber}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#0F2544]">
                              {formatBDT(pay.amount)}
                            </td>
                            <td className="py-3.5 px-4">
                              <span
                                className={`text-xs font-bold ${
                                  pay.status === 'Paid'
                                    ? 'text-[#15803D]'
                                    : 'text-[#B45309]'
                                }`}
                              >
                                {pay.status}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {pay.status !== 'Paid' ? (
                                <button
                                  type="button"
                                  disabled={busyAction === `pay_${pay.id}`}
                                  onClick={() => handleConfirmPayment(pay.id)}
                                  className="inline-flex items-center gap-1 px-3.5 py-1.5 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{t(lang, 'confirmPaidBtn')}</span>
                                </button>
                              ) : (
                                <span className="font-mono text-xs text-slate-400">
                                  Confirmed
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION: MANAGE USERS (3 Separate Stacked Box Sections — Read-Only Profiles, Block/Unblock & Delete Only) */}
          {section === 'users' && (() => {
            const totalMatched =
              segmentedUsers.customers.length +
              segmentedUsers.workers.length +
              segmentedUsers.blocked.length;

            const renderUserBox = (u: PublicUser) => {
              const isWorker = u.role === 'worker';
              const skillList = (u.skills || [])
                .map((sid) => {
                  const found = data.services.find((s) => s.id === sid);
                  return found ? serviceName(lang, found) : sid;
                })
                .join(', ');
              const areaLabel = isWorker
                ? (lang === 'bn' ? u.areaNameBn : u.areaNameEn) || 'Sylhet'
                : null;
              const joinedDate = u.createdAt
                ? new Date(u.createdAt).toLocaleDateString()
                : '—';
              const hasPhoto = Boolean(u.profilePhotoUrl && !userImgFailed[u.id]);

              return (
                <article
                  key={u.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
                >
                  <div className="space-y-3.5">
                    {/* Top Identity Row: Photo + Name/Phone + Status */}
                    <div className="flex items-start gap-3.5">
                      {isWorker && u.nidPhotoUrl ? (
                        <button
                          type="button"
                          onClick={() => setNidPreviewWorker(u)}
                          title="View Profile & NID Photo (Read-only)"
                          className="shrink-0 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0D9488] cursor-pointer group"
                        >
                          {hasPhoto ? (
                            <img
                              src={u.profilePhotoUrl}
                              alt={u.name}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setUserImgFailed((prev) => ({
                                  ...prev,
                                  [u.id]: true,
                                }))
                              }
                              className="w-14 h-14 aspect-square rounded-xl object-cover border border-slate-200 group-hover:border-[#0D9488] transition-colors"
                            />
                          ) : (
                            <div className="w-14 h-14 aspect-square rounded-xl bg-[#EAF1FF] border border-slate-200 group-hover:border-[#0D9488] flex items-center justify-center text-base font-extrabold text-[#0F2544] transition-colors">
                              {u.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                        </button>
                      ) : hasPhoto ? (
                        <img
                          src={u.profilePhotoUrl}
                          alt={u.name}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setUserImgFailed((prev) => ({
                              ...prev,
                              [u.id]: true,
                            }))
                          }
                          className="w-14 h-14 aspect-square rounded-xl object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div
                          className={`w-14 h-14 aspect-square rounded-xl border border-slate-200 flex items-center justify-center text-base font-extrabold shrink-0 ${
                            u.blocked
                              ? 'bg-red-50 text-[#B91C1C]'
                              : isWorker
                              ? 'bg-teal-50 text-[#0F766E]'
                              : 'bg-[#EAF1FF] text-[#1E3A8A]'
                          }`}
                        >
                          {u.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-base font-bold text-[#0F2544] truncate">
                            {u.name}
                          </h3>
                          <span
                            className={`text-xs font-bold whitespace-nowrap ${
                              u.blocked ? 'text-[#B91C1C]' : 'text-[#15803D]'
                            }`}
                          >
                            {u.blocked ? 'Blocked' : 'Active'}
                          </span>
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-mono text-slate-700 font-medium">
                            {u.phone}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize font-semibold text-slate-700">
                            {isWorker ? 'Worker' : 'Customer'}
                          </span>
                          {isWorker && u.approvalStatus && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-bold capitalize ${
                                  u.approvalStatus === 'approved'
                                    ? 'text-[#15803D]'
                                    : u.approvalStatus === 'rejected'
                                    ? 'text-[#B91C1C]'
                                    : 'text-[#B45309]'
                                }`}
                              >
                                {u.approvalStatus}
                              </span>
                            </>
                          )}
                          {isWorker && !u.blocked && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-semibold ${
                                  u.available
                                    ? 'text-[#0D9488]'
                                    : 'text-slate-500'
                                }`}
                              >
                                {u.available ? 'Available' : 'Busy'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Structured Read-Only Details Grid */}
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 pt-3 border-t border-slate-100 text-xs">
                      <div className="sm:col-span-2">
                        <dt className="text-[11px] font-semibold text-slate-400">
                          Address
                        </dt>
                        <dd className="text-slate-700 font-medium mt-0.5 leading-relaxed">
                          {u.address || '—'}
                        </dd>
                      </div>

                      {isWorker && (
                        <>
                          <div>
                            <dt className="text-[11px] font-semibold text-slate-400">
                              Sylhet Area
                            </dt>
                            <dd className="text-[#0F2544] font-semibold mt-0.5">
                              {areaLabel}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[11px] font-semibold text-slate-400">
                              Experience &amp; NID
                            </dt>
                            <dd className="text-slate-700 font-medium mt-0.5">
                              <span className="font-mono tabular-nums">
                                {u.experienceYears ?? 0}
                              </span>{' '}
                              yrs ·{' '}
                              {u.nidNumber ? (
                                <span className="font-mono text-[#0F2544]">
                                  {u.nidNumber}
                                </span>
                              ) : u.nidPhotoUrl ? (
                                <span className="text-[#0D9488] font-semibold">
                                  NID Photo Submitted
                                </span>
                              ) : (
                                '—'
                              )}
                            </dd>
                          </div>
                          {skillList && (
                            <div className="sm:col-span-2">
                              <dt className="text-[11px] font-semibold text-slate-400">
                                Skills
                              </dt>
                              <dd className="text-[#0D9488] font-semibold mt-0.5">
                                {skillList}
                              </dd>
                            </div>
                          )}
                          {u.workHistory && (
                            <div className="sm:col-span-2">
                              <dt className="text-[11px] font-semibold text-slate-400">
                                Work History
                              </dt>
                              <dd className="text-slate-600 mt-0.5 leading-relaxed">
                                {u.workHistory}
                              </dd>
                            </div>
                          )}
                        </>
                      )}

                      <div>
                        <dt className="text-[11px] font-semibold text-slate-400">
                          Joined
                        </dt>
                        <dd className="font-mono text-slate-600 mt-0.5">
                          {joinedDate}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-semibold text-slate-400">
                          Account ID
                        </dt>
                        <dd className="font-mono text-slate-600 mt-0.5 truncate">
                          {u.id}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Footer Actions: Block / Unblock & Delete Only (No Profile Editing) */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      {isWorker && u.nidPhotoUrl && (
                        <button
                          type="button"
                          onClick={() => setNidPreviewWorker(u)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 text-[#0F2544] hover:border-[#0D9488] rounded-md cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#0D9488]" />
                          <span>View Photos</span>
                        </button>
                      )}
                    </div>

                    <div className="inline-flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction === `block_${u.id}`}
                        onClick={() => handleToggleBlock(u.id)}
                        className={`px-3 py-1.5 text-xs font-semibold border disabled:opacity-60 rounded-md cursor-pointer ${
                          u.blocked
                            ? 'border-[#0D9488] text-[#0D9488] hover:bg-teal-50'
                            : 'border-slate-300 text-[#0F2544] hover:border-amber-500'
                        }`}
                      >
                        {u.blocked
                          ? t(lang, 'unblockBtn')
                          : t(lang, 'blockBtn')}
                      </button>

                      {confirmDeleteUserId === u.id ? (
                        <>
                          <button
                            type="button"
                            disabled={busyAction === `del_${u.id}`}
                            onClick={() => handleDeleteUser(u.id)}
                            className="px-3 py-1.5 text-xs font-semibold bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white rounded-md cursor-pointer"
                          >
                            {busyAction === `del_${u.id}`
                              ? 'Deleting...'
                              : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUserId(null)}
                            className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-[#0F2544] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteUserId(u.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] border border-red-200 hover:bg-red-50 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t(lang, 'deleteBtn')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            };

            return (
              <div className="space-y-8">
                {/* Page Header + Search */}
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold text-[#0F2544]">
                      {t(lang, 'adminUsersTab')} ({totalMatched})
                    </h1>
                    <p className="text-xs text-slate-500 mt-1">
                      Customers:{' '}
                      <span className="font-mono font-bold text-[#0F2544]">
                        {segmentedUsers.customers.length}
                      </span>{' '}
                      · Workers:{' '}
                      <span className="font-mono font-bold text-[#0D9488]">
                        {segmentedUsers.workers.length}
                      </span>{' '}
                      · Blocked:{' '}
                      <span className="font-mono font-bold text-[#B91C1C]">
                        {segmentedUsers.blocked.length}
                      </span>{' '}
                      · Profiles are read-only for Admin (Block/Unblock &amp; Delete only).
                    </p>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, phone, address, skill..."
                      className="pl-8 pr-8 py-2 text-xs bg-white border border-slate-300 rounded-lg w-64 focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                    />
                    {userSearch && (
                      <button
                        type="button"
                        onClick={() => setUserSearch('')}
                        aria-label="Clear user search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0F2544] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* STACKED SECTION 1: CUSTOMERS */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2.5">
                    <div>
                      <h2 className="text-lg font-bold text-[#0F2544]">
                        Customers ({segmentedUsers.customers.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Active registered customer accounts with profile photo, address, and status.
                      </p>
                    </div>
                  </div>

                  {segmentedUsers.customers.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                      {userSearch
                        ? 'No active customers match your search.'
                        : 'No active customer accounts yet.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {segmentedUsers.customers.map(renderUserBox)}
                    </div>
                  )}
                </section>

                {/* STACKED SECTION 2: WORKERS */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2.5">
                    <div>
                      <h2 className="text-lg font-bold text-[#0F2544]">
                        Workers ({segmentedUsers.workers.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Active technician profiles with photo, Sylhet area, address, skills, approval &amp; availability status.
                      </p>
                    </div>
                  </div>

                  {segmentedUsers.workers.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                      {userSearch
                        ? 'No active workers match your search.'
                        : 'No active worker accounts yet.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {segmentedUsers.workers.map(renderUserBox)}
                    </div>
                  )}
                </section>

                {/* STACKED SECTION 3: BLOCKED ACCOUNTS */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2.5">
                    <div>
                      <h2 className="text-lg font-bold text-[#B91C1C]">
                        Blocked Accounts ({segmentedUsers.blocked.length})
                      </h2>
                      <p className="text-xs text-slate-500">
                        Suspended customer and worker accounts. Unblock to restore access or delete permanently.
                      </p>
                    </div>
                  </div>

                  {segmentedUsers.blocked.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                      {userSearch
                        ? 'No blocked accounts match your search.'
                        : 'No blocked accounts right now.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {segmentedUsers.blocked.map(renderUserBox)}
                    </div>
                  )}
                </section>
              </div>
            );
          })()}

          {/* SECTION: ALL RATINGS & REVIEWS */}
          {section === 'reviews' && (
            <div className="space-y-6">
              <h1 className="text-2xl font-bold text-[#0F2544]">
                {t(lang, 'adminReviewsTab')} ({data.reviews.length})
              </h1>
              {data.reviews.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
                  No customer reviews submitted yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {data.reviews.map((rv) => (
                    <article
                      key={rv.id}
                      className="bg-white border border-slate-200 rounded-xl p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-semibold text-[#0F2544]">
                            {rv.customerName}
                          </span>
                          <span aria-hidden="true">→</span>
                          <span className="font-semibold text-[#0D9488]">
                            {rv.workerName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {lang === 'bn'
                              ? rv.serviceNameBn
                              : rv.serviceNameEn}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {lang === 'bn' ? rv.areaNameBn : rv.areaNameEn}
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1 font-mono text-sm font-bold text-[#0F2544]">
                          <Star
                            className="w-4 h-4 text-[#EAB308]"
                            fill="currentColor"
                          />
                          <span>{rv.rating}/5</span>
                        </div>
                      </div>
                      <p className="mt-2.5 text-sm text-slate-700">
                        &ldquo;{rv.comment}&rdquo;
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SECTION: MANAGE SERVICES, SYLHET AREAS & COMPANY PAYMENT NUMBER */}
          {section === 'catalog' && (
            <div className="space-y-6">
              <h1 className="text-2xl font-bold text-[#0F2544]">
                {t(lang, 'adminCatalogTab')} &amp; Settings
              </h1>

              {catalogError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-sm font-medium flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
                  <span>{catalogError}</span>
                </div>
              )}

              {/* Company Payment Number Setting */}
              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-base font-bold text-[#0F2544]">
                  Official Company bKash / Nagad Number
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Shown to customers on Completed jobs when paying via bKash or Nagad. Saved directly in data.json.
                </p>
                <form
                  onSubmit={handleSavePaymentNumber}
                  noValidate
                  className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3 max-w-lg"
                >
                  <input
                    type="text"
                    value={paymentNumberInput}
                    onChange={(e) => {
                      setPaymentNumberInput(e.target.value);
                      setPaymentNumberSaved(false);
                      setCatalogError(null);
                    }}
                    placeholder="01700-112233"
                    className="flex-1 px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={busyAction === 'save_pay_num'}
                    className="px-4 py-2 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {busyAction === 'save_pay_num'
                      ? 'Saving...'
                      : 'Update Payment Number'}
                  </button>
                  {paymentNumberSaved && (
                    <span className="text-xs font-semibold text-[#15803D]">
                      Saved
                    </span>
                  )}
                </form>
              </section>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Services CRUD with Inline Edit */}
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <h2 className="text-base font-bold text-[#0F2544]">
                    Technician Services ({data.services.length})
                  </h2>
                  <form
                    onSubmit={handleAddService}
                    noValidate
                    className="mt-4 flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="text"
                      value={newSvcEn}
                      onChange={(e) => {
                        setNewSvcEn(e.target.value);
                        setCatalogError(null);
                      }}
                      required
                      placeholder="English name (e.g. Carpenter)"
                      className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newSvcBn}
                      onChange={(e) => setNewSvcBn(e.target.value)}
                      placeholder="বাংলা নাম (যেমন: কাঠমিস্ত্রি)"
                      className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#0F2544] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      {t(lang, 'addBtn')}
                    </button>
                  </form>

                  <ul className="mt-5 divide-y divide-slate-200 border-t border-slate-200 text-sm">
                    {data.services.map((s) => (
                      <li
                        key={s.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        {editingSvcId === s.id ? (
                          <div className="flex flex-1 flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={editSvcEn}
                              onChange={(e) => setEditSvcEn(e.target.value)}
                              className="flex-1 min-w-[120px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                            />
                            <input
                              type="text"
                              value={editSvcBn}
                              onChange={(e) => setEditSvcBn(e.target.value)}
                              className="flex-1 min-w-[120px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveServiceEdit(s.id)}
                              className="px-2.5 py-1.5 text-xs font-semibold bg-[#0D9488] text-white rounded-md cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSvcId(null)}
                              className="text-xs text-slate-500 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <div>
                              <span className="font-medium text-[#0F2544]">
                                {s.nameEn}
                              </span>
                              <span className="mx-2 text-slate-300">/</span>
                              <span className="text-slate-600">{s.nameBn}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSvcId(s.id);
                                  setEditSvcEn(s.nameEn);
                                  setEditSvcBn(s.nameBn);
                                }}
                                className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteService(s.id)}
                                className="text-xs font-semibold text-[#B91C1C] hover:underline cursor-pointer"
                              >
                                {t(lang, 'removeBtn')}
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Sylhet Areas CRUD with Inline Edit */}
                <section className="bg-white border border-slate-200 rounded-xl p-6">
                  <h2 className="text-base font-bold text-[#0F2544]">
                    Sylhet Thanas / Areas ({data.areas.length})
                  </h2>
                  <form
                    onSubmit={handleAddArea}
                    noValidate
                    className="mt-4 flex flex-col sm:flex-row gap-2"
                  >
                    <input
                      type="text"
                      value={newAreaEn}
                      onChange={(e) => {
                        setNewAreaEn(e.target.value);
                        setCatalogError(null);
                      }}
                      required
                      placeholder="Thana English (e.g. Kanaighat)"
                      className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newAreaBn}
                      onChange={(e) => setNewAreaBn(e.target.value)}
                      placeholder="বাংলা নাম (যেমন: কানাইঘাট)"
                      className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#0F2544] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      {t(lang, 'addBtn')}
                    </button>
                  </form>

                  <ul className="mt-5 divide-y divide-slate-200 border-t border-slate-200 text-sm">
                    {data.areas.map((a) => (
                      <li
                        key={a.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        {editingAreaId === a.id ? (
                          <div className="flex flex-1 flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={editAreaEn}
                              onChange={(e) => setEditAreaEn(e.target.value)}
                              className="flex-1 min-w-[120px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                            />
                            <input
                              type="text"
                              value={editAreaBn}
                              onChange={(e) => setEditAreaBn(e.target.value)}
                              className="flex-1 min-w-[120px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-md"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveAreaEdit(a.id)}
                              className="px-2.5 py-1.5 text-xs font-semibold bg-[#0D9488] text-white rounded-md cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingAreaId(null)}
                              className="text-xs text-slate-500 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <div>
                              <span className="font-medium text-[#0F2544]">
                                {a.nameEn}
                              </span>
                              <span className="mx-2 text-slate-300">/</span>
                              <span className="text-slate-600">{a.nameBn}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAreaId(a.id);
                                  setEditAreaEn(a.nameEn);
                                  setEditAreaBn(a.nameBn);
                                }}
                                className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteArea(a.id)}
                                className="text-xs font-semibold text-[#B91C1C] hover:underline cursor-pointer"
                              >
                                {t(lang, 'removeBtn')}
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          )}

          {/* SECTION: ADMIN SECRET PIN / PASSWORD */}
          {section === 'security' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-[#0F2544]">
                  Admin Secret PIN &amp; Security
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Change the Secret PIN or password used to access the{' '}
                  <span className="font-mono font-semibold">admin</span> console.
                </p>
              </div>

              <div className="max-w-lg bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
                {pinError && (
                  <div
                    role="alert"
                    className="mb-4 p-3.5 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-sm font-medium flex items-start gap-2.5"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                    <span>{pinError}</span>
                  </div>
                )}

                {pinSuccess && (
                  <div
                    role="status"
                    className="mb-4 p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-[#115E59] text-sm font-medium flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#0D9488]" />
                    <span>{pinSuccess}</span>
                  </div>
                )}

                <form
                  onSubmit={handleChangeAdminPin}
                  noValidate
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-sm font-medium text-[#0F2544] mb-1">
                      Current Secret PIN / Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPin ? 'text' : 'password'}
                        value={currentPin}
                        onChange={(e) => {
                          setCurrentPin(e.target.value);
                          setPinError(null);
                          setPinSuccess(null);
                        }}
                        required
                        className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                      >
                        {showPin ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#0F2544] mb-1">
                      New Secret PIN / Password
                    </label>
                    <input
                      type={showPin ? 'text' : 'password'}
                      value={newPin}
                      onChange={(e) => {
                        setNewPin(e.target.value);
                        setPinError(null);
                      }}
                      required
                      placeholder="At least 4 characters or digits"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-[#0F2544] mb-1">
                      Confirm New Secret PIN / Password
                    </label>
                    <input
                      type={showPin ? 'text' : 'password'}
                      value={confirmPin}
                      onChange={(e) => {
                        setConfirmPin(e.target.value);
                        setPinError(null);
                      }}
                      required
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingPin}
                    className="px-5 py-2.5 bg-[#0F2544] hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {savingPin ? 'Updating...' : 'Save New Admin Secret PIN'}
                  </button>
                </form>
              </div>

              {/* Selective Data Reset & Maintenance (Server + Firebase Cloud) */}
              <div className="max-w-2xl bg-white border border-red-200 rounded-xl p-6 sm:p-8">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#B91C1C]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Data Reset &amp; Maintenance</span>
                    </div>
                    <h2 className="mt-1.5 text-xl font-bold text-[#0F2544]">
                      Reset Selected Platform Data
                    </h2>
                    <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                      Choose exactly which records to permanently clear from both
                      the live server and Firebase Cloud. Your Admin account and
                      login session are always protected.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-semibold shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setResetSelection({
                          clearRequests: true,
                          clearPayments: true,
                          clearReviews: true,
                          clearWorkers: true,
                          clearCustomers: true,
                          clearLogs: true,
                          restoreDefaultCatalog: false,
                        })
                      }
                      className="text-[#0D9488] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Select All Data
                    </button>
                    <span className="text-slate-300" aria-hidden="true">
                      /
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setResetSelection({
                          clearRequests: false,
                          clearPayments: false,
                          clearReviews: false,
                          clearWorkers: false,
                          clearCustomers: false,
                          clearLogs: false,
                          restoreDefaultCatalog: false,
                        })
                      }
                      className="text-slate-500 hover:text-[#0F2544] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Clear Selection
                    </button>
                  </div>
                </div>

                {(() => {
                  const customerCount = data.users.filter(
                    (u) => u.role === 'customer'
                  ).length;
                  const resetItems: Array<{
                    key: keyof typeof resetSelection;
                    label: string;
                    desc: string;
                    countLabel: string;
                  }> = [
                    {
                      key: 'clearRequests',
                      label: 'Service Requests & Jobs',
                      desc: 'Clears all customer bookings, quotes, assignments, and job history.',
                      countLabel: `${data.requests.length} records`,
                    },
                    {
                      key: 'clearPayments',
                      label: 'Payments & Transactions',
                      desc: 'Clears all bKash, Nagad, and Cash payment submissions and receipts.',
                      countLabel: `${data.payments.length} records`,
                    },
                    {
                      key: 'clearReviews',
                      label: 'Customer Ratings & Reviews',
                      desc: 'Removes all verified ratings and reviews from Admin, Homepage, and Firestore.',
                      countLabel: `${data.reviews.length} reviews`,
                    },
                    {
                      key: 'clearWorkers',
                      label: 'Technician (Worker) Accounts & Uploaded Photos',
                      desc: 'Removes all registered workers, worker sessions, and uploaded NID/profile photos.',
                      countLabel: `${data.workers.length} workers`,
                    },
                    {
                      key: 'clearCustomers',
                      label: 'Customer Accounts',
                      desc: 'Removes all customer accounts and active customer sessions.',
                      countLabel: `${customerCount} customers`,
                    },
                    {
                      key: 'clearLogs',
                      label: 'Admin Activity & SMS Logs',
                      desc: 'Clears all admin audit logs and SMS notification records.',
                      countLabel: `${data.adminLogs.length + data.smsLogs.length} logs`,
                    },
                    {
                      key: 'restoreDefaultCatalog',
                      label: 'Restore Default Services & Sylhet Areas',
                      desc: 'Resets any custom services or coverage edits back to the standard 7 trades and 10 Sylhet thanas.',
                      countLabel: '7 trades · 10 areas',
                    },
                  ];

                  const selectedCount = Object.values(resetSelection).filter(
                    Boolean
                  ).length;

                  return (
                    <>
                      <div className="mt-5 divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                        {resetItems.map((item) => {
                          const checked = resetSelection[item.key];
                          return (
                            <label
                              key={item.key}
                              className={`flex items-start justify-between gap-4 p-4 cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-red-50/40'
                                  : 'bg-white hover:bg-slate-50'
                              }`}
                            >
                              <span className="flex items-start gap-3 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setResetSelection((prev) => ({
                                      ...prev,
                                      [item.key]: e.target.checked,
                                    }))
                                  }
                                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#DC2626] focus:ring-[#DC2626] shrink-0 cursor-pointer"
                                />
                                <span className="min-w-0">
                                  <span className="block text-sm font-semibold text-[#0F2544]">
                                    {item.label}
                                  </span>
                                  <span className="block text-xs text-slate-600 mt-0.5 leading-relaxed">
                                    {item.desc}
                                  </span>
                                </span>
                              </span>
                              <span className="font-mono tabular-nums text-xs font-semibold text-slate-500 whitespace-nowrap shrink-0 pt-0.5">
                                {item.countLabel}
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="text-xs text-slate-600">
                          {isCloudAdmin ? (
                            <span className="text-[#0F766E] font-medium">
                              Firebase Cloud connected — reset will clear both
                              server and cloud data.
                            </span>
                          ) : (
                            <span className="text-[#B45309] font-medium">
                              Connect Google Cloud Save above to also clear
                              permanently saved Firebase Cloud records.
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={selectedCount === 0}
                          onClick={() => {
                            setResetConfirmText('');
                            setResetError(null);
                            setResetModalOpen(true);
                          }}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#DC2626] hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>
                            Reset Selected Data ({selectedCount})
                          </span>
                        </button>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Admin-Only Side-by-Side Worker Identity Verification Modal (Profile Photo + NID Photo) */}
      {nidPreviewWorker && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Worker Identity Verification for ${nidPreviewWorker.name}`}
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#0F2544]">
                  Worker Identity Verification — {nidPreviewWorker.name}
                </h2>
                <p className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono tabular-nums font-semibold text-[#0F2544]">
                    {nidPreviewWorker.nidNumber
                      ? `NID: ${nidPreviewWorker.nidNumber}`
                      : 'NID Photo Verification'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Phone: {nidPreviewWorker.phone}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {lang === 'bn'
                      ? nidPreviewWorker.areaNameBn
                      : nidPreviewWorker.areaNameEn}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {nidPreviewWorker.experienceYears ?? 0} yrs exp
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNidPreviewWorker(null)}
                className="p-1.5 text-slate-500 hover:text-[#0F2544] cursor-pointer shrink-0"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Side-by-side comparison: Submitted Profile Photo vs Confidential NID Photo */}
            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Left Column: Worker Profile Photo */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-[#0F2544]">
                    1. Submitted Profile Photo
                  </span>
                  <span className="text-xs text-slate-500">
                    {nidPreviewWorker.profilePhotoUrl && !profileImgFailed
                      ? 'Uploaded by worker'
                      : 'Not uploaded'}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 min-h-[260px] flex-1 flex items-center justify-center">
                  {nidPreviewWorker.profilePhotoUrl && !profileImgFailed ? (
                    <img
                      src={nidPreviewWorker.profilePhotoUrl}
                      alt={`Profile photo submitted by ${nidPreviewWorker.name}`}
                      referrerPolicy="no-referrer"
                      onError={() => setProfileImgFailed(true)}
                      className="max-h-[340px] w-auto rounded-lg object-contain"
                    />
                  ) : (
                    <div className="text-center py-8 px-4">
                      <div className="w-12 h-12 rounded-lg bg-slate-200/80 text-slate-500 flex items-center justify-center mx-auto mb-2.5">
                        <User className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-medium text-slate-600">
                        No profile photo uploaded
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        This applicant did not attach a profile photo yet.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Confidential NID Document */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-[#0F2544]">
                    2. Confidential NID Photo
                  </span>
                  <span className="font-mono tabular-nums text-xs text-slate-500">
                    {nidPreviewWorker.nidNumber || 'Confidential ID'}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 min-h-[260px] flex-1 flex items-center justify-center">
                  {nidLoading ? (
                    <p className="text-sm text-slate-500 py-8">
                      Loading confidential NID document...
                    </p>
                  ) : nidLoadError ? (
                    <p className="text-sm text-[#B91C1C] font-medium py-8 text-center">
                      {nidLoadError}
                    </p>
                  ) : nidBlobUrl ? (
                    <img
                      src={nidBlobUrl}
                      alt={`NID document for ${nidPreviewWorker.name}`}
                      className="max-h-[340px] w-auto rounded-lg object-contain"
                    />
                  ) : (
                    <p className="text-sm text-slate-500 py-8">
                      No NID image uploaded.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Compare the worker&apos;s face on the profile photo with their
                National ID photo before approving.
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setNidPreviewWorker(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-[#0F2544] cursor-pointer"
                >
                  Close
                </button>
                {nidPreviewWorker.approvalStatus !== 'rejected' && (
                  <button
                    type="button"
                    disabled={busyAction === `verify_${nidPreviewWorker.id}`}
                    onClick={() =>
                      handleVerifyWorker(nidPreviewWorker.id, 'reject')
                    }
                    className="px-4 py-2 text-xs font-semibold bg-[#DC2626] hover:bg-red-700 disabled:opacity-60 text-white rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {t(lang, 'rejectNidBtn')}
                  </button>
                )}
                {nidPreviewWorker.approvalStatus !== 'approved' && (
                  <button
                    type="button"
                    disabled={busyAction === `verify_${nidPreviewWorker.id}`}
                    onClick={() =>
                      handleVerifyWorker(nidPreviewWorker.id, 'approve')
                    }
                    className="px-4 py-2 text-xs font-semibold bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {t(lang, 'approveNidBtn')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Permanent Data Reset Modal (Requires Typing RESET) */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Permanent Data Reset"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-red-50 border border-red-200 text-[#DC2626] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#0F2544]">
                    Confirm Permanent Data Reset
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    This action cannot be undone. Selected records will be
                    erased immediately.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-[#0F2544] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-700 space-y-1.5">
                <div className="font-bold text-[#0F2544] mb-1">
                  Data scheduled to be cleared:
                </div>
                {resetSelection.clearRequests && (
                  <div className="flex items-center justify-between">
                    <span>Service Requests &amp; Jobs</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {data.requests.length}
                    </span>
                  </div>
                )}
                {resetSelection.clearPayments && (
                  <div className="flex items-center justify-between">
                    <span>Payments &amp; Transactions</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {data.payments.length}
                    </span>
                  </div>
                )}
                {resetSelection.clearReviews && (
                  <div className="flex items-center justify-between">
                    <span>Customer Ratings &amp; Reviews</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {data.reviews.length}
                    </span>
                  </div>
                )}
                {resetSelection.clearWorkers && (
                  <div className="flex items-center justify-between">
                    <span>Worker Accounts &amp; Uploaded Photos</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {data.workers.length}
                    </span>
                  </div>
                )}
                {resetSelection.clearCustomers && (
                  <div className="flex items-center justify-between">
                    <span>Customer Accounts</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {data.users.filter((u) => u.role === 'customer').length}
                    </span>
                  </div>
                )}
                {resetSelection.clearLogs && (
                  <div className="flex items-center justify-between">
                    <span>Admin Activity &amp; SMS Logs</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {data.adminLogs.length + data.smsLogs.length}
                    </span>
                  </div>
                )}
                {resetSelection.restoreDefaultCatalog && (
                  <div className="flex items-center justify-between">
                    <span>Catalog Reset</span>
                    <span className="font-mono font-semibold">
                      7 trades · 10 areas
                    </span>
                  </div>
                )}
              </div>

              {isCloudAdmin ? (
                <div className="rounded-lg bg-teal-50/70 border border-teal-200 px-3.5 py-2.5 text-xs text-[#115E59] flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[#0D9488] shrink-0" />
                  <span>
                    Connected to Firebase Cloud — cleared data will also be
                    deleted from Firestore so it never returns after reload.
                  </span>
                </div>
              ) : (
                <div className="rounded-lg bg-amber-50/90 border border-amber-200 px-3.5 py-3 text-xs text-[#92400E] flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <CloudOff className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                    <span>
                      Google Cloud Save is not connected yet. Connect first if
                      you also want to clear permanently saved Firebase Cloud
                      data.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleConnectCloudSave}
                    className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F2544] hover:bg-[#173663] text-white text-xs font-semibold rounded-md cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5 text-[#FACC15]" />
                    <span>Connect Google Cloud Save</span>
                  </button>
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-reset-confirm"
                  className="block text-xs font-semibold text-[#0F2544] mb-1.5"
                >
                  Type <span className="font-mono text-[#DC2626]">RESET</span>{' '}
                  to confirm permanent deletion
                </label>
                <input
                  id="admin-reset-confirm"
                  type="text"
                  autoComplete="off"
                  value={resetConfirmText}
                  onChange={(e) => {
                    setResetConfirmText(e.target.value);
                    setResetError(null);
                  }}
                  placeholder="Type RESET"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
                />
              </div>

              {resetError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#991B1B] font-medium"
                >
                  {resetError}
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-[#0F2544] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting || resetConfirmText.trim() !== 'RESET'}
                onClick={handleExecuteReset}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#DC2626] hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {resetting
                    ? 'Clearing Data...'
                    : 'Permanently Reset Selected Data'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
