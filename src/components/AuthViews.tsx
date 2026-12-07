import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
  User as UserIcon,
  Wrench,
} from 'lucide-react';
import { areaName, serviceName, t } from '../i18n';
import { ApiError, apiRequest } from '../lib/api';
import {
  fileToDataUrl,
  isLikelyImageFile,
  processUploadedImage,
} from '../lib/imageTools';
import type {
  AreaItem,
  Lang,
  PublicUser,
  ServiceItem,
  UserRole,
} from '../types';

export interface AuthHubProps {
  lang: Lang;
  services: ServiceItem[];
  areas: AreaItem[];
  adminSetupAvailable: boolean;
  initialRole?: UserRole;
  initialMode?: 'login' | 'register';
  onAuthSuccess: (user: PublicUser, message: string, token?: string) => void;
  onClearFlash?: () => void;
  onNavigate: (route: string) => void;
}

const BD_PHONE_RE = /^01\d{9}$/;

function toAsciiDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x09e6 + 48)
  );
}

function normalizeClientPhone(raw: string): string {
  const trimmed = toAsciiDigits(raw).trim();
  if (trimmed.toLowerCase() === 'admin') return 'admin';
  const digits = trimmed.replace(/[\s\-()]/g, '');
  if (digits.startsWith('+8801') && digits.length === 14) return digits.slice(3);
  if (digits.startsWith('8801') && digits.length === 13) return digits.slice(2);
  if (digits.length === 10 && digits.startsWith('1')) return `0${digits}`;
  return digits;
}

type FieldErrors = Record<string, string>;

