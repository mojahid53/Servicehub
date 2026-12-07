import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cloud, CloudOff, X } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthHubView } from './components/AuthViews';
import { CustomerPanel } from './components/CustomerPanel';
import { GoProjectView } from './components/GoProjectView';
import { HomePage } from './components/HomePage';
import { WorkerPanel } from './components/WorkerPanel';
import { useFirebaseCloud } from './context/FirebaseContext';
import { t } from './i18n';
import {
  apiRequest,
  clearMemorySessionToken,
  setMemorySessionToken,
} from './lib/api';
import type {
  AreaItem,
  BootstrapPayload,
  EnrichedReview,
  FlashMessage,
  Lang,
  PublicUser,
  ServiceItem,
  UserRole,
} from './types';

function parseRoute(rawUrl: string): { path: string; roleParam?: UserRole } {
  const [rawPath, rawSearch] = rawUrl.split('?');
  const clean = rawPath.replace(/\/+$/, '') || '/';
  const valid = [
    '/',
    '/login',
    '/register/customer',
    '/register/worker',
    '/customer',
    '/worker',
    '/admin',
    '/go-project',
  ];
  const path = valid.includes(clean) ? clean : '/';
  const params = new URLSearchParams(rawSearch || '');
  const r = params.get('role');
  const roleParam: UserRole | undefined =
    r === 'customer' || r === 'worker' || r === 'admin' ? r : undefined;
  return { path, roleParam };
}

