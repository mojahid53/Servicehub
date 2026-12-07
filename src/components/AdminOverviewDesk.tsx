import { useMemo, useState } from 'react';
import { formatBDT, serviceName, statusLabel, t } from '../i18n';
import type {
  AdminActionLog,
  AdminStats,
  EnrichedPayment,
  EnrichedRequest,
  Lang,
  PublicUser,
  ServiceItem,
  SmsLogRecord,
} from '../types';

export type DateRangePreset = 'all' | 'today' | '7d' | '30d';
type QueueFilterTab = 'all' | 'payments' | 'pricing' | 'verification' | 'assign';

export interface CloudSaveBarProps {
  isCloudAdmin: boolean;
  syncStatus: string;
  firebaseEmail?: string | null;
  lastSyncedAt?: string | null;
  onConnectCloud: () => void;
  onBackupNow: () => void;
  onSyncFromCloud: () => void;
  onResetData: () => void;
}

interface AdminOverviewDeskProps {
  lang: Lang;
  stats: AdminStats;
  companyPaymentNumber: string;
  requests: EnrichedRequest[];
  payments: EnrichedPayment[];
  workers: PublicUser[];
  users: PublicUser[];
  services: ServiceItem[];
  smsLogs: SmsLogRecord[];
  adminLogs: AdminActionLog[];
  refreshing: boolean;
  cloudSave: CloudSaveBarProps;
  onRefresh: () => void;
  onEditCatalog: () => void;
  onOpenCustomers: (fromKpiLabel?: string) => void;
  onOpenWorkers: (filter: 'approved' | 'pending', fromKpiLabel?: string) => void;
  onInspectWorker: (worker: PublicUser) => void;
  onOpenRequests: (statusFilter: string, fromKpiLabel?: string) => void;
  onOpenAssign: () => void;
  onOpenPayments: (fromKpiLabel?: string) => void;
}