export function AuthHubView({
  lang,
  services,
  areas,
  adminSetupAvailable,
  initialRole = 'customer',
  initialMode = 'login',
  onAuthSuccess,
  onClearFlash,
  onNavigate,
}: AuthHubProps) {
  const [activeRole, setActiveRole] = useState<UserRole>(initialRole);
  const [mode, setMode] = useState<'login' | 'register' | 'claim-admin'>(
    initialRole === 'admin' ? 'login' : initialMode
  );

  // Per-field and form-level inline errors (always rendered right inside the form!)
  const [errors, setErrors] = useState<FieldErrors>({});

  // Password visibility toggles
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [showRegPass, setShowRegPass] = useState(false);
  const [showClaimPin, setShowClaimPin] = useState(false);

  // Unified Sign In State
  const [loginPhone, setLoginPhone] = useState(
    initialRole === 'admin' ? 'admin' : ''
  );
  const [loginPassword, setLoginPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // First-Run Admin Secret PIN Claim State
  const [claimPin, setClaimPin] = useState('');
  const [claimPinConfirm, setClaimPinConfirm] = useState('');
  const [claimingAdmin, setClaimingAdmin] = useState(false);

  // Customer Registration State
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custPassword, setCustPassword] = useState('');
  const [custConfirmPassword, setCustConfirmPassword] = useState('');
  const [regCustLoading, setRegCustLoading] = useState(false);

  // Worker Registration State
  const [wkName, setWkName] = useState('');
  const [wkPhone, setWkPhone] = useState('');
  const [wkAreaId, setWkAreaId] = useState(areas[0]?.id || '');
  const [wkAddress, setWkAddress] = useState('');
  const [wkPassword, setWkPassword] = useState('');
  const [wkConfirmPassword, setWkConfirmPassword] = useState('');
  const [wkNidPhoto, setWkNidPhoto] = useState<File | null>(null);
  const [wkNidPreview, setWkNidPreview] = useState<string | null>(null);
  const [wkProfilePhoto, setWkProfilePhoto] = useState<File | null>(null);
  const [wkProfilePreview, setWkProfilePreview] = useState<string | null>(null);
  const [wkSkills, setWkSkills] = useState<string[]>([]);
  const [wkExp, setWkExp] = useState('2');
  const [wkHistory, setWkHistory] = useState('');
  const [regWkLoading, setRegWkLoading] = useState(false);
  const [processingNid, setProcessingNid] = useState(false);
  const [processingProfile, setProcessingProfile] = useState(false);
  const workerFormRef = useRef<HTMLFormElement | null>(null);
  const formAlertRef = useRef<HTMLDivElement | null>(null);
  const nidPreviewRef = useRef<string | null>(null);
  const profilePreviewRef = useRef<string | null>(null);

  useEffect(() => {
    setActiveRole(initialRole);
    setMode(initialRole === 'admin' ? 'login' : initialMode);
    setErrors({});
    if (initialRole === 'admin') {
      setLoginPhone('admin');
    } else if (loginPhone === 'admin') {
      setLoginPhone('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRole, initialMode]);

  useEffect(() => {
    if (!wkAreaId && areas[0]) setWkAreaId(areas[0].id);
  }, [areas, wkAreaId]);

  // Revoke object URLs strictly on unmount (never when the other preview changes)
  useEffect(() => {
    return () => {
      if (nidPreviewRef.current) URL.revokeObjectURL(nidPreviewRef.current);
      if (profilePreviewRef.current) URL.revokeObjectURL(profilePreviewRef.current);
    };
  }, []);

  const clearFieldError = (field: string) => {
    setErrors((prev) => {
      if (!prev[field] && !prev.form) return prev;
      const next = { ...prev };
      delete next[field];
      delete next.form;
      return next;
    });
  };

  const selectRole = (role: UserRole) => {
    setErrors({});
    onClearFlash?.();
    setActiveRole(role);
    if (role === 'admin') {
      setMode('login');
      setLoginPhone('admin');
      onNavigate('/login?role=admin');
    } else {
      if (loginPhone === 'admin') setLoginPhone('');
      if (mode === 'claim-admin') {
        setMode('login');
        onNavigate(`/login?role=${role}`);
      } else if (mode === 'register') {
        onNavigate(
          role === 'customer' ? '/register/customer' : '/register/worker'
        );
      } else {
        onNavigate(`/login?role=${role}`);
      }
    }
  };

  const selectMode = (nextMode: 'login' | 'register' | 'claim-admin') => {
    setErrors({});
    onClearFlash?.();
    setMode(nextMode);
    if (nextMode === 'register' && activeRole !== 'admin') {
      onNavigate(
        activeRole === 'customer' ? '/register/customer' : '/register/worker'
      );
    } else if (nextMode === 'login') {
      onNavigate(`/login?role=${activeRole}`);
    }
  };

  const handleFileChange = async (
    e: ChangeEvent<HTMLInputElement>,
    kind: 'nid' | 'profile'
  ) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0] || null;
    const fieldKey = kind === 'nid' ? 'nidPhoto' : 'profilePhoto';
    clearFieldError(fieldKey);

    if (!file) return;
    if (!isLikelyImageFile(file)) {
      inputEl.value = '';
      setErrors((prev) => ({
        ...prev,
        [fieldKey]: 'Please select a valid image file (JPG, PNG, or WEBP).',
      }));
      return;
    }

    if (kind === 'nid') setProcessingNid(true);
    else setProcessingProfile(true);

    try {
      const processed = await processUploadedImage(file, kind);
      if (processed.size > 10 * 1024 * 1024) {
        setErrors((prev) => ({
          ...prev,
          [fieldKey]: 'Image must be smaller than 10 MB.',
        }));
        return;
      }
      const previewUrl = URL.createObjectURL(processed);
      if (kind === 'nid') {
        if (nidPreviewRef.current) URL.revokeObjectURL(nidPreviewRef.current);
        nidPreviewRef.current = previewUrl;
        setWkNidPhoto(processed);
        setWkNidPreview(previewUrl);
      } else {
        if (profilePreviewRef.current) {
          URL.revokeObjectURL(profilePreviewRef.current);
        }
        profilePreviewRef.current = previewUrl;
        setWkProfilePhoto(processed);
        setWkProfilePreview(previewUrl);
      }
    } catch {
      setErrors((prev) => ({
        ...prev,
        [fieldKey]: 'Could not read that image. Please choose a JPG or PNG photo.',
      }));
    } finally {
      inputEl.value = '';
      if (kind === 'nid') setProcessingNid(false);
      else setProcessingProfile(false);
    }
  };

  // ---------------- SUBMIT: UNIFIED SIGN IN ----------------
  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    onClearFlash?.();
    const nextErrors: FieldErrors = {};
    const phoneVal = normalizeClientPhone(loginPhone);

    if (!phoneVal) {
      nextErrors.phone =
        activeRole === 'admin'
          ? 'Admin ID is required (default: admin).'
          : 'Enter your registered 11-digit phone number.';
    }
    if (!loginPassword) {
      nextErrors.password =
        activeRole === 'admin'
          ? 'Enter your Admin password or secret PIN.'
          : 'Enter your account password.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setLoggingIn(true);
    setErrors({});
    try {
      const data = await apiRequest<{ user: PublicUser; token?: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: { phone: phoneVal, password: loginPassword },
        }
      );
      onAuthSuccess(data.user, `Signed in as ${data.user.name}.`, data.token);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors({ [err.field || 'form']: err.message });
      } else {
        setErrors({ form: 'Unable to sign in right now. Please try again.' });
      }
    } finally {
      setLoggingIn(false);
    }
  };

  // ---------------- SUBMIT: FIRST-RUN ADMIN SECRET PIN SETUP ----------------
  const handleClaimAdmin = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: FieldErrors = {};
    if (claimPin.trim().length < 4) {
      nextErrors.secretPin =
        'Secret PIN or password must be at least 4 characters.';
    }
    if (claimPin !== claimPinConfirm) {
      nextErrors.secretPinConfirm = 'Secret PIN entries do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setClaimingAdmin(true);
    setErrors({});
    try {
      const data = await apiRequest<{ user: PublicUser; token?: string }>(
        '/api/auth/claim-admin',
        {
          method: 'POST',
          body: { secretPin: claimPin.trim() },
        }
      );
      onAuthSuccess(
        data.user,
        'Admin secret PIN saved! Welcome to the Admin Operations Desk.',
        data.token
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors({ [err.field || 'form']: err.message });
      } else {
        setErrors({ form: 'Could not configure Admin secret PIN.' });
      }
    } finally {
      setClaimingAdmin(false);
    }
  };

  // ---------------- SUBMIT: CUSTOMER SIGN UP ----------------
  const handleCustomerRegister = async (e: FormEvent) => {
    e.preventDefault();
    onClearFlash?.();
    const nextErrors: FieldErrors = {};
    const normPhone = normalizeClientPhone(custPhone);

    if (custName.trim().length < 2) {
      nextErrors.name = 'Enter your full name (at least 2 characters).';
    }
    if (!BD_PHONE_RE.test(normPhone)) {
      nextErrors.phone =
        'Enter a valid 11-digit BD mobile number (e.g. 01712345678).';
    }
    if (custAddress.trim().length < 2) {
      nextErrors.address = 'Enter your street address in Sylhet.';
    }
    if (custPassword.length < 6) {
      nextErrors.password = 'Password must be at least 6 characters.';
    }
    if (custPassword !== custConfirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setRegCustLoading(true);
    setErrors({});
    try {
      const data = await apiRequest<{ user: PublicUser; token?: string }>(
        '/api/auth/register-customer',
        {
          method: 'POST',
          body: {
            name: custName.trim(),
            phone: normPhone,
            address: custAddress.trim(),
            password: custPassword,
          },
        }
      );
      onAuthSuccess(
        data.user,
        'Customer account created! You can now submit a service request.',
        data.token
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors({ [err.field || 'form']: err.message });
      } else {
        setErrors({ form: 'Registration failed. Please try again.' });
      }
    } finally {
      setRegCustLoading(false);
    }
  };

  // ---------------- SUBMIT: WORKER REGISTRATION WITH NID ----------------
  const toggleSkill = (id: string) => {
    clearFieldError('skills');
    setWkSkills((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  };

  const scrollToFirstWorkerError = (fieldKeys: string[]) => {
    const firstKey = fieldKeys.find((k) => k !== 'form');
    if (!firstKey || !workerFormRef.current) return;
    const el = workerFormRef.current.querySelector<HTMLElement>(
      `[data-field="${firstKey}"]`
    );
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleWorkerRegister = async (e: FormEvent) => {
    e.preventDefault();
    onClearFlash?.();
    if (processingNid || processingProfile) {
      setErrors({
        form: 'Please wait a moment while your photo finishes preparing.',
      });
      return;
    }
    const nextErrors: FieldErrors = {};
    const normPhone = normalizeClientPhone(wkPhone);
    const cleanExp = toAsciiDigits(wkExp).trim() || '0';

    if (wkName.trim().length < 2) {
      nextErrors.name = 'Full name is required (at least 2 characters).';
    }
    if (!BD_PHONE_RE.test(normPhone)) {
      nextErrors.phone = 'Enter a valid 11-digit BD mobile number (01XXXXXXXXX).';
    }
    if (wkAddress.trim().length < 2) {
      nextErrors.address = 'Enter your street address in Sylhet.';
    }
    if (wkPassword.length < 6) {
      nextErrors.password = 'Password must be at least 6 characters.';
    }
    if (wkPassword !== wkConfirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    if (!wkNidPhoto) {
      nextErrors.nidPhoto = 'Upload a clear photo of your National ID card.';
    }
    if (wkSkills.length === 0) {
      nextErrors.skills = 'Select at least one technician trade skill.';
    }
    if (wkHistory.trim().length < 2) {
      nextErrors.workHistory = 'Write a brief summary of your repair experience.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      scrollToFirstWorkerError(Object.keys(nextErrors));
      return;
    }

    setRegWkLoading(true);
    setErrors({});
    let regResult: { user: PublicUser; token?: string } | null = null;
    try {
      const nidPhotoDataUrl = await fileToDataUrl(wkNidPhoto!);
      const profilePhotoDataUrl = wkProfilePhoto
        ? await fileToDataUrl(wkProfilePhoto)
        : undefined;

      regResult = await apiRequest<{ user: PublicUser; token?: string }>(
        '/api/auth/register-worker',
        {
          method: 'POST',
          retries: 1,
          body: {
            name: wkName.trim(),
            phone: normPhone,
            areaId: wkAreaId || areas[0]?.id || '',
            address: wkAddress.trim(),
            password: wkPassword,
            nidPhotoDataUrl,
            ...(profilePhotoDataUrl ? { profilePhotoDataUrl } : {}),
            skills: wkSkills,
            experienceYears: cleanExp,
            workHistory: wkHistory.trim(),
          },
        }
      );
    } catch (err) {
      if (err instanceof ApiError) {
        const key = err.field || 'form';
        setErrors({ [key]: err.message });
        if (key !== 'form') {
          scrollToFirstWorkerError([key]);
        } else {
          setTimeout(() => {
            formAlertRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            });
          }, 40);
        }
      } else {
        setErrors({
          form:
            err instanceof Error && err.message
              ? err.message
              : 'Worker registration failed. Please try again.',
        });
        setTimeout(() => {
          formAlertRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }, 40);
      }
      return;
    } finally {
      setRegWkLoading(false);
    }

    if (regResult?.user) {
      onAuthSuccess(
        regResult.user,
        'Application received! Your account is pending Admin NID approval.',
        regResult.token
      );
    }
  };

  const roleSidebar: Record<
    UserRole,
    { heading: string; lead: string; criteria: string[]; footnote: string }
  > = {
    customer: {
      heading: t(lang, 'custCriteriaTitle'),
      lead: t(lang, 'custCriteriaDesc'),
      criteria: [
        'Full name and 11-digit BD mobile number (01XXXXXXXXX)',
        'Sylhet street address and account password (6+ characters)',
        'Instant account activation — no NID upload required',
        'Fixed company pricing with Accept or Cancel control',
      ],
      footnote:
        'Use the same phone and password anytime to track requests, confirm prices, submit payments, and rate completed jobs.',
    },
    worker: {
      heading: t(lang, 'workerCriteriaTitle'),
      lead: t(lang, 'workerCriteriaDesc'),
      criteria: [
        'Personal details, primary Sylhet thana, and account password (6+ characters)',
        'Clear National ID (NID) card photo for Admin verification',
        'Optional profile photo, selected trade skills, and years of experience',
        'Admin NID approval required before job assignments unlock',
      ],
      footnote:
        'Your NID photo is stored privately and viewable strictly by ServiceHub Administrators for identity verification.',
    },
    admin: {
      heading: t(lang, 'adminCriteriaTitle'),
      lead: t(lang, 'adminCriteriaDesc'),
      criteria: [
        'Company operations account using Admin ID ("admin")',
        'Protected by your Admin Secret PIN / ADMIN_PASSWORD',
        'Public registration disabled — internal operations only',
        'Full control over NID approvals, pricing, SMS dispatch, and payments',
      ],
      footnote: adminSetupAvailable
        ? 'First-time setup is open: you can claim your own Admin Secret PIN right from this panel, or configure ADMIN_PASSWORD in your environment.'
        : 'Admin credentials are locked and hashed on the server. You can update your Secret PIN anytime inside Admin Settings.',
    },
  };

  const info = roleSidebar[activeRole];

  const inputClass = (field: string, mono = false) =>
    `w-full px-3.5 py-2.5 text-sm ${
      mono ? 'font-mono' : ''
    } bg-white border rounded-lg transition-colors focus:outline-none focus:ring-2 ${
      errors[field]
        ? 'border-red-500 focus:ring-red-200'
        : 'border-slate-300 focus:border-[#0D9488] focus:ring-[#0D9488]/25'
    }`;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Brand & Role Criteria Panel */}
        <aside className="lg:col-span-5 bg-[#0F2544] text-white p-7 sm:p-9 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-[#5EEAD4]">
              {activeRole === 'customer'
                ? t(lang, 'roleCustomer')
                : activeRole === 'worker'
                ? t(lang, 'roleWorker')
                : t(lang, 'roleAdmin')}
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {info.heading}
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              {info.lead}
            </p>

            <div className="mt-8 pt-6 border-t border-slate-700/80">
              <h2 className="text-xs font-semibold text-[#FACC15] mb-3.5">
                Requirements &amp; Eligibility
              </h2>
              <ul className="space-y-3 text-sm text-slate-200">
                {info.criteria.map((line) => (
                  <li key={line} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#5EEAD4] shrink-0 mt-0.5" />
                    <span className="leading-snug">{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-700/80 flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
            <Lock className="w-4 h-4 text-[#FACC15] shrink-0 mt-0.5" />
            <span>{info.footnote}</span>
          </div>
        </aside>

        {/* Right Interactive Auth Workspace */}
        <section className="lg:col-span-7 p-6 sm:p-9">
          {/* Role Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
            <button
              type="button"
              onClick={() => selectRole('customer')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeRole === 'customer'
                  ? 'bg-white text-[#0F2544] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F2544]'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{t(lang, 'roleCustomer')}</span>
            </button>
            <button
              type="button"
              onClick={() => selectRole('worker')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeRole === 'worker'
                  ? 'bg-white text-[#0D9488] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F2544]'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 shrink-0" />
              <span>{t(lang, 'roleWorker')}</span>
            </button>
            <button
              type="button"
              onClick={() => selectRole('admin')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeRole === 'admin'
                  ? 'bg-[#0F2544] text-[#FACC15] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F2544]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{t(lang, 'roleAdmin')}</span>
            </button>
          </div>

          {/* Sub-mode Switcher */}
          <div className="mt-6 border-b border-slate-200 flex items-center gap-6">
            <button
              type="button"
              onClick={() => selectMode('login')}
              className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'login'
                  ? 'border-[#0F2544] text-[#0F2544]'
                  : 'border-transparent text-slate-500 hover:text-[#0F2544]'
              }`}
            >
              {t(lang, 'tabSignIn')}
            </button>

            {activeRole !== 'admin' && (
              <button
                type="button"
                onClick={() => selectMode('register')}
                className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'register'
                    ? 'border-[#0D9488] text-[#0D9488]'
                    : 'border-transparent text-slate-500 hover:text-[#0F2544]'
                }`}
              >
                {activeRole === 'worker'
                  ? t(lang, 'tabWorkerRegister')
                  : t(lang, 'tabRegister')}
              </button>
            )}

            {activeRole === 'admin' && adminSetupAvailable && (
              <button
                type="button"
                onClick={() => selectMode('claim-admin')}
                className={`inline-flex items-center gap-1.5 pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'claim-admin'
                    ? 'border-[#0D9488] text-[#0D9488]'
                    : 'border-transparent text-slate-500 hover:text-[#0F2544]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Set Secret PIN</span>
              </button>
            )}
          </div>

          {/* Inline Form-Level Error Alert (inside the form card, never far at the top!) */}
          {errors.form && (
            <div
              ref={formAlertRef}
              role="alert"
              className="mt-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-[#991B1B] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{errors.form}</span>
            </div>
          )}

          {/* ==================== MODE: UNIFIED SIGN IN ==================== */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} noValidate className="mt-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#0F2544]">
                  {activeRole === 'admin'
                    ? 'Admin Operations Sign In'
                    : activeRole === 'worker'
                    ? 'Technician Sign In'
                    : 'Customer Sign In'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t(lang, 'unifiedLoginNote')}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1.5">
                  {activeRole === 'admin' ? 'Admin ID' : t(lang, 'phoneLabel')}
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  value={loginPhone}
                  onChange={(e) => {
                    setLoginPhone(e.target.value);
                    clearFieldError('phone');
                  }}
                  placeholder={
                    activeRole === 'admin' ? 'admin' : '017XXXXXXXX'
                  }
                  className={inputClass('phone', true)}
                />
                {errors.phone && (
                  <p className="mt-1.5 text-xs font-medium text-[#DC2626] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errors.phone}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1.5">
                  {activeRole === 'admin'
                    ? 'Admin Password / Secret PIN'
                    : t(lang, 'passwordLabel')}
                </label>
                <div className="relative">
                  <input
                    type={showLoginPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    placeholder={
                      activeRole === 'admin'
                        ? 'Enter your Admin password or secret PIN'
                        : 'Enter your password'
                    }
                    className={`${inputClass('password')} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPass((v) => !v)}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-[#0F2544] cursor-pointer"
                    aria-label={showLoginPass ? 'Hide password' : 'Show password'}
                  >
                    {showLoginPass ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1.5 text-xs font-medium text-[#DC2626] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errors.password}</span>
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loggingIn}
                className="w-full py-2.5 px-4 bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-[#0F2544] font-semibold text-sm rounded-lg transition-colors cursor-pointer"
              >
                {loggingIn ? 'Signing in...' : t(lang, 'signInBtn')}
              </button>

              {activeRole === 'worker' && (
                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>New technician? Apply with your NID to join ServiceHub.</span>
                  <button
                    type="button"
                    onClick={() => selectMode('register')}
                    className="font-semibold text-[#0D9488] hover:text-[#0F2544] whitespace-nowrap cursor-pointer"
                  >
                    Apply as Technician →
                  </button>
                </div>
              )}

              {activeRole === 'customer' && (
                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>Need a home repair in Sylhet?</span>
                  <button
                    type="button"
                    onClick={() => selectMode('register')}
                    className="font-semibold text-[#0D9488] hover:text-[#0F2544] whitespace-nowrap cursor-pointer"
                  >
                    Create Customer Account →
                  </button>
                </div>
              )}

              {activeRole === 'admin' && adminSetupAvailable && (
                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-600">
                  <span>Want to sign in with your own secret PIN?</span>
                  <button
                    type="button"
                    onClick={() => selectMode('claim-admin')}
                    className="font-semibold text-[#0D9488] hover:text-[#0F2544] whitespace-nowrap cursor-pointer"
                  >
                    Set Secret PIN →
                  </button>
                </div>
              )}
            </form>
          )}

          {/* ==================== MODE: FIRST-RUN ADMIN SECRET PIN SETUP ==================== */}
          {mode === 'claim-admin' && activeRole === 'admin' && adminSetupAvailable && (
            <form onSubmit={handleClaimAdmin} noValidate className="mt-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#0F2544]">
                  Set Your Admin Secret PIN
                </h2>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Choose a private Secret PIN or password for the <span className="font-mono font-semibold">admin</span> account. Once saved, it is hashed securely on the server and this one-time setup locks automatically.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1.5">
                  New Admin Secret PIN / Password (min 4 chars)
                </label>
                <div className="relative">
                  <input
                    type={showClaimPin ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={claimPin}
                    onChange={(e) => {
                      setClaimPin(e.target.value);
                      clearFieldError('secretPin');
                    }}
                    placeholder="Enter your secret PIN or password"
                    className={`${inputClass('secretPin', true)} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowClaimPin((v) => !v)}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-[#0F2544] cursor-pointer"
                    aria-label={showClaimPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showClaimPin ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {errors.secretPin && (
                  <p className="mt-1.5 text-xs font-medium text-[#DC2626] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errors.secretPin}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1.5">
                  Confirm Secret PIN / Password
                </label>
                <input
                  type={showClaimPin ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={claimPinConfirm}
                  onChange={(e) => {
                    setClaimPinConfirm(e.target.value);
                    clearFieldError('secretPinConfirm');
                  }}
                  placeholder="Re-enter your secret PIN"
                  className={inputClass('secretPinConfirm', true)}
                />
                {errors.secretPinConfirm && (
                  <p className="mt-1.5 text-xs font-medium text-[#DC2626] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errors.secretPinConfirm}</span>
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={claimingAdmin}
                className="w-full py-2.5 px-4 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white font-semibold text-sm rounded-lg transition-colors cursor-pointer"
              >
                {claimingAdmin ? 'Saving PIN...' : 'Save Secret PIN & Enter Admin Panel'}
              </button>
            </form>
          )}

          {/* ==================== MODE: CUSTOMER REGISTRATION ==================== */}
          {mode === 'register' && activeRole === 'customer' && (
            <form
              onSubmit={handleCustomerRegister}
              noValidate
              className="mt-6 space-y-4"
            >
              <div>
                <h2 className="text-lg font-bold text-[#0F2544]">
                  {t(lang, 'custRegTitle')}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {t(lang, 'custRegSub')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'fullNameLabel')}
                  </label>
                  <input
                    type="text"
                    value={custName}
                    onChange={(e) => {
                      setCustName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="e.g. Mahmudul Hasan"
                    className={inputClass('name')}
                  />
                  {errors.name && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'phoneLabel')}
                  </label>
                  <input
                    type="tel"
                    value={custPhone}
                    onChange={(e) => {
                      setCustPhone(e.target.value);
                      clearFieldError('phone');
                    }}
                    placeholder="017XXXXXXXX"
                    className={inputClass('phone', true)}
                  />
                  {errors.phone && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.phone}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1">
                  {t(lang, 'addressLabel')}
                </label>
                <input
                  type="text"
                  value={custAddress}
                  onChange={(e) => {
                    setCustAddress(e.target.value);
                    clearFieldError('address');
                  }}
                  placeholder="House, Road, Area, Sylhet"
                  className={inputClass('address')}
                />
                {errors.address && (
                  <p className="mt-1 text-xs font-medium text-[#DC2626]">
                    {errors.address}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'passwordLabel')} ({t(lang, 'passwordMin6Hint')})
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={custPassword}
                      onChange={(e) => {
                        setCustPassword(e.target.value);
                        clearFieldError('password');
                      }}
                      className={`${inputClass('password')} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((v) => !v)}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-[#0F2544] cursor-pointer"
                      aria-label={showRegPass ? 'Hide password' : 'Show password'}
                    >
                      {showRegPass ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.password}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    Confirm Password
                  </label>
                  <input
                    type={showRegPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={custConfirmPassword}
                    onChange={(e) => {
                      setCustConfirmPassword(e.target.value);
                      clearFieldError('confirmPassword');
                    }}
                    className={inputClass('confirmPassword')}
                  />
                  {errors.confirmPassword && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.confirmPassword}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={regCustLoading}
                className="w-full py-2.5 px-4 bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-[#0F2544] font-semibold text-sm rounded-lg transition-colors cursor-pointer"
              >
                {regCustLoading ? 'Creating account...' : t(lang, 'createAccountBtn')}
              </button>
            </form>
          )}

          {/* ==================== MODE: WORKER REGISTRATION ==================== */}
          {mode === 'register' && activeRole === 'worker' && (
            <form
              ref={workerFormRef}
              onSubmit={handleWorkerRegister}
              noValidate
              className="mt-6 space-y-4"
            >
              <div>
                <h2 className="text-lg font-bold text-[#0F2544]">
                  {t(lang, 'workerRegTitle')}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {t(lang, 'workerRegSub')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div data-field="name">
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'fullNameLabel')}
                  </label>
                  <input
                    type="text"
                    value={wkName}
                    onChange={(e) => {
                      setWkName(e.target.value);
                      clearFieldError('name');
                    }}
                    className={inputClass('name')}
                  />
                  {errors.name && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.name}
                    </p>
                  )}
                </div>

                <div data-field="phone">
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'phoneLabel')}
                  </label>
                  <input
                    type="tel"
                    value={wkPhone}
                    onChange={(e) => {
                      setWkPhone(e.target.value);
                      clearFieldError('phone');
                    }}
                    placeholder="018XXXXXXXX"
                    className={inputClass('phone', true)}
                  />
                  {errors.phone && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.phone}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'areaLabel')}
                  </label>
                  <select
                    value={wkAreaId || areas[0]?.id || ''}
                    onChange={(e) => setWkAreaId(e.target.value)}
                    className={inputClass('areaId')}
                  >
                    {areas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {areaName(lang, a)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'experienceLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={wkExp}
                    onChange={(e) => setWkExp(e.target.value)}
                    className={inputClass('experienceYears', true)}
                  />
                </div>
              </div>

              <div data-field="address">
                <label className="block text-sm font-medium text-[#0F2544] mb-1">
                  {t(lang, 'addressLabel')}
                </label>
                <input
                  type="text"
                  value={wkAddress}
                  onChange={(e) => {
                    setWkAddress(e.target.value);
                    clearFieldError('address');
                  }}
                  placeholder="Road, Neighborhood, Sylhet"
                  className={inputClass('address')}
                />
                {errors.address && (
                  <p className="mt-1 text-xs font-medium text-[#DC2626]">
                    {errors.address}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div data-field="password">
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'passwordLabel')} ({t(lang, 'passwordMin6Hint')})
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={wkPassword}
                      onChange={(e) => {
                        setWkPassword(e.target.value);
                        clearFieldError('password');
                      }}
                      className={`${inputClass('password')} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((v) => !v)}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-[#0F2544] cursor-pointer"
                      aria-label={showRegPass ? 'Hide password' : 'Show password'}
                    >
                      {showRegPass ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.password}
                    </p>
                  )}
                </div>

                <div data-field="confirmPassword">
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    Confirm Password
                  </label>
                  <input
                    type={showRegPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={wkConfirmPassword}
                    onChange={(e) => {
                      setWkConfirmPassword(e.target.value);
                      clearFieldError('confirmPassword');
                    }}
                    className={inputClass('confirmPassword')}
                  />
                  {errors.confirmPassword && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.confirmPassword}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div data-field="nidPhoto">
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'nidPhotoLabel')}
                  </label>
                  <label
                    className={`flex flex-col items-center justify-center h-32 p-3 border border-dashed rounded-lg cursor-pointer hover:bg-slate-50 transition-colors ${
                      errors.nidPhoto ? 'border-red-500 bg-red-50/40' : 'border-slate-300'
                    }`}
                  >
                    {wkNidPreview ? (
                      <div className="flex flex-col items-center gap-1.5 w-full">
                        <img
                          src={wkNidPreview}
                          alt="NID preview"
                          className="h-20 w-full max-w-[180px] object-cover rounded border border-slate-200"
                        />
                        <span className="text-[11px] font-medium text-[#0D9488]">
                          Click to replace NID photo
                        </span>
                      </div>
                    ) : (
                      <div className="py-2 text-center">
                        <Upload className="w-4 h-4 text-slate-400 mx-auto" />
                        <span className="mt-1 block text-xs text-slate-600">
                          {processingNid
                            ? 'Processing NID image...'
                            : 'Upload NID (JPG/PNG)'}
                        </span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/*,.jpg,.jpeg,.png,.webp,.jfif,.heic"
                      onChange={(e) => handleFileChange(e, 'nid')}
                      className="sr-only"
                    />
                  </label>
                  {errors.nidPhoto && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.nidPhoto}
                    </p>
                  )}
                </div>

                <div data-field="profilePhoto">
                  <label className="block text-sm font-medium text-[#0F2544] mb-1">
                    {t(lang, 'profilePhotoLabel')}{' '}
                    <span className="text-[11px] font-normal text-slate-500">
                      (Fixed 300×300 · Optional)
                    </span>
                  </label>
                  <label
                    className={`flex flex-col items-center justify-center h-32 p-3 border border-dashed rounded-lg cursor-pointer hover:bg-slate-50 transition-colors ${
                      errors.profilePhoto ? 'border-red-500 bg-red-50/40' : 'border-slate-300'
                    }`}
                  >
                    {wkProfilePreview ? (
                      <div className="flex flex-col items-center gap-1.5">
                        <img
                          src={wkProfilePreview}
                          alt="Profile preview"
                          className="w-20 h-20 aspect-square object-cover rounded-lg border border-slate-200 shrink-0"
                        />
                        <span className="text-[11px] font-medium text-[#0D9488]">
                          300×300 fitted · Click to replace
                        </span>
                      </div>
                    ) : (
                      <div className="py-2 text-center">
                        <Upload className="w-4 h-4 text-slate-400 mx-auto" />
                        <span className="mt-1 block text-xs text-slate-600">
                          {processingProfile
                            ? 'Fitting to 300×300...'
                            : 'Upload Photo (auto-cropped 300×300)'}
                        </span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/*,.jpg,.jpeg,.png,.webp,.jfif,.heic"
                      onChange={(e) => handleFileChange(e, 'profile')}
                      className="sr-only"
                    />
                  </label>
                  {errors.profilePhoto && (
                    <p className="mt-1 text-xs font-medium text-[#DC2626]">
                      {errors.profilePhoto}
                    </p>
                  )}
                </div>
              </div>

              <div data-field="skills">
                <label className="block text-sm font-medium text-[#0F2544] mb-1.5">
                  {t(lang, 'skillsLabel')}
                </label>
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 gap-2 p-3.5 bg-[#F8FAFC] border rounded-lg ${
                    errors.skills ? 'border-red-500' : 'border-slate-200'
                  }`}
                >
                  {services.map((svc) => (
                    <label
                      key={svc.id}
                      className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={wkSkills.includes(svc.id)}
                        onChange={() => toggleSkill(svc.id)}
                        className="w-4 h-4 accent-[#0D9488] rounded"
                      />
                      <span>{serviceName(lang, svc)}</span>
                    </label>
                  ))}
                </div>
                {errors.skills && (
                  <p className="mt-1 text-xs font-medium text-[#DC2626]">
                    {errors.skills}
                  </p>
                )}
              </div>

              <div data-field="workHistory">
                <label className="block text-sm font-medium text-[#0F2544] mb-1">
                  {t(lang, 'workHistoryLabel')}
                </label>
                <textarea
                  rows={3}
                  value={wkHistory}
                  onChange={(e) => {
                    setWkHistory(e.target.value);
                    clearFieldError('workHistory');
                  }}
                  placeholder="Describe your repair workshops, residential jobs, and tools..."
                  className={inputClass('workHistory')}
                />
                {errors.workHistory && (
                  <p className="mt-1 text-xs font-medium text-[#DC2626]">
                    {errors.workHistory}
                  </p>
                )}
              </div>

              {/* Inline field validation summary right beside the Submit button */}
              {Object.entries(errors).filter(([key]) => key !== 'form').length > 0 && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#991B1B] space-y-1"
                >
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
                    <span>Please fix the following fields before submitting:</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {Object.entries(errors)
                      .filter(([key]) => key !== 'form')
                      .map(([key, msg]) => (
                        <li key={key}>{msg}</li>
                      ))}
                  </ul>
                </div>
              )}

              <button
                type="submit"
                disabled={regWkLoading || processingNid || processingProfile}
                className="w-full py-2.5 px-4 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white font-semibold text-sm rounded-lg transition-colors cursor-pointer"
              >
                {processingNid || processingProfile
                  ? 'Preparing photo...'
                  : regWkLoading
                  ? 'Submitting application...'
                  : t(lang, 'submitApplicationBtn')}
              </button>

              <div className="pt-2 text-center text-xs text-slate-600">
                Already submitted your application?{' '}
                <button
                  type="button"
                  onClick={() => selectMode('login')}
                  className="font-semibold text-[#0D9488] hover:text-[#0F2544] cursor-pointer"
                >
                  Sign in as Technician →
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
