import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import type {
  AdminStats,
  EnrichedRequest,
  Lang,
  PublicUser,
} from '../types';

interface AdminTopBarProps {
  lang: Lang;
  stats: AdminStats;
  requests: EnrichedRequest[];
  workers: PublicUser[];
  users: PublicUser[];
  adminUser?: PublicUser | null;
  onToggleLang?: (next: Lang) => void;
  onNavigate?: (route: string) => void;
  onLogout?: () => void;
  onOpenMobileSidebar?: () => void;
  onOpenRequest: (req: EnrichedRequest) => void;
  onOpenWorker: (worker: PublicUser) => void;
  onOpenUser: (searchQuery: string) => void;
  backToOverviewLabel?: string | null;
  onBackToOverview?: () => void;
  onNavigatePending: (
    target: 'pending_requests' | 'assign' | 'pending_workers' | 'payments'
  ) => void;
}

export function AdminTopBar({
  lang,
  stats,
  requests,
  workers,
  users,
  adminUser,
  onToggleLang,
  onNavigate,
  onLogout,
  onOpenMobileSidebar,
  onOpenRequest,
  onOpenWorker,
  onOpenUser,
  backToOverviewLabel,
  onBackToOverview,
  onNavigatePending,
}: AdminTopBarProps) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [panelMenuOpen, setPanelMenuOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const panelMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (
        panelMenuRef.current &&
        !panelMenuRef.current.contains(e.target as Node)
      ) {
        setPanelMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setPanelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const normalizedQuery = query.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!normalizedQuery) {
      return {
        requests: [] as EnrichedRequest[],
        workers: [] as PublicUser[],
        customers: [] as PublicUser[],
      };
    }

    const matchedRequests = requests
      .filter((r) => {
        const hay =
          `${r.id} ${r.customerName} ${r.customerPhone} ${r.serviceNameEn} ${r.serviceNameBn} ${r.areaNameEn} ${r.problem} ${r.status}`.toLowerCase();
        return hay.includes(normalizedQuery);
      })
      .slice(0, 4);

    const matchedWorkers = workers
      .filter((w) => {
        const hay =
          `${w.name} ${w.phone} ${w.nidNumber ?? ''} ${w.areaNameEn ?? ''} ${w.approvalStatus ?? ''}`.toLowerCase();
        return hay.includes(normalizedQuery);
      })
      .slice(0, 3);

    const matchedCustomers = users
      .filter((u) => {
        if (u.role !== 'customer') return false;
        const hay = `${u.name} ${u.phone} ${u.address}`.toLowerCase();
        return hay.includes(normalizedQuery);
      })
      .slice(0, 3);

    return {
      requests: matchedRequests,
      workers: matchedWorkers,
      customers: matchedCustomers,
    };
  }, [normalizedQuery, requests, workers, users]);

  const totalMatches =
    searchResults.requests.length +
    searchResults.workers.length +
    searchResults.customers.length;

  const pendingActionCount =
    stats.pendingRequests +
    stats.pendingWorkers +
    stats.confirmedRequests +
    stats.awaitingPayments;

  const notifications = [
    {
      key: 'pending_workers' as const,
      count: stats.pendingWorkers,
      label:
        stats.pendingWorkers === 1
          ? '1 worker pending NID verification'
          : `${stats.pendingWorkers} workers pending NID verification`,
      tint: 'bg-[#F3EEFF] text-[#5B2FC9]',
      kind: 'shield' as const,
    },
    {
      key: 'pending_requests' as const,
      count: stats.pendingRequests,
      label:
        stats.pendingRequests === 1
          ? '1 request awaiting price quote'
          : `${stats.pendingRequests} requests awaiting price quote`,
      tint: 'bg-[#FEF3C7] text-[#B26A00]',
      kind: 'clock' as const,
    },
    {
      key: 'assign' as const,
      count: stats.confirmedRequests,
      label:
        stats.confirmedRequests === 1
          ? '1 confirmed job awaiting assignment'
          : `${stats.confirmedRequests} confirmed jobs awaiting assignment`,
      tint: 'bg-[#EAF1FF] text-[#2563EB]',
      kind: 'briefcase' as const,
    },
    {
      key: 'payments' as const,
      count: stats.awaitingPayments,
      label:
        stats.awaitingPayments === 1
          ? '1 payment awaiting confirmation'
          : `${stats.awaitingPayments} payments awaiting confirmation`,
      tint: 'bg-[#FFE4E6] text-[#E11D48]',
      kind: 'card' as const,
    },
  ].filter((item) => item.count > 0);

  return (
    <header className="py-3 space-y-2 bg-transparent">
      {backToOverviewLabel && onBackToOverview && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBackToOverview}
            className="admin-btn inline-flex items-center gap-2 px-3 py-1.5 rounded-[10px] bg-white border border-slate-200/90 text-[#0F172A] hover:text-[#2563EB] hover:border-[#2563EB]/40 text-[12px] font-bold shadow-[0_1px_2px_rgba(15,23,42,0.04)] whitespace-nowrap cursor-pointer"
          >
            <svg
              className="w-3.5 h-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
            <span>{t(lang, 'adminBackToOverview')}</span>
            <span className="text-[#5A667E] font-medium hidden sm:inline">
              · {backToOverviewLabel}
            </span>
          </button>
        </div>
      )}

      <div className="min-h-[44px] flex flex-wrap items-center justify-between gap-3">
      {/* Left: Mobile Drawer Trigger + 42px White Search Input */}
      <div className="flex items-center gap-3 flex-1 min-w-[220px] max-w-[430px]">
        {onOpenMobileSidebar && (
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open navigation menu"
            className="lg:hidden h-[42px] w-[42px] shrink-0 rounded-[12px] bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.05),0_6px_16px_rgba(15,23,42,0.05)] flex items-center justify-center hover:text-[#2563EB] transition-colors cursor-pointer"
          >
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
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="18" x2="20" y2="18" />
            </svg>
          </button>
        )}

        <div ref={searchRef} className="relative flex-1">
          <svg
            className="w-4 h-4 text-[#5A667E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
            placeholder={t(lang, 'adminSearchPlaceholder')}
            aria-label={t(lang, 'adminSearchPlaceholder')}
            className="w-full h-[42px] pl-10 pr-9 text-[13px] text-[#0F172A] placeholder:text-[#5A667E] bg-white border border-transparent rounded-[12px] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.05)] focus:outline-none focus:border-[#2563EB] focus:ring-[3px] focus:ring-[#2563EB]/20 transition-all duration-200"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSearchOpen(false);
              }}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5A667E] hover:text-[#0F172A] cursor-pointer"
            >
              <svg
                className="w-3.5 h-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}

          {searchOpen && normalizedQuery.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-2 z-50 bg-white rounded-[16px] shadow-[0_4px_12px_rgba(15,23,42,0.08),0_18px_38px_rgba(15,23,42,0.14)] overflow-hidden border border-slate-100">
              {totalMatches === 0 ? (
                <div className="p-4 text-center text-xs text-[#5A667E]">
                  No matching requests, workers, or customers for &ldquo;{query}
                  &rdquo;.
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {searchResults.requests.length > 0 && (
                    <div className="p-2">
                      <div className="px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[#5A667E]">
                        Requests
                      </div>
                      {searchResults.requests.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            onOpenRequest(r);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-[#EAF1FF]/60 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-[#0F172A] truncate">
                              {r.customerName} ·{' '}
                              {lang === 'bn' ? r.serviceNameBn : r.serviceNameEn}
                            </div>
                            <div className="text-[11.5px] text-[#5A667E] truncate">
                              {r.problem}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-[#2563EB] whitespace-nowrap shrink-0">
                            {r.status}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.workers.length > 0 && (
                    <div className="p-2">
                      <div className="px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[#5A667E]">
                        Workers
                      </div>
                      {searchResults.workers.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            onOpenWorker(w);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-[#EAF1FF]/60 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-[#0F172A] truncate">
                              {w.name}
                            </div>
                            <div className="text-[11.5px] text-[#5A667E] tabular-nums">
                              {w.phone}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-[#0B8F6E] capitalize shrink-0">
                            {w.approvalStatus}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.customers.length > 0 && (
                    <div className="p-2">
                      <div className="px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[#5A667E]">
                        Customers
                      </div>
                      {searchResults.customers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            onOpenUser(c.name || c.phone);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-[10px] hover:bg-[#EAF1FF]/60 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-[#0F172A] truncate">
                              {c.name}
                            </div>
                            <div className="text-[11.5px] text-[#5A667E] tabular-nums">
                              {c.phone}
                            </div>
                          </div>
                          <span className="text-[11px] font-medium text-[#5A667E] shrink-0">
                            Customer
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Language Toggle + Pending Pill Button + Open Panel Primary Button */}
      <div className="flex items-center gap-2.5 shrink-0">
        {onToggleLang && (
          <div
            role="group"
            aria-label="Language switcher"
            className="inline-flex items-center p-1 h-[40px] bg-white rounded-[12px] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_16px_rgba(15,23,42,0.05)]"
          >
            <button
              type="button"
              onClick={() => onToggleLang('en')}
              className={`px-3 h-full rounded-[9px] text-[12px] font-bold transition-all duration-200 whitespace-nowrap cursor-pointer ${
                lang === 'en'
                  ? 'bg-[#1E3A8A] text-white shadow-[0_2px_8px_rgba(30,58,138,0.28)]'
                  : 'text-[#5A667E] hover:text-[#0F172A]'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => onToggleLang('bn')}
              className={`px-3 h-full rounded-[9px] text-[12px] font-bold transition-all duration-200 whitespace-nowrap cursor-pointer ${
                lang === 'bn'
                  ? 'bg-[#1E3A8A] text-white shadow-[0_2px_8px_rgba(30,58,138,0.28)]'
                  : 'text-[#5A667E] hover:text-[#0F172A]'
              }`}
            >
              বাংলা
            </button>
          </div>
        )}

        {/* Pending Count Dropdown */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setPanelMenuOpen(false);
              setNotifOpen((v) => !v);
            }}
            aria-label={`${t(lang, 'adminPendingBtn')} (${pendingActionCount})`}
            aria-expanded={notifOpen}
            className="admin-btn h-[40px] inline-flex items-center gap-2 px-3.5 rounded-[12px] bg-white text-[#0F172A] text-[12.5px] font-bold shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_16px_rgba(15,23,42,0.05)] whitespace-nowrap cursor-pointer"
          >
            <span>{t(lang, 'adminPendingBtn')}</span>
            <span
              className={`inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                pendingActionCount > 0
                  ? 'bg-[#E11D48] text-white'
                  : 'bg-slate-200 text-[#5A667E]'
              }`}
            >
              {pendingActionCount}
            </span>
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-full mt-2 z-50 w-80 bg-white rounded-[16px] shadow-[0_4px_14px_rgba(15,23,42,0.08),0_18px_38px_rgba(15,23,42,0.14)] border border-slate-100 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <span className="text-[13px] font-extrabold text-[#0F172A]">
                  Pending Operations
                </span>
                <span className="text-[11.5px] font-semibold text-[#5A667E] tabular-nums">
                  {pendingActionCount} open
                </span>
              </div>

              {notifications.length === 0 ? (
                <div className="p-5 text-center">
                  <div className="w-9 h-9 rounded-xl bg-[#E6F6F1] text-[#0B8F6E] flex items-center justify-center mx-auto mb-2">
                    <svg
                      className="w-4 h-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <p className="text-[13px] font-bold text-[#0F172A]">
                    All caught up
                  </p>
                  <p className="text-[11.5px] text-[#5A667E] mt-0.5">
                    No pending verifications, quotes, or payments right now.
                  </p>
                </div>
              ) : (
                <div className="p-2 divide-y divide-slate-100">
                  {notifications.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onNavigatePending(item.key);
                      }}
                      className="w-full text-left px-2.5 py-2.5 rounded-[10px] hover:bg-[#F7FAFF] flex items-center gap-3 transition-colors cursor-pointer"
                    >
                      <span
                        className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${item.tint}`}
                      >
                        {item.kind === 'clock' && (
                          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" />
                            <polyline points="12 7 12 12 15 14" />
                          </svg>
                        )}
                        {item.kind === 'shield' && (
                          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 3l7 4v5c0 5-3.5 8-7 9-3.5-1-7-4-7-9V7l7-4z" />
                            <polyline points="9 12 11 14 15 10" />
                          </svg>
                        )}
                        {item.kind === 'briefcase' && (
                          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="2" y="7" width="20" height="14" rx="2" />
                            <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                          </svg>
                        )}
                        {item.kind === 'card' && (
                          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="2" y="5" width="20" height="14" rx="2" />
                            <line x1="2" y1="10" x2="22" y2="10" />
                          </svg>
                        )}
                      </span>
                      <span className="text-[12.5px] font-semibold text-[#0F172A] leading-snug">
                        {item.label}
                      </span>
                    </button>
                  ))}
                  {stats.unpaidJobs > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onNavigatePending('payments');
                      }}
                      className="w-full text-left px-2.5 py-2.5 rounded-[10px] hover:bg-[#F7FAFF] flex items-center gap-3 transition-colors cursor-pointer"
                    >
                      <span className="w-8 h-8 rounded-[10px] bg-[#FFE4E6] text-[#E11D48] flex items-center justify-center shrink-0">
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <line x1="12" y1="8" x2="12" y2="12" />
                          <line x1="12" y1="16" x2="12.01" y2="16" />
                        </svg>
                      </span>
                      <span className="text-[12.5px] font-semibold text-[#0F172A] leading-snug">
                        {stats.unpaidJobs === 1
                          ? '1 completed job still unpaid'
                          : `${stats.unpaidJobs} completed jobs still unpaid`}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Open Panel Quick Workspace Menu (Home / Go Project / Sign Out) */}
        <div ref={panelMenuRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setNotifOpen(false);
              setPanelMenuOpen((v) => !v);
            }}
            aria-expanded={panelMenuOpen}
            className="admin-btn h-[40px] px-4 rounded-[12px] bg-[#1E3A8A] hover:bg-[#1D4ED8] text-white text-[12.5px] font-bold shadow-[0_4px_14px_rgba(30,58,138,0.28)] whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
          >
            <span>{t(lang, 'adminOpenPanelBtn')}</span>
          </button>

          {panelMenuOpen && (
            <div className="absolute right-0 top-full mt-2 z-50 w-56 bg-white rounded-[16px] shadow-[0_4px_14px_rgba(15,23,42,0.08),0_18px_38px_rgba(15,23,42,0.14)] border border-slate-100 overflow-hidden p-2">
              {adminUser && (
                <div className="px-3 py-2 mb-1 border-b border-slate-100">
                  <div className="text-[12.5px] font-extrabold text-[#0F172A] truncate">
                    {adminUser.name}
                  </div>
                  <div className="text-[11px] text-[#5A667E] tabular-nums">
                    Admin · {adminUser.phone}
                  </div>
                </div>
              )}

              {onNavigate && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPanelMenuOpen(false);
                      onNavigate('/');
                    }}
                    className="w-full text-left px-3 py-2 rounded-[10px] hover:bg-[#EAF1FF] text-[#0F172A] hover:text-[#1D4ED8] text-[12.5px] font-semibold flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 10.5L12 3l9 7.5" />
                      <path d="M5 9.5V20h14V9.5" />
                    </svg>
                    <span>{t(lang, 'navHome')}</span>
                  </button>

                </>
              )}

              {onLogout && (
                <div className="mt-1 pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setPanelMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full text-left px-3 py-2 rounded-[10px] hover:bg-[#FFE4E6]/70 text-[#E11D48] text-[12.5px] font-bold flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                      <polyline points="16 17 21 12 16 7" />
                      <line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                    <span>{t(lang, 'navLogout')}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>
    </header>
  );
}