function formatCompactBDT(amount: number): string {
  return `৳${Math.max(0, Math.round(amount || 0)).toLocaleString('en-BD')}`;
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function getInitials(name: string): string {
  const clean = (name || 'U').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function isWithinRange(iso: string | undefined, range: DateRangePreset): boolean {
  if (range === 'all') return true;
  if (!iso) return false;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return false;
  const now = new Date();
  if (range === 'today') {
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();
    return ts >= startOfToday;
  }
  const days = range === '7d' ? 7 : 30;
  return ts >= Date.now() - days * 24 * 60 * 60 * 1000;
}

export function AdminCloudSaveBar({
  lang,
  cloudSave,
}: {
  lang: Lang;
  cloudSave: CloudSaveBarProps;
}) {
  const {
    isCloudAdmin,
    syncStatus,
    firebaseEmail,
    lastSyncedAt,
    onConnectCloud,
    onBackupNow,
    onSyncFromCloud,
    onResetData,
  } = cloudSave;

  return (
    <div className="admin-corp-card rounded-[18px] px-4 py-3.5 sm:px-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
            isCloudAdmin
              ? 'bg-[#E6F6F1] text-[#0B8F6E]'
              : 'bg-[#FEF3C7] text-[#B26A00]'
          }`}
        >
          {isCloudAdmin ? (
            <svg
              className="w-[18px] h-[18px]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
              <polyline points="9 14 11 16 15 12" />
            </svg>
          ) : (
            <svg
              className="w-[18px] h-[18px]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />
            </svg>
          )}
        </div>

        <p className="text-[12.5px] leading-relaxed text-[#5A667E] min-w-0">
          <strong className="font-bold text-[#0F172A] mr-1">
            {isCloudAdmin
              ? syncStatus === 'syncing'
                ? 'Saving to Firebase Firestore...'
                : t(lang, 'adminCloudOnLead')
              : t(lang, 'adminCloudOffLead')}
          </strong>
          <span>
            {isCloudAdmin
              ? `Signed in as ${firebaseEmail || 'Google Admin'}.${
                  lastSyncedAt
                    ? ` Last saved ${new Date(lastSyncedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}.`
                    : ' Auto-saves ratings, requests, workers and settings.'
                }`
              : t(lang, 'adminCloudOffBody')}
          </span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {!isCloudAdmin ? (
          <button
            type="button"
            onClick={onConnectCloud}
            className="admin-btn h-9 px-4 rounded-[10px] bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white text-[12px] font-bold whitespace-nowrap cursor-pointer"
          >
            {t(lang, 'adminCloudConnectBtn')}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={syncStatus === 'syncing'}
              onClick={onBackupNow}
              className="admin-btn h-9 px-3.5 rounded-[10px] bg-[#0B8F6E] hover:bg-[#08775B] disabled:opacity-60 text-white text-[12px] font-bold whitespace-nowrap cursor-pointer"
            >
              {syncStatus === 'syncing'
                ? 'Saving...'
                : t(lang, 'adminCloudSaveNow')}
            </button>
            <button
              type="button"
              disabled={syncStatus === 'syncing'}
              onClick={onSyncFromCloud}
              className="admin-btn h-9 px-3.5 rounded-[10px] bg-[#EAF1FF] hover:bg-[#DCE8FF] disabled:opacity-60 text-[#1E3A8A] text-[12px] font-bold whitespace-nowrap cursor-pointer"
            >
              {t(lang, 'adminCloudSyncBtn')}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onResetData}
          className="admin-btn h-9 px-3.5 rounded-[10px] bg-white border border-slate-200 hover:border-slate-300 text-[#0F172A] text-[12px] font-bold whitespace-nowrap cursor-pointer"
        >
          {t(lang, 'adminResetDataBtn')}
        </button>
      </div>
    </div>
  );
}

export function AdminOverviewSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-[68px] flex items-center justify-between gap-4">
        <div className="h-[42px] w-80 bg-white rounded-[12px]" />
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-32 bg-white rounded-[12px]" />
          <div className="h-10 w-24 bg-white rounded-[12px]" />
          <div className="h-10 w-28 bg-[#1E3A8A]/30 rounded-[12px]" />
        </div>
      </div>
      <div className="h-[224px] rounded-[22px] bg-[#1E3A8A]/20" />
      <div className="h-16 rounded-[18px] bg-white" />
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} className="h-[156px] rounded-[18px] bg-white p-5 space-y-3">
            <div className="w-10 h-10 rounded-[12px] bg-slate-200/80" />
            <div className="h-7 w-16 rounded bg-slate-200/80" />
            <div className="h-3.5 w-24 rounded bg-slate-200/60" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[1.7fr_1fr] gap-5">
        <div className="space-y-5">
          <div className="h-80 rounded-[20px] bg-white" />
          <div className="h-64 rounded-[20px] bg-white" />
        </div>
        <div className="space-y-5">
          <div className="h-56 rounded-[20px] bg-white" />
          <div className="h-56 rounded-[20px] bg-white" />
        </div>
      </div>
    </div>
  );
}

export function AdminOverviewDesk({
  lang,
  stats,
  companyPaymentNumber,
  requests,
  payments,
  workers,
  users,
  services,
  smsLogs,
  adminLogs,
  refreshing,
  cloudSave,
  onRefresh,
  onEditCatalog,
  onOpenCustomers,
  onOpenWorkers,
  onInspectWorker,
  onOpenRequests,
  onOpenAssign,
  onOpenPayments,
}: AdminOverviewDeskProps) {
  const [dateRange, setDateRange] = useState<DateRangePreset>('all');
  const [queueFilter, setQueueFilter] = useState<QueueFilterTab>('all');
  const [fullLogOpen, setFullLogOpen] = useState(false);

  // Scoped metrics preserving all existing live calculation logic
  const scoped = useMemo(() => {
    const filteredRequests = requests.filter((r) =>
      isWithinRange(r.createdAt, dateRange)
    );
    const filteredPayments = payments.filter((p) =>
      isWithinRange(p.createdAt, dateRange)
    );
    const filteredWorkers = workers.filter((w) =>
      isWithinRange(w.createdAt, dateRange)
    );
    const filteredCustomers = users.filter(
      (u) => u.role === 'customer' && isWithinRange(u.createdAt, dateRange)
    );
    const filteredSms = smsLogs.filter((s) =>
      isWithinRange(s.sentAt, dateRange)
    );

    const unpaidList = filteredRequests.filter((r) => r.status === 'Completed');
    const unpaidAmount = unpaidList.reduce(
      (sum, r) => sum + (Number(r.price) || 0),
      0
    );

    if (dateRange === 'all') {
      return {
        activeCustomers: stats.customers,
        totalCustomers: stats.totalCustomers,
        blockedUsers: stats.blockedUsers,
        approvedWorkers: stats.workers,
        availableWorkers: stats.availableWorkers,
        totalWorkers: stats.totalWorkers,
        pendingWorkers: stats.pendingWorkers,
        rejectedWorkers: stats.rejectedWorkers,
        pendingRequests: stats.pendingRequests,
        pricedRequests: stats.pricedRequests,
        confirmedRequests: stats.confirmedRequests,
        activeJobs: stats.activeJobs,
        completedJobs: stats.completedJobs,
        unpaidJobs: stats.unpaidJobs,
        paidJobs: stats.paidJobs,
        awaitingPayments: stats.awaitingPayments,
        totalRevenue: stats.totalRevenue,
        unpaidAmount,
        filteredRequests,
        filteredPayments,
        filteredWorkers,
        filteredSms,
      };
    }

    const activeCustomers = filteredCustomers.filter((u) => !u.blocked).length;
    const blockedUsers = filteredCustomers.filter((u) => u.blocked).length;
    const approvedWorkersList = filteredWorkers.filter(
      (w) => w.approvalStatus === 'approved' && !w.blocked
    );
    const pendingRequestsCount = filteredRequests.filter(
      (r) => r.status === 'Pending'
    ).length;
    const pricedRequestsCount = filteredRequests.filter(
      (r) => r.status === 'Priced'
    ).length;
    const confirmedRequestsCount = filteredRequests.filter(
      (r) => r.status === 'Confirmed'
    ).length;
    const activeJobsCount = filteredRequests.filter(
      (r) => r.status === 'Assigned' || r.status === 'In Progress'
    ).length;
    const paidJobsCount = filteredRequests.filter(
      (r) => r.status === 'Paid'
    ).length;
    const completedJobsCount = unpaidList.length + paidJobsCount;
    const awaitingPaymentsCount = filteredPayments.filter(
      (p) => p.status === 'Awaiting confirmation'
    ).length;
    const totalRevenue = filteredPayments
      .filter((p) => p.status === 'Paid')
      .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

    return {
      activeCustomers,
      totalCustomers: filteredCustomers.length,
      blockedUsers,
      approvedWorkers: approvedWorkersList.length,
      availableWorkers: approvedWorkersList.filter((w) => Boolean(w.available))
        .length,
      totalWorkers: filteredWorkers.length,
      pendingWorkers: filteredWorkers.filter(
        (w) => w.approvalStatus === 'pending'
      ).length,
      rejectedWorkers: filteredWorkers.filter(
        (w) => w.approvalStatus === 'rejected'
      ).length,
      pendingRequests: pendingRequestsCount,
      pricedRequests: pricedRequestsCount,
      confirmedRequests: confirmedRequestsCount,
      activeJobs: activeJobsCount,
      completedJobs: completedJobsCount,
      unpaidJobs: unpaidList.length,
      paidJobs: paidJobsCount,
      awaitingPayments: awaitingPaymentsCount,
      totalRevenue,
      unpaidAmount,
      filteredRequests,
      filteredPayments,
      filteredWorkers,
      filteredSms,
    };
  }, [dateRange, stats, requests, payments, workers, users, smsLogs]);

  // Priority Operations Queue rows with category filtering
  const allQueueRows = useMemo(() => {
    interface QueueRow {
      id: string;
      category: Exclude<QueueFilterTab, 'all'>;
      priorityOrder: number;
      name: string;
      initials: string;
      avatarClass: string;
      subtitle: string;
      badgeLabel: string;
      badgeClass: string;
      createdAt: string;
      ctaLabel: string;
      ctaClass: string;
      onAction: () => void;
    }

    const rows: QueueRow[] = [];

    // 1. Payments awaiting confirmation (Red)
    for (const p of scoped.filteredPayments) {
      if (p.status !== 'Awaiting confirmation') continue;
      rows.push({
        id: `pay-${p.id}`,
        category: 'payments',
        priorityOrder: 1,
        name: p.customerName,
        initials: getInitials(p.customerName),
        avatarClass: 'bg-[#FFE4E6] text-[#E11D48]',
        subtitle: `${p.serviceNameEn} · ${formatCompactBDT(p.amount)} (${p.method}) · ${formatRelativeTime(p.createdAt)}`,
        badgeLabel: 'Payment review',
        badgeClass: 'bg-[#FFE4E6] text-[#E11D48]',
        createdAt: p.createdAt,
        ctaLabel: 'Confirm',
        ctaClass: 'bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white',
        onAction: onOpenPayments,
      });
    }

    // 2. Unpaid completed jobs without pending payment submission (Red)
    for (const r of scoped.filteredRequests) {
      if (r.status !== 'Completed') continue;
      if (r.payment && r.payment.status === 'Awaiting confirmation') continue;
      const person = r.customerName || 'Customer';
      rows.push({
        id: `unpaid-${r.id}`,
        category: 'payments',
        priorityOrder: 2,
        name: person,
        initials: getInitials(person),
        avatarClass: 'bg-[#FFE4E6] text-[#E11D48]',
        subtitle: `${lang === 'bn' ? r.serviceNameBn : r.serviceNameEn} · ${formatCompactBDT(r.price)} · ${formatRelativeTime(r.updatedAt || r.createdAt)}`,
        badgeLabel: 'Unpaid done',
        badgeClass: 'bg-[#FFE4E6] text-[#E11D48]',
        createdAt: r.updatedAt || r.createdAt,
        ctaLabel: 'Collect',
        ctaClass: 'bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white',
        onAction: onOpenPayments,
      });
    }

    // 3. Pending requests awaiting quote (Amber)
    for (const r of scoped.filteredRequests) {
      if (r.status !== 'Pending') continue;
      const person = r.customerName || 'Customer';
      rows.push({
        id: `req-price-${r.id}`,
        category: 'pricing',
        priorityOrder: 3,
        name: person,
        initials: getInitials(person),
        avatarClass: 'bg-[#FEF3C7] text-[#B26A00]',
        subtitle: `${lang === 'bn' ? r.serviceNameBn : r.serviceNameEn} · ${formatRelativeTime(r.createdAt)}`,
        badgeLabel: statusLabel(lang, 'Pending'),
        badgeClass: 'bg-[#FEF3C7] text-[#B26A00]',
        createdAt: r.createdAt,
        ctaLabel: 'Set price',
        ctaClass: 'bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white',
        onAction: () => onOpenRequests('Pending'),
      });
    }

    // 4. Workers pending NID verification (Violet)
    for (const w of scoped.filteredWorkers) {
      if (w.approvalStatus !== 'pending') continue;
      const primarySkill = (w.skills || [])
        .map((sid) => {
          const found = services.find((s) => s.id === sid);
          return found ? serviceName(lang, found) : sid;
        })
        .slice(0, 2)
        .join(', ');
      rows.push({
        id: `wrk-${w.id}`,
        category: 'verification',
        priorityOrder: 4,
        name: w.name,
        initials: getInitials(w.name),
        avatarClass: 'bg-[#F3EEFF] text-[#5B2FC9]',
        subtitle: `${primarySkill || 'Technician application'} · ${formatRelativeTime(w.createdAt)}`,
        badgeLabel: 'Pending NID',
        badgeClass: 'bg-[#F3EEFF] text-[#5B2FC9]',
        createdAt: w.createdAt,
        ctaLabel: 'Verify',
        ctaClass: 'bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white',
        onAction: () => {
          onOpenWorkers('pending');
          onInspectWorker(w);
        },
      });
    }

    // 5. Confirmed jobs awaiting technician assignment (Blue)
    for (const r of scoped.filteredRequests) {
      if (r.status !== 'Confirmed') continue;
      const person = r.customerName || 'Customer';
      rows.push({
        id: `req-assign-${r.id}`,
        category: 'assign',
        priorityOrder: 5,
        name: person,
        initials: getInitials(person),
        avatarClass: 'bg-[#EAF1FF] text-[#2563EB]',
        subtitle: `${lang === 'bn' ? r.serviceNameBn : r.serviceNameEn} · ${formatRelativeTime(r.updatedAt || r.createdAt)}`,
        badgeLabel: 'Awaiting tech',
        badgeClass: 'bg-[#EAF1FF] text-[#2563EB]',
        createdAt: r.updatedAt || r.createdAt,
        ctaLabel: 'Assign',
        ctaClass: 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white',
        onAction: onOpenAssign,
      });
    }

    return rows.sort((a, b) => {
      if (a.priorityOrder !== b.priorityOrder) {
        return a.priorityOrder - b.priorityOrder;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [
    scoped,
    services,
    lang,
    onOpenPayments,
    onOpenRequests,
    onOpenWorkers,
    onInspectWorker,
    onOpenAssign,
  ]);

  const visibleQueueRows = useMemo(() => {
    const filtered =
      queueFilter === 'all'
        ? allQueueRows
        : allQueueRows.filter((row) => row.category === queueFilter);
    return filtered.slice(0, 8);
  }, [allQueueRows, queueFilter]);

  // Real Admin Action Log timeline (falls back gracefully to real recent operational milestones if adminLogs is empty on fresh seed)
  const timelineEntries = useMemo(() => {
    interface TimelineEntry {
      id: string;
      title: string;
      detail: string;
      createdAt: string;
      tone: 'blue' | 'amber' | 'green' | 'violet';
    }

    if (adminLogs.length > 0) {
      return adminLogs.map((log): TimelineEntry => {
        const lower = `${log.category} ${log.action}`.toLowerCase();
        const tone: TimelineEntry['tone'] =
          lower.includes('payment') || lower.includes('paid')
            ? 'green'
            : lower.includes('price') || lower.includes('quote')
              ? 'amber'
              : lower.includes('worker') || lower.includes('nid') || lower.includes('verify')
                ? 'violet'
                : 'blue';
        return {
          id: log.id,
          title: log.action,
          detail: log.detail,
          createdAt: log.createdAt,
          tone,
        };
      });
    }

    // Derive real operational milestones from existing live records when no manual adminLogs have been written yet
    const derived: TimelineEntry[] = [];
    for (const sms of smsLogs.slice(0, 2)) {
      const reqMatch = sms.message.match(/#(req_[a-zA-Z0-9_-]+)/);
      derived.push({
        id: `derived-sms-${sms.id}`,
        title: 'Dispatch SMS sent',
        detail: `To ${sms.phone}${reqMatch ? ` · #${reqMatch[1]}` : ''}`,
        createdAt: sms.sentAt,
        tone: 'blue',
      });
    }
    for (const r of requests.filter((x) => x.price > 0).slice(0, 2)) {
      derived.push({
        id: `derived-price-${r.id}`,
        title: `Price set to ${formatCompactBDT(r.price)}`,
        detail: `${lang === 'bn' ? r.serviceNameBn : r.serviceNameEn} · #${r.id}`,
        createdAt: r.updatedAt || r.createdAt,
        tone: 'amber',
      });
    }
    for (const p of payments.filter((x) => x.status === 'Paid').slice(0, 2)) {
      derived.push({
        id: `derived-pay-${p.id}`,
        title: 'Payment confirmed',
        detail: `${formatCompactBDT(p.amount)} received`,
        createdAt: p.createdAt,
        tone: 'green',
      });
    }
    for (const w of workers.filter((x) => x.approvalStatus === 'approved').slice(0, 1)) {
      derived.push({
        id: `derived-wrk-${w.id}`,
        title: 'Worker approved',
        detail: `${w.name} · NID verified`,
        createdAt: w.createdAt,
        tone: 'violet',
      });
    }

    return derived
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 8);
  }, [adminLogs, smsLogs, requests, payments, workers, lang]);

  // Payments Snapshot Donut calculations
  const totalBillable = scoped.totalRevenue + scoped.unpaidAmount;
  const collectedPct =
    totalBillable > 0
      ? Math.round((scoped.totalRevenue / totalBillable) * 100)
      : 0;
  const donutRadius = 42;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const collectedStroke = (collectedPct / 100) * donutCircumference;

  const dateRangeTabs: Array<{ id: DateRangePreset; label: string }> = [
    { id: 'all', label: t(lang, 'adminRangeAll') },
    { id: 'today', label: t(lang, 'adminRangeToday') },
    { id: '7d', label: t(lang, 'adminRange7d') },
    { id: '30d', label: t(lang, 'adminRange30d') },
  ];

  const queueFilterTabs: Array<{ id: QueueFilterTab; label: string }> = [
    { id: 'all', label: t(lang, 'adminFilterAll') },
    { id: 'payments', label: t(lang, 'adminFilterPayments') },
    { id: 'pricing', label: t(lang, 'adminFilterPricing') },
    { id: 'verification', label: t(lang, 'adminFilterVerification') },
    { id: 'assign', label: t(lang, 'adminFilterAssign') },
  ];

  const renderTimelineIcon = (tone: 'blue' | 'amber' | 'green' | 'violet') => {
    if (tone === 'blue') {
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    }
    if (tone === 'amber') {
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <line x1="7" y1="7" x2="7.01" y2="7" />
        </svg>
      );
    }
    if (tone === 'green') {
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <polyline points="8.5 12.5 10.8 14.8 15.5 9.8" />
        </svg>
      );
    }
    return (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" />
        <polyline points="9 12 11 14 15 10" />
      </svg>
    );
  };

  return (
    <div className="space-y-5 admin-fade-in">
      {/* 1. DEEP-BLUE HERO BANNER */}
      <section className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#1E3A8A] via-[#1D3A8A] to-[#172E73] text-white px-7 py-7 lg:px-8 lg:py-7 shadow-[0_8px_30px_rgba(29,58,138,0.22)]">
        {/* Decorative Translucent Concentric Circles */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -bottom-28 w-[340px] h-[340px] rounded-full border-[26px] border-white/[0.08]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-24 -top-24 w-[240px] h-[240px] rounded-full bg-white/[0.04]"
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Left Hero Column */}
          <div className="min-w-0 max-w-xl">
            <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold text-blue-200/90">
              <span>{t(lang, 'adminHeroBreadcrumb')}</span>
              <span aria-hidden="true" className="opacity-60">
                /
              </span>
              <span className="text-white/95">{t(lang, 'adminHeroLocation')}</span>
            </div>

            <h1 className="mt-2.5 text-[32px] sm:text-[38px] leading-[1.1] font-extrabold tracking-[-0.03em] text-white">
              {t(lang, 'adminPanelTitle')}
            </h1>

            <p className="mt-2.5 text-[13.5px] leading-relaxed text-blue-100/90">
              {t(lang, 'adminHeroDesc')}
            </p>

            {/* Official Payment Card */}
            <div className="mt-5 inline-flex items-center gap-3.5 rounded-[14px] bg-white/[0.1] border border-white/15 px-3.5 py-2.5 backdrop-blur-xs">
              <div className="w-9 h-9 rounded-[10px] bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(37,99,235,0.4)]">
                <svg
                  className="w-[18px] h-[18px]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="2" y="5" width="20" height="14" rx="2" />
                  <line x1="2" y1="10" x2="22" y2="10" />
                </svg>
              </div>
              <div className="pr-2">
                <div className="text-[11px] font-medium text-blue-200/90 leading-tight">
                  {t(lang, 'adminOfficialPaymentLabel')}
                </div>
                <div className="text-[14.5px] font-extrabold text-white tabular-nums tracking-tight mt-0.5">
                  {companyPaymentNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={onEditCatalog}
                className="admin-btn px-3 py-1.5 rounded-[8px] bg-white/[0.12] hover:bg-white/[0.22] border border-white/20 text-[12px] font-bold text-white cursor-pointer whitespace-nowrap"
              >
                {t(lang, 'adminEditBtn')}
              </button>
            </div>
          </div>

          {/* Right 336px Time Range & Refresh Panel */}
          <div className="w-full lg:w-[336px] shrink-0 rounded-[16px] bg-white/[0.08] border border-white/15 p-4 backdrop-blur-xs">
            <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-blue-200">
              <svg
                className="w-3.5 h-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
              <span>{t(lang, 'adminTimeRangeLabel')}</span>
            </div>

            <div
              role="group"
              aria-label="Filter dashboard metrics by time range"
              className="mt-2.5 grid grid-cols-4 gap-1 p-1 rounded-[12px] bg-[#132969]/70 border border-white/10"
            >
              {dateRangeTabs.map((tab) => {
                const active = dateRange === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDateRange(tab.id)}
                    className={`py-2 px-1.5 rounded-[9px] text-[12px] font-bold transition-all duration-200 whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#2563EB] text-white shadow-[0_4px_14px_rgba(37,99,235,0.5)]'
                        : 'text-blue-100/85 hover:text-white hover:bg-white/[0.08]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="admin-btn mt-3 w-full h-10 rounded-[11px] bg-white/[0.11] hover:bg-white/[0.18] border border-white/15 text-white text-[12.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <svg
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
              <span>
                {refreshing
                  ? t(lang, 'adminRefreshing')
                  : t(lang, 'adminRefreshCounts')}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. SLIM CLOUD SAVE BAR */}
      <AdminCloudSaveBar lang={lang} cloudSave={cloudSave} />

      {/* 3. SIX EQUAL-WIDTH KPI CARDS IN ONE ROW */}
      <section
        aria-label="Key operations metrics"
        className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4"
      >
        {/* 1. Active customers */}
        <button
          type="button"
          onClick={() => onOpenCustomers(t(lang, 'adminKpiActiveCustomers'))}
          className="admin-kpi-card p-5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <div className="admin-kpi-icon w-10 h-10 rounded-[12px] bg-[#EAF1FF] text-[#2563EB] flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </div>
          <div className="mt-4 text-[30px] leading-none font-extrabold text-[#0F172A] tabular-nums tracking-[-0.03em]">
            {scoped.activeCustomers}
          </div>
          <div className="mt-2.5 text-[13px] font-bold text-[#0F172A]">
            {t(lang, 'adminKpiActiveCustomers')}
          </div>
          <div className="mt-1 text-[11.5px] text-[#5A667E] tabular-nums">
            {scoped.totalCustomers} total · {scoped.blockedUsers} blocked
          </div>
        </button>

        {/* 2. Approved workers */}
        <button
          type="button"
          onClick={() =>
            onOpenWorkers('approved', t(lang, 'adminKpiApprovedWorkers'))
          }
          className="admin-kpi-card p-5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <div className="admin-kpi-icon w-10 h-10 rounded-[12px] bg-[#E6F6F1] text-[#0B8F6E] flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="8.5" cy="7" r="4" />
              <polyline points="17 11 19 13 23 9" />
            </svg>
          </div>
          <div className="mt-4 text-[30px] leading-none font-extrabold text-[#0F172A] tabular-nums tracking-[-0.03em]">
            {scoped.approvedWorkers}
          </div>
          <div className="mt-2.5 text-[13px] font-bold text-[#0F172A]">
            {t(lang, 'adminKpiApprovedWorkers')}
          </div>
          <div className="mt-1 text-[11.5px] text-[#5A667E] tabular-nums">
            {scoped.availableWorkers} available · {scoped.totalWorkers} registered
          </div>
        </button>

        {/* 3. Pending workers */}
        <button
          type="button"
          onClick={() =>
            onOpenWorkers('pending', t(lang, 'adminKpiPendingWorkers'))
          }
          className="admin-kpi-card p-5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <div className="admin-kpi-icon w-10 h-10 rounded-[12px] bg-[#FEF3C7] text-[#B26A00] flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" />
            </svg>
          </div>
          <div className="mt-4 text-[30px] leading-none font-extrabold text-[#0F172A] tabular-nums tracking-[-0.03em]">
            {scoped.pendingWorkers}
          </div>
          <div className="mt-2.5 text-[13px] font-bold text-[#0F172A]">
            {t(lang, 'adminKpiPendingWorkers')}
          </div>
          <div className="mt-1 text-[11.5px] text-[#5A667E] tabular-nums">
            {scoped.rejectedWorkers} rejected
          </div>
        </button>

        {/* 4. Pending requests */}
        <button
          type="button"
          onClick={() =>
            onOpenRequests('Pending', t(lang, 'adminKpiPendingRequests'))
          }
          className="admin-kpi-card p-5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <div className="admin-kpi-icon w-10 h-10 rounded-[12px] bg-[#F3EEFF] text-[#5B2FC9] flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="13" y2="17" />
            </svg>
          </div>
          <div className="mt-4 text-[30px] leading-none font-extrabold text-[#0F172A] tabular-nums tracking-[-0.03em]">
            {scoped.pendingRequests}
          </div>
          <div className="mt-2.5 text-[13px] font-bold text-[#0F172A]">
            {t(lang, 'adminKpiPendingRequests')}
          </div>
          <div className="mt-1 text-[11.5px] text-[#5A667E] tabular-nums">
            {scoped.pricedRequests} priced · {scoped.confirmedRequests} confirmed
          </div>
        </button>

        {/* 5. Completed jobs */}
        <button
          type="button"
          onClick={() =>
            onOpenRequests('Paid', t(lang, 'adminKpiCompletedJobs'))
          }
          className="admin-kpi-card p-5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <div className="admin-kpi-icon w-10 h-10 rounded-[12px] bg-[#E6F6F1] text-[#0B8F6E] flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <polyline points="8.5 12.5 11 15 15.5 9.5" />
            </svg>
          </div>
          <div className="mt-4 text-[30px] leading-none font-extrabold text-[#0F172A] tabular-nums tracking-[-0.03em]">
            {scoped.completedJobs}
          </div>
          <div className="mt-2.5 text-[13px] font-bold text-[#0F172A]">
            {t(lang, 'adminKpiCompletedJobs')}
          </div>
          <div className="mt-1 text-[11.5px] text-[#5A667E] tabular-nums">
            {scoped.paidJobs} paid · {scoped.activeJobs} active
          </div>
        </button>

        {/* 6. Unpaid jobs */}
        <button
          type="button"
          onClick={() => onOpenPayments(t(lang, 'adminKpiUnpaidJobs'))}
          className="admin-kpi-card p-5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        >
          <div className="admin-kpi-icon w-10 h-10 rounded-[12px] bg-[#FFE4E6] text-[#E11D48] flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <line x1="2" y1="10" x2="22" y2="10" />
            </svg>
          </div>
          <div className="mt-4 text-[28px] sm:text-[30px] leading-none font-extrabold text-[#0F172A] tabular-nums tracking-[-0.03em]">
            {formatCompactBDT(scoped.unpaidAmount)}
          </div>
          <div className="mt-2.5 text-[13px] font-bold text-[#0F172A]">
            {t(lang, 'adminKpiUnpaidJobs')}
          </div>
          <div className="mt-1 text-[11.5px] text-[#5A667E] tabular-nums">
            {scoped.unpaidJobs} {scoped.unpaidJobs === 1 ? 'job' : 'jobs'} ·{' '}
            {formatCompactBDT(scoped.totalRevenue)} paid
          </div>
        </button>
      </section>

      {/* 4. MAIN TWO-COLUMN GRID (1.7fr / 1fr, 20px gap) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.7fr_1fr] gap-5 items-start">
        {/* LEFT COLUMN: Priority Operations Queue + Recent Admin Actions */}
        <div className="space-y-5 min-w-0">
          {/* Priority operations queue */}
          <section className="admin-corp-card rounded-[20px] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="text-[16.5px] font-extrabold text-[#0F172A]">
                  {t(lang, 'adminQueueTitle')}
                </h2>
                <span className="text-[12px] font-medium text-[#5A667E]">
                  {t(lang, 'adminQueueSub')}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onOpenRequests('')}
                className="text-[12.5px] font-bold text-[#2563EB] hover:text-[#1D4ED8] transition-colors cursor-pointer whitespace-nowrap tabular-nums"
              >
                {allQueueRows.length} open · {t(lang, 'adminViewAll')} →
              </button>
            </div>

            {/* Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filter priority operations queue"
              className="mt-4 flex flex-wrap items-center gap-2"
            >
              {queueFilterTabs.map((tab) => {
                const active = queueFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setQueueFilter(tab.id)}
                    className={`admin-filter-tab px-3.5 py-1.5 rounded-full text-[12px] font-bold whitespace-nowrap cursor-pointer ${
                      active
                        ? 'admin-filter-tab-active bg-[#1E3A8A] text-white shadow-[0_4px_12px_rgba(30,58,138,0.24)]'
                        : 'bg-[#F1F5F9] text-[#5A667E]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Queue Rows */}
            {visibleQueueRows.length === 0 ? (
              <div className="mt-5 py-10 px-4 text-center rounded-[14px] bg-[#F8FAFC]">
                <div className="w-10 h-10 rounded-xl bg-[#E6F6F1] text-[#0B8F6E] flex items-center justify-center mx-auto mb-2.5">
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </div>
                <p className="text-[13px] font-bold text-[#0F172A]">
                  No open tasks in this view
                </p>
                <p className="text-[12px] text-[#5A667E] mt-0.5">
                  All matching payments, quotes, verifications, and assignments are up to date.
                </p>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {visibleQueueRows.map((row) => (
                  <div
                    key={row.id}
                    className="admin-queue-row py-3.5 px-2.5 -mx-2.5 rounded-[14px] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div
                        className={`admin-row-avatar w-10 h-10 rounded-[12px] flex items-center justify-center text-[13px] font-extrabold shrink-0 ${row.avatarClass}`}
                      >
                        {row.initials}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-bold text-[#0F172A] truncate">
                            {row.name}
                          </span>
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${row.badgeClass}`}
                          >
                            {row.badgeLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[12px] text-[#5A667E] truncate tabular-nums">
                          {row.subtitle}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={row.onAction}
                      className={`admin-btn h-9 min-w-[92px] px-4 rounded-[10px] text-[12.5px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${row.ctaClass}`}
                    >
                      {row.ctaLabel}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent admin actions (REQUIRED) */}
          <section className="admin-corp-card rounded-[20px] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="text-[16.5px] font-extrabold text-[#0F172A]">
                  {t(lang, 'adminActionsTitle')}
                </h2>
                <span className="text-[12px] font-medium text-[#5A667E]">
                  {t(lang, 'adminActionsSub')}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setFullLogOpen(true)}
                className="text-[12.5px] font-bold text-[#2563EB] hover:text-[#1D4ED8] transition-colors cursor-pointer whitespace-nowrap"
              >
                {t(lang, 'adminViewFullLog')} →
              </button>
            </div>

            {timelineEntries.length === 0 ? (
              <p className="mt-4 text-[12.5px] text-[#5A667E]">
                Approvals, price quotes, dispatch SMS, and payment confirmations appear here automatically.
              </p>
            ) : (
              <ol className="mt-5 relative space-y-1">
                {timelineEntries.slice(0, 5).map((entry, idx, arr) => {
                  const isLast = idx === arr.length - 1;
                  const iconTone =
                    entry.tone === 'green'
                      ? 'bg-[#E6F6F1] text-[#0B8F6E]'
                      : entry.tone === 'amber'
                        ? 'bg-[#FEF3C7] text-[#B26A00]'
                        : entry.tone === 'violet'
                          ? 'bg-[#F3EEFF] text-[#5B2FC9]'
                          : 'bg-[#EAF1FF] text-[#2563EB]';

                  return (
                    <li
                      key={entry.id}
                      className="admin-timeline-item relative flex items-start justify-between gap-3 py-2.5 px-2.5 -mx-2.5 rounded-[14px]"
                    >
                      {/* Thin vertical connecting line */}
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[26px] top-[46px] bottom-[-10px] w-[1.5px] bg-slate-200/90"
                        />
                      )}

                      <div className="flex items-start gap-3.5 min-w-0">
                        <span
                          className={`admin-row-avatar relative z-10 w-[34px] h-[34px] rounded-full flex items-center justify-center shrink-0 ring-4 ring-white ${iconTone}`}
                        >
                          {renderTimelineIcon(entry.tone)}
                        </span>
                        <div className="min-w-0 pt-0.5">
                          <div className="text-[13px] font-bold text-[#0F172A] leading-snug">
                            {entry.title}
                          </div>
                          <div className="text-[12px] text-[#5A667E] mt-0.5 truncate">
                            {entry.detail}
                          </div>
                        </div>
                      </div>

                      <span className="text-[11.5px] font-medium text-[#5A667E] whitespace-nowrap shrink-0 tabular-nums pt-0.5">
                        {formatRelativeTime(entry.createdAt)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: Payments Snapshot + Dispatch SMS Log */}
        <div className="space-y-5 min-w-0">
          {/* Payments snapshot (SVG Donut Chart) */}
          <section className="admin-corp-card rounded-[20px] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16.5px] font-extrabold text-[#0F172A]">
                {t(lang, 'adminPaymentsSnapTitle')}
              </h2>
              <button
                type="button"
                onClick={onOpenPayments}
                className="text-[12.5px] font-bold text-[#2563EB] hover:text-[#1D4ED8] transition-colors cursor-pointer whitespace-nowrap"
              >
                {t(lang, 'adminOpenLink')} →
              </button>
            </div>

            <div className="mt-5 flex items-center gap-6">
              {/* Inline SVG Donut */}
              <div className="relative w-[112px] h-[112px] shrink-0 flex items-center justify-center">
                <svg
                  className="w-full h-full -rotate-90"
                  viewBox="0 0 112 112"
                  role="img"
                  aria-label={`${collectedPct}% of payments collected`}
                >
                  {/* Remaining / Outstanding track in soft red */}
                  <circle
                    cx="56"
                    cy="56"
                    r={donutRadius}
                    fill="none"
                    stroke="#FBD5DC"
                    strokeWidth="13"
                  />
                  {/* Collected arc in green */}
                  {collectedPct > 0 && (
                    <circle
                      cx="56"
                      cy="56"
                      r={donutRadius}
                      fill="none"
                      stroke="#0B8F6E"
                      strokeWidth="13"
                      strokeLinecap="round"
                      strokeDasharray={`${collectedStroke} ${donutCircumference}`}
                    />
                  )}
                </svg>
                <span className="absolute text-[20px] font-extrabold text-[#0F172A] tabular-nums tracking-[-0.02em]">
                  {collectedPct}%
                </span>
              </div>

              {/* Structured Legend */}
              <div className="space-y-4 min-w-0">
                <div>
                  <div className="flex items-center gap-2 text-[12px] font-medium text-[#5A667E]">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full bg-[#0B8F6E] shrink-0"
                    />
                    <span>{t(lang, 'adminCollectedLabel')}</span>
                  </div>
                  <div className="mt-0.5 text-[20px] font-extrabold text-[#0F172A] tabular-nums tracking-[-0.02em]">
                    {formatCompactBDT(scoped.totalRevenue)}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-2 text-[12px] font-medium text-[#5A667E]">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full bg-[#F48FA3] shrink-0"
                    />
                    <span>{t(lang, 'adminOutstandingLabel')}</span>
                  </div>
                  <div className="mt-0.5 text-[20px] font-extrabold text-[#0F172A] tabular-nums tracking-[-0.02em]">
                    {formatCompactBDT(scoped.unpaidAmount)}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Dispatch SMS log */}
          <section className="admin-corp-card rounded-[20px] p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[16.5px] font-extrabold text-[#0F172A]">
                  {t(lang, 'adminSmsLogTitle')}
                </h2>
                <span className="text-[12px] font-medium text-[#5A667E] tabular-nums">
                  {scoped.filteredSms.length} {t(lang, 'adminSentSuffix')}
                </span>
              </div>
            </div>

            {scoped.filteredSms.length === 0 ? (
              <div className="mt-4 py-8 px-4 text-center rounded-[14px] bg-[#F8FAFC]">
                <p className="text-[12.5px] font-semibold text-[#5A667E]">
                  No dispatch SMS messages sent in this period yet.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-4 max-h-[380px] overflow-y-auto pr-1">
                {scoped.filteredSms.slice(0, 10).map((sms) => (
                  <div key={sms.id} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="font-extrabold text-[#0F172A] tabular-nums">
                        {sms.phone}
                      </span>
                      <span className="text-[11.5px] font-medium text-[#5A667E] tabular-nums">
                        {formatRelativeTime(sms.sentAt)} ·{' '}
                        {new Date(sms.sentAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {/* Light-blue chat bubble with flat top-left corner */}
                    <div className="bg-[#EAF1FF] text-[#1E3A8A] rounded-tl-[4px] rounded-tr-[16px] rounded-br-[16px] rounded-bl-[16px] px-4 py-3 text-[12.5px] leading-relaxed">
                      {sms.message}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* FULL ADMIN ACTIVITY LOG MODAL (wired to "View full log →") */}
      {fullLogOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4 modal-backdrop-in"
          role="dialog"
          aria-modal="true"
          aria-label="Full Admin Activity Log"
          onClick={() => setFullLogOpen(false)}
        >
          <div
            className="bg-white rounded-[20px] max-w-2xl w-full max-h-[82vh] flex flex-col shadow-[0_24px_60px_rgba(15,23,42,0.22)] modal-panel-in overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-[17px] font-extrabold text-[#0F172A]">
                  {t(lang, 'adminActionsTitle')}
                </h2>
                <p className="text-[12px] text-[#5A667E] mt-0.5 tabular-nums">
                  {adminLogs.length > 0
                    ? `${adminLogs.length} recorded admin actions`
                    : `${timelineEntries.length} recent operational events`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFullLogOpen(false)}
                aria-label="Close activity log"
                className="w-8 h-8 rounded-[10px] bg-slate-100 hover:bg-slate-200 text-[#0F172A] flex items-center justify-center cursor-pointer transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              {timelineEntries.length === 0 ? (
                <p className="text-center text-[13px] text-[#5A667E] py-8">
                  No admin actions recorded yet.
                </p>
              ) : (
                <ol className="space-y-2">
                  {timelineEntries.map((entry) => {
                    const iconTone =
                      entry.tone === 'green'
                        ? 'bg-[#E6F6F1] text-[#0B8F6E]'
                        : entry.tone === 'amber'
                          ? 'bg-[#FEF3C7] text-[#B26A00]'
                          : entry.tone === 'violet'
                            ? 'bg-[#F3EEFF] text-[#5B2FC9]'
                            : 'bg-[#EAF1FF] text-[#2563EB]';
                    return (
                      <li
                        key={entry.id}
                        className="flex items-start justify-between gap-3 p-3 rounded-[14px] bg-[#F8FAFC]"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${iconTone}`}
                          >
                            {renderTimelineIcon(entry.tone)}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-[#0F172A]">
                              {entry.title}
                            </div>
                            <div className="text-[12px] text-[#5A667E] mt-0.5 break-words">
                              {entry.detail}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11.5px] font-semibold text-[#5A667E] tabular-nums">
                            {formatRelativeTime(entry.createdAt)}
                          </div>
                          <div className="text-[10.5px] text-slate-400 tabular-nums mt-0.5">
                            {new Date(entry.createdAt).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-100 bg-[#F8FAFC] flex items-center justify-between text-[12px] text-[#5A667E]">
              <span className="tabular-nums">
                Total collected revenue: {formatBDT(stats.totalRevenue)}
              </span>
              <button
                type="button"
                onClick={() => setFullLogOpen(false)}
                className="admin-btn px-4 py-2 rounded-[10px] bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white text-[12px] font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