export default function App() {
  const {
    firebaseUser,
    isCloudAdmin,
    cloudServices,
    cloudAreas,
    cloudReviews,
    cloudSettings,
    syncStatus,
    connectGoogleCloud,
    disconnectGoogleCloud,
    hydrateAdminCloud,
  } = useFirebaseCloud();

  const [locationState, setLocationState] = useState<{
    path: string;
    roleParam?: UserRole;
  }>(() => parseRoute(window.location.pathname + window.location.search));
  const route = locationState.path;
  const [user, setUser] = useState<PublicUser | null>(null);
  const [lang, setLang] = useState<Lang>('en');
  const [serverServices, setServerServices] = useState<ServiceItem[]>([]);
  const [serverAreas, setServerAreas] = useState<AreaItem[]>([]);
  const [serverReviews, setServerReviews] = useState<EnrichedReview[]>([]);
  const [companyPaymentNumber, setCompanyPaymentNumber] =
    useState('01700-112233');
  const [publicStats, setPublicStats] = useState({
    verifiedWorkers: 0,
    completedJobs: 0,
    areasCovered: 10,
    servicesOffered: 7,
  });
  const [adminSetupAvailable, setAdminSetupAvailable] = useState(false);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [flash, setFlash] = useState<FlashMessage | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Click-to-book pre-selection from Homepage Services / Sylhet Areas cards
  const [bookingPreset, setBookingPreset] = useState<{
    serviceId?: string;
    areaId?: string;
  } | null>(null);

  // Track one-time automatic cloud hydration per admin session
  const hydratedSessionKeyRef = useRef<string | null>(null);
  const sessionEpochRef = useRef(0);
  const [cloudHydrationVersion, setCloudHydrationVersion] = useState(0);

  const showFlash = useCallback(
    (type: FlashMessage['type'], text: string) => {
      setFlash({ id: String(Date.now()), type, text });
    },
    []
  );

  const clearFlash = useCallback(() => {
    setFlash(null);
  }, []);

  const navigate = useCallback((nextUrl: string) => {
    const parsed = parseRoute(nextUrl);
    const finalUrl = parsed.roleParam
      ? `${parsed.path}?role=${parsed.roleParam}`
      : parsed.path;
    if (window.location.pathname + window.location.search !== finalUrl) {
      window.history.pushState({}, '', finalUrl);
    }
    setLocationState(parsed);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const loadBootstrap = useCallback(async (preserveAuthIfMissing = false) => {
    const reqEpoch = sessionEpochRef.current;
    try {
      const [data, pubRev] = await Promise.all([
        apiRequest<BootstrapPayload>('/api/bootstrap'),
        apiRequest<{ reviews: EnrichedReview[] }>('/api/public/reviews').catch(
          () => ({ reviews: [] })
        ),
      ]);
      if (reqEpoch === sessionEpochRef.current) {
        setUser((prev) =>
          data.user ? data.user : preserveAuthIfMissing ? prev : null
        );
      }
      setLang(data.lang);
      setServerServices(data.services);
      setServerAreas(data.areas);
      setServerReviews(pubRev.reviews || []);
      setCompanyPaymentNumber(data.companyPaymentNumber);
      setPublicStats(data.publicStats);
      setAdminSetupAvailable(Boolean(data.adminSetupAvailable));
    } catch {
      // keep fallback state
    } finally {
      setBootstrapped(true);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // Automatically restore permanently saved cloud records whenever Admin is connected with Google
  useEffect(() => {
    if (user?.role !== 'admin' || !isCloudAdmin || !firebaseUser?.uid) return;
    const key = `${user.id}:${firebaseUser.uid}`;
    if (hydratedSessionKeyRef.current === key) return;
    hydratedSessionKeyRef.current = key;

    hydrateAdminCloud()
      .then((mode) => {
        if (mode) {
          loadBootstrap();
          setCloudHydrationVersion((v) => v + 1);
        }
      })
      .catch(() => {
        // Error already recorded in FirebaseContext
      });
  }, [user, isCloudAdmin, firebaseUser, hydrateAdminCloud, loadBootstrap]);

  useEffect(() => {
    const onPop = () =>
      setLocationState(
        parseRoute(window.location.pathname + window.location.search)
      );
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Merge cloud-persisted public catalog & reviews with live server data
  const services = useMemo(
    () => (cloudServices.length > 0 ? cloudServices : serverServices),
    [cloudServices, serverServices]
  );

  const areas = useMemo(
    () => (cloudAreas.length > 0 ? cloudAreas : serverAreas),
    [cloudAreas, serverAreas]
  );

  const mergedReviews = useMemo(() => {
    const byId = new Map<string, EnrichedReview>();
    for (const rv of serverReviews) byId.set(rv.id, rv);
    for (const rv of cloudReviews) byId.set(rv.id, rv);
    return Array.from(byId.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }, [serverReviews, cloudReviews]);

  const effectivePaymentNumber =
    cloudSettings?.companyPaymentNumber || companyPaymentNumber;

  const effectivePublicStats = useMemo(
    () => ({
      verifiedWorkers: Math.max(
        publicStats.verifiedWorkers,
        cloudSettings?.verifiedWorkers || 0
      ),
      completedJobs: Math.max(
        publicStats.completedJobs,
        cloudSettings?.completedJobs || 0
      ),
      areasCovered: areas.length || publicStats.areasCovered,
      servicesOffered: services.length || publicStats.servicesOffered,
    }),
    [publicStats, cloudSettings, areas.length, services.length]
  );

  // Role-based route guard (mirrors Go requireRole middleware)
  useEffect(() => {
    if (!bootstrapped) return;
    const protectedRoles: Record<string, PublicUser['role']> = {
      '/customer': 'customer',
      '/worker': 'worker',
      '/admin': 'admin',
    };
    const requiredRole = protectedRoles[route];
    if (!requiredRole) return;

    if (!user) {
      showFlash('info', 'Please sign in to access that workspace.');
      navigate('/login');
      return;
    }
    if (user.role !== requiredRole) {
      showFlash('error', `Access blocked: your account role is "${user.role}".`);
      navigate(`/${user.role}`);
    }
  }, [bootstrapped, route, user, navigate, showFlash]);

  const handleToggleLang = async (nextLang: Lang) => {
    setLang(nextLang);
    try {
      await apiRequest('/api/lang', { method: 'POST', body: { lang: nextLang } });
    } catch {
      // ignore
    }
  };

  const handleAuthSuccess = (
    authedUser: PublicUser,
    message: string,
    token?: string
  ) => {
    sessionEpochRef.current += 1;
    if (token) {
      setMemorySessionToken(token);
    }
    setUser(authedUser);
    showFlash('success', message);
    navigate(`/${authedUser.role}`);
    void loadBootstrap(true);
  };

  const handleLogout = async () => {
    sessionEpochRef.current += 1;
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearMemorySessionToken();
    hydratedSessionKeyRef.current = null;
    setUser(null);
    showFlash('info', 'You have been signed out.');
    navigate('/');
  };

  const handlePrimaryCta = () => {
    if (user) {
      navigate(`/${user.role}`);
    } else {
      navigate('/register/customer');
    }
  };

  const handleBookWithPreset = (preset: {
    serviceId?: string;
    areaId?: string;
  }) => {
    setBookingPreset(preset);
    if (user?.role === 'customer') {
      navigate('/customer');
    } else if (user) {
      showFlash(
        'info',
        'Sign in with a Customer account to submit a new service booking.'
      );
      navigate(`/${user.role}`);
    } else {
      showFlash(
        'info',
        'Sign in or create a customer account — your selected trade/area is saved for your booking.'
      );
      navigate('/login?role=customer');
    }
  };

  const handleGoogleCloudToggle = async () => {
    if (firebaseUser) {
      await disconnectGoogleCloud();
      hydratedSessionKeyRef.current = null;
      showFlash('info', 'Disconnected Google Cloud Sync.');
      return;
    }
    const signed = await connectGoogleCloud();
    if (signed) {
      showFlash(
        'success',
        `Cloud Save connected as ${signed.email}. Changes now persist permanently in Firebase.`
      );
    }
  };

  const scrollToSection = (hash: string) => {
    if (route !== '/') {
      navigate('/');
      setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' });
    }
    setMobileNavOpen(false);
  };

  const isAdminFullShell = route === '/admin' && user?.role === 'admin';

  return (
    <div
      className={`min-h-screen flex flex-col ${
        isAdminFullShell ? 'bg-[#F1F4F9]' : 'bg-[#F8FAFC]'
      } text-[#0F172A] ${lang === 'bn' ? 'lang-bn' : ''}`}
    >
      {/* Commercial Navbar (#071433) + Slim Sylhet Utility Bar (#0B1F4D) */}
      {!isAdminFullShell && (
      <>
      <header className="sticky top-0 z-40 bg-[#071433] text-white border-b border-white/[0.08] home-commercial-shell">
        <div className="max-w-[1180px] mx-auto px-4 sm:px-6 h-[68px] flex items-center justify-between gap-6">
          {/* Brand: Logo Mark Tile + Wordmark */}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC72C] rounded-lg"
          >
            <span className="w-9 h-9 rounded-[10px] bg-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3">
              <img
                src="/brand/servicehub-mark.png"
                alt=""
                aria-hidden="true"
                className="w-[30px] h-[30px] object-contain"
                draggable={false}
              />
            </span>
            <span className="home-heading text-[18px] font-extrabold tracking-[-0.03em] text-white">
              {t(lang, 'brand')}
            </span>
          </button>

          {/* Centered Single-Line Nav Links with Navy Hover Pill */}
          <nav
            aria-label="Primary navigation"
            className="hidden min-[900px]:flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-200"
          >
            {!user ? (
              <>
                <button
                  type="button"
                  onClick={() => scrollToSection('services')}
                  className="px-3.5 py-2 rounded-[10px] hover:bg-[#132959] hover:text-white transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'navServices')}
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('areas')}
                  className="px-3.5 py-2 rounded-[10px] hover:bg-[#132959] hover:text-white transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'navAreas')}
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('reviews')}
                  className="px-3.5 py-2 rounded-[10px] hover:bg-[#132959] hover:text-white transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'navReviews')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="px-3.5 py-2 rounded-[10px] hover:bg-[#132959] hover:text-white transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'navSignIn')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="px-3.5 py-2 rounded-[10px] hover:bg-[#132959] hover:text-white transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'navHome')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/${user.role}`)}
                  className="px-3.5 py-2 rounded-[10px] hover:bg-[#132959] hover:text-white transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'navDashboard')}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3.5 py-2 rounded-[10px] hover:bg-[#132959] hover:text-[#FFC72C] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'navLogout')}
                </button>
              </>
            )}
          </nav>

          {/* Right CTA + Mobile Menu Toggle */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="home-cta-btn px-4.5 py-2.5 text-[13px] font-extrabold bg-[#FFC72C] hover:bg-[#F5BA14] text-[#071433] rounded-[11px] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user ? t(lang, 'ctaOpenPanel') : t(lang, 'ctaBook')}
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="min-[900px]:hidden w-10 h-10 rounded-[10px] inline-flex items-center justify-center text-slate-200 hover:bg-[#132959] hover:text-white transition-colors cursor-pointer"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileNavOpen}
            >
              {mobileNavOpen ? (
                <svg
                  className="w-5 h-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              ) : (
                <svg
                  className="w-5 h-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="4" y1="6" x2="20" y2="6" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="18" x2="20" y2="18" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="min-[900px]:hidden bg-[#071433] border-t border-white/10 px-4 py-3 space-y-1 text-sm">
            {!user ? (
              <>
                <button
                  type="button"
                  onClick={() => scrollToSection('services')}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-slate-200 hover:bg-[#132959] hover:text-white font-semibold cursor-pointer"
                >
                  {t(lang, 'navServices')}
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('areas')}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-slate-200 hover:bg-[#132959] hover:text-white font-semibold cursor-pointer"
                >
                  {t(lang, 'navAreas')}
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('reviews')}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-slate-200 hover:bg-[#132959] hover:text-white font-semibold cursor-pointer"
                >
                  {t(lang, 'navReviews')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-slate-200 hover:bg-[#132959] hover:text-white font-semibold cursor-pointer"
                >
                  {t(lang, 'navSignIn')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/register/worker')}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-[#2DD4BF] hover:bg-[#132959] font-semibold cursor-pointer"
                >
                  {t(lang, 'heroSecondaryCta')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-slate-200 hover:bg-[#132959] font-semibold cursor-pointer"
                >
                  {t(lang, 'navHome')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/${user.role}`)}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-slate-200 hover:bg-[#132959] font-semibold cursor-pointer"
                >
                  {t(lang, 'navDashboard')}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="block w-full text-left px-3 py-2.5 rounded-lg text-[#FFC72C] hover:bg-[#132959] font-semibold cursor-pointer"
                >
                  {t(lang, 'navLogout')}
                </button>
              </>
            )}
          </div>
        )}
      </header>

      {/* Slim Bar (#0B1F4D): Sylhet Division status + Account/Cloud + Yellow Active Language Toggle */}
      <div className="bg-[#0B1F4D] border-b border-white/[0.08] text-slate-200 home-commercial-shell">
        <div className="max-w-[1180px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className="w-2 h-2 rounded-full bg-[#2DD4BF] shrink-0"
              aria-hidden="true"
            />
            {user ? (
              <div className="flex flex-wrap items-center gap-2 text-slate-200">
                <span className="font-bold text-white">{user.name}</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="capitalize text-[#2DD4BF] font-semibold">
                  {user.role}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="font-mono text-slate-300">{user.phone}</span>
              </div>
            ) : (
              <span className="text-slate-300 font-medium">
                {t(lang, 'utilityTagline')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {user && (
              <button
                type="button"
                onClick={handleGoogleCloudToggle}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] border text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  firebaseUser
                    ? 'bg-[#0D9488]/20 border-[#2DD4BF]/40 text-[#99F6E4] hover:border-[#2DD4BF]'
                    : 'bg-[#FFC72C]/15 border-[#FFC72C]/40 text-[#FFE58F] hover:border-[#FFC72C]'
                }`}
                title={
                  firebaseUser
                    ? `Cloud Save active (${firebaseUser.email}). Click to disconnect.`
                    : 'Connect Google Sign-In to save all changes permanently in Firebase.'
                }
              >
                {firebaseUser ? (
                  <Cloud className="w-3.5 h-3.5 text-[#2DD4BF]" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-[#FFC72C]" />
                )}
                <span>
                  {firebaseUser
                    ? syncStatus === 'syncing'
                      ? 'Saving to Cloud...'
                      : 'Cloud Save Active'
                    : 'Enable Cloud Save'}
                </span>
              </button>
            )}

            <div
              role="group"
              aria-label="Language switcher"
              className="inline-flex items-center p-0.5 bg-[#071433] rounded-[9px] border border-white/10"
            >
              <button
                type="button"
                onClick={() => handleToggleLang('en')}
                className={`px-3 py-1 text-[12px] rounded-[7px] transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                  lang === 'en'
                    ? 'bg-[#FFC72C] text-[#071433] font-extrabold'
                    : 'text-slate-300 hover:text-white font-semibold'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => handleToggleLang('bn')}
                className={`px-3 py-1 text-[12px] rounded-[7px] transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                  lang === 'bn'
                    ? 'bg-[#FFC72C] text-[#071433] font-extrabold'
                    : 'text-slate-300 hover:text-white font-semibold'
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>
        </div>
      </div>
      </>
      )}

      {/* Dismissible Flash Message */}
      {flash && (
        <div
          className={
            isAdminFullShell
              ? 'fixed bottom-5 right-5 z-50 max-w-md w-[calc(100%-2.5rem)]'
              : 'max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4'
          }
        >
          <div
            role="status"
            className={`px-4 py-3 rounded-xl border text-sm font-medium flex items-center justify-between gap-4 shadow-lg ${
              flash.type === 'error'
                ? 'bg-red-50 border-red-200 text-[#991B1B]'
                : flash.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-[#0B5E49]'
                : 'bg-[#EAF1FF] border-[#BFDBFE] text-[#1E3A8A]'
            }`}
          >
            <span>{flash.text}</span>
            <button
              type="button"
              onClick={() => setFlash(null)}
              className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {route === '/' && (
          <HomePage
            lang={lang}
            user={user}
            services={services}
            areas={areas}
            reviews={mergedReviews}
            publicStats={effectivePublicStats}
            onNavigate={navigate}
            onBookWithPreset={handleBookWithPreset}
            contactPhone={effectivePaymentNumber}
          />
        )}

        {(route === '/login' ||
          route === '/register/customer' ||
          route === '/register/worker') && (
          <AuthHubView
            lang={lang}
            services={services}
            areas={areas}
            adminSetupAvailable={adminSetupAvailable}
            initialRole={
              route === '/register/worker'
                ? 'worker'
                : route === '/register/customer'
                ? 'customer'
                : locationState.roleParam || 'customer'
            }
            initialMode={
              route === '/register/customer' || route === '/register/worker'
                ? 'register'
                : 'login'
            }
            onAuthSuccess={handleAuthSuccess}
            onClearFlash={clearFlash}
            onNavigate={navigate}
          />
        )}

        {route === '/customer' && user?.role === 'customer' && (
          <CustomerPanel
            lang={lang}
            user={user}
            services={services}
            areas={areas}
            companyPaymentNumber={effectivePaymentNumber}
            initialPreset={bookingPreset}
            onConsumePreset={() => setBookingPreset(null)}
            onDataMutated={loadBootstrap}
            onUserUpdated={setUser}
            onFlash={showFlash}
          />
        )}

        {route === '/worker' && user?.role === 'worker' && (
          <WorkerPanel
            lang={lang}
            user={user}
            services={services}
            areas={areas}
            onUserUpdated={setUser}
            onFlash={showFlash}
          />
        )}

        {route === '/admin' && user?.role === 'admin' && (
          <AdminPanel
            lang={lang}
            adminUser={user}
            cloudHydrationVersion={cloudHydrationVersion}
            onCatalogChanged={loadBootstrap}
            onToggleLang={handleToggleLang}
            onNavigate={navigate}
            onLogout={handleLogout}
            onFlash={showFlash}
          />
        )}

        {route === '/go-project' && <GoProjectView lang={lang} />}
      </main>

      {/* Commercial Footer (#071433) (hidden in dedicated full-screen Admin shell) */}
      {!isAdminFullShell && (
      <footer className="bg-[#071433] border-t border-white/10 text-slate-300 mt-auto home-commercial-shell">
        <div className="max-w-[1180px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-[12.5px]">
          <div className="text-slate-300 font-medium">
            {t(lang, 'footerLeft')}
          </div>
          <div className="text-slate-400 font-medium text-center sm:text-right">
            {t(lang, 'footerRight')}
          </div>
        </div>
      </footer>
      )}
    </div>
  );
}
