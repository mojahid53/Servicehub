import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  Briefcase,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Phone,
  Play,
  ShieldAlert,
  User as UserIcon,
} from 'lucide-react';
import {
  areaName,
  formatBDT,
  serviceName,
  statusColorClass,
  statusLabel,
  t,
} from '../i18n';
import { ApiError, apiRequest } from '../lib/api';
import { isLikelyImageFile, processUploadedImage } from '../lib/imageTools';
import type {
  AreaItem,
  EnrichedRequest,
  Lang,
  PublicUser,
  ServiceItem,
} from '../types';
import { IssuePhotoViewer } from './IssuePhotoViewer';

interface WorkerPanelProps {
  lang: Lang;
  user: PublicUser;
  services: ServiceItem[];
  areas: AreaItem[];
  onUserUpdated: (user: PublicUser) => void;
  onFlash: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface WorkerDashboardPayload {
  approved: boolean;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  available: boolean;
  activeJobs: EnrichedRequest[];
  history: EnrichedRequest[];
  totalEarnings: number;
}

export function WorkerPanel({
  lang,
  user,
  services,
  areas,
  onUserUpdated,
  onFlash,
}: WorkerPanelProps) {
  const [data, setData] = useState<WorkerDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'jobs' | 'history' | 'profile' | 'security'>(
    'jobs'
  );
  const [showPendingProfileEdit, setShowPendingProfileEdit] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  // Worker profile editor state
  const [profName, setProfName] = useState(user.name || '');
  const [profAreaId, setProfAreaId] = useState(
    user.areaId || areas[0]?.id || ''
  );
  const [profAddress, setProfAddress] = useState(user.address || '');
  const [profExp, setProfExp] = useState(String(user.experienceYears ?? 0));
  const [profHistory, setProfHistory] = useState(user.workHistory || '');
  const [profSkills, setProfSkills] = useState<string[]>(user.skills || []);
  const [profPhotoFile, setProfPhotoFile] = useState<File | null>(null);
  const [profPhotoPreview, setProfPhotoPreview] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const photoPreviewRef = useRef<string | null>(null);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);

  useEffect(() => {
    setProfName(user.name || '');
    setProfAreaId(user.areaId || areas[0]?.id || '');
    setProfAddress(user.address || '');
    setProfExp(String(user.experienceYears ?? 0));
    setProfHistory(user.workHistory || '');
    setProfSkills(user.skills || []);
  }, [user, areas]);

  useEffect(() => {
    return () => {
      if (photoPreviewRef.current) {
        URL.revokeObjectURL(photoPreviewRef.current);
      }
    };
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<WorkerDashboardPayload>(
        '/api/worker/dashboard'
      );
      setData(res);
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Failed to load worker panel.'
      );
    } finally {
      setLoading(false);
    }
  }, [onFlash]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleToggleAvailability = async () => {
    if (!data) return;
    setToggling(true);
    try {
      const res = await apiRequest<{ available: boolean }>(
        '/api/worker/availability',
        { method: 'POST', body: { available: !data.available } }
      );
      setData((prev) => (prev ? { ...prev, available: res.available } : prev));
      onUserUpdated({ ...user, available: res.available });
      onFlash(
        'success',
        res.available
          ? 'You are now marked Available for dispatch.'
          : 'You are now marked Busy. Admin will not assign new jobs.'
      );
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not update availability.'
      );
    } finally {
      setToggling(false);
    }
  };

  const handleStartJob = async (id: string) => {
    setBusyJobId(id);
    try {
      await apiRequest(`/api/worker/jobs/${id}/start`, { method: 'POST' });
      onFlash('success', 'Job status updated to In Progress.');
      await loadDashboard();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not start job.'
      );
    } finally {
      setBusyJobId(null);
    }
  };

  const handleCompleteJob = async (id: string) => {
    setBusyJobId(id);
    try {
      const res = await apiRequest<{ bothCompleted?: boolean }>(
        `/api/worker/jobs/${id}/complete`,
        { method: 'POST' }
      );
      if (res.bothCompleted) {
        onFlash(
          'success',
          'Both you and the customer confirmed completion! Job is now marked Completed (Unpaid).'
        );
      } else {
        onFlash(
          'info',
          'You marked work completed. Waiting for the customer to also confirm completion.'
        );
      }
      await loadDashboard();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not complete job.'
      );
    } finally {
      setBusyJobId(null);
    }
  };

  const handleProfilePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0] || null;
    setProfileError(null);
    setProfileSuccess(null);
    if (!file) return;
    if (!isLikelyImageFile(file)) {
      inputEl.value = '';
      setProfileError('Please choose a valid image file (JPG, PNG, or WEBP).');
      return;
    }
    setProcessingPhoto(true);
    try {
      const cropped = await processUploadedImage(file, 'profile');
      if (cropped.size > 10 * 1024 * 1024) {
        setProfileError('Profile photo must be under 10 MB.');
        return;
      }
      const nextUrl = URL.createObjectURL(cropped);
      if (photoPreviewRef.current) {
        URL.revokeObjectURL(photoPreviewRef.current);
      }
      photoPreviewRef.current = nextUrl;
      setProfPhotoFile(cropped);
      setProfPhotoPreview(nextUrl);
    } finally {
      inputEl.value = '';
      setProcessingPhoto(false);
    }
  };

  const toggleProfileSkill = (sid: string) => {
    setProfileError(null);
    setProfileSuccess(null);
    setProfSkills((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
    );
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    if (processingPhoto) {
      setProfileError('Please wait while your profile photo finishes sizing.');
      return;
    }
    if (profName.trim().length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }
    if (profAddress.trim().length < 4) {
      setProfileError('Enter your full Sylhet street address.');
      return;
    }
    if (profSkills.length === 0) {
      setProfileError('Select at least one technician trade skill.');
      return;
    }
    if (profHistory.trim().length < 5) {
      setProfileError('Work history must be at least 5 characters.');
      return;
    }

    setSavingProfile(true);
    try {
      const formData = new FormData();
      formData.append('name', profName.trim());
      formData.append('areaId', profAreaId || areas[0]?.id || '');
      formData.append('address', profAddress.trim());
      formData.append('experienceYears', profExp || '0');
      formData.append('workHistory', profHistory.trim());
      formData.append('skills', JSON.stringify(profSkills));
      if (profPhotoFile) {
        formData.append('profilePhoto', profPhotoFile);
      }

      const res = await apiRequest<{ user: PublicUser }>('/api/worker/profile', {
        method: 'PUT',
        formData,
      });

      if (photoPreviewRef.current) {
        URL.revokeObjectURL(photoPreviewRef.current);
        photoPreviewRef.current = null;
      }
      setProfPhotoFile(null);
      setProfPhotoPreview(null);
      onUserUpdated(res.user);
      setProfileSuccess('Technician profile saved successfully.');
      onFlash('success', 'Your technician profile has been updated.');
    } catch (err) {
      setProfileError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Could not update your profile.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPassError(null);
    setPassSuccess(null);
    if (!currentPassword) {
      setPassError('Enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setPassError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPassError('New passwords do not match.');
      return;
    }
    setSavingPass(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPassSuccess('Password updated successfully.');
    } catch (err) {
      setPassError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Could not update password.'
      );
    } finally {
      setSavingPass(false);
    }
  };

  const renderProfileEditor = () => {
    const activePreviewUrl = profPhotoPreview || user.profilePhotoUrl;
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-left">
        <div className="flex items-center gap-2">
          <UserIcon className="w-5 h-5 text-[#0D9488]" />
          <h2 className="text-lg font-bold text-[#0F2544]">
            Edit Technician Profile
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Update your name, fixed 300×300 profile photo, Sylhet area, address,
          trade skills, and work history. Phone number and NID remain locked for
          verification.
        </p>

        {profileError && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-sm font-medium flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
            <span>{profileError}</span>
          </div>
        )}

        {profileSuccess && (
          <div
            role="status"
            className="mt-4 p-3 rounded-lg bg-teal-50 border border-teal-200 text-[#115E59] text-sm font-medium flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#0D9488]" />
            <span>{profileSuccess}</span>
          </div>
        )}

        <form onSubmit={handleSaveProfile} noValidate className="mt-5 space-y-5">
          {/* Fixed-size 300x300 Profile Photo Uploader */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl bg-[#F8FAFC] border border-slate-200">
            {activePreviewUrl ? (
              <img
                src={activePreviewUrl}
                alt={profName || user.name}
                referrerPolicy="no-referrer"
                className="w-24 h-24 aspect-square rounded-xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-24 h-24 aspect-square rounded-xl bg-white border border-slate-200 flex items-center justify-center text-2xl font-bold text-[#0F2544] shrink-0">
                {(profName || user.name).slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="space-y-2">
              <div className="text-sm font-semibold text-[#0F2544]">
                Technician Profile Photo{' '}
                <span className="text-xs font-normal text-slate-500">
                  (Fixed 300×300 px square)
                </span>
              </div>
              <p className="text-xs text-slate-600">
                Any photo you pick is automatically center-cropped to a sharp
                fixed 300×300 square.
              </p>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 hover:border-[#0D9488] text-[#0F2544] text-xs font-semibold rounded-lg cursor-pointer transition-colors">
                <Camera className="w-3.5 h-3.5 text-[#0D9488]" />
                <span>
                  {processingPhoto
                    ? 'Fitting to 300×300...'
                    : profPhotoFile
                    ? 'Change Selected Photo'
                    : 'Change Profile Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleProfilePhotoChange}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                {t(lang, 'fullNameLabel')}
              </label>
              <input
                type="text"
                value={profName}
                onChange={(e) => {
                  setProfName(e.target.value);
                  setProfileError(null);
                  setProfileSuccess(null);
                }}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                {t(lang, 'phoneLabel')} (Locked)
              </label>
              <input
                type="text"
                value={user.phone}
                disabled
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-100 text-slate-600 border border-slate-200 rounded-lg cursor-not-allowed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                {t(lang, 'areaLabel')}
              </label>
              <select
                value={profAreaId}
                onChange={(e) => {
                  setProfAreaId(e.target.value);
                  setProfileError(null);
                  setProfileSuccess(null);
                }}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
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
                max={60}
                value={profExp}
                onChange={(e) => {
                  setProfExp(e.target.value);
                  setProfileError(null);
                  setProfileSuccess(null);
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#0F2544] mb-1">
              {t(lang, 'addressLabel')}
            </label>
            <input
              type="text"
              value={profAddress}
              onChange={(e) => {
                setProfAddress(e.target.value);
                setProfileError(null);
                setProfileSuccess(null);
              }}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[#0F2544] mb-1.5">
              {t(lang, 'skillsLabel')}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-lg">
              {services.map((svc) => (
                <label
                  key={svc.id}
                  className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={profSkills.includes(svc.id)}
                    onChange={() => toggleProfileSkill(svc.id)}
                    className="w-4 h-4 accent-[#0D9488] rounded"
                  />
                  <span>{serviceName(lang, svc)}</span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[#0F2544] mb-1">
              {t(lang, 'workHistoryLabel')}
            </label>
            <textarea
              rows={3}
              value={profHistory}
              onChange={(e) => {
                setProfHistory(e.target.value);
                setProfileError(null);
                setProfileSuccess(null);
              }}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </div>

          <button
            type="submit"
            disabled={savingProfile || processingPhoto}
            className="px-5 py-2.5 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
          >
            {processingPhoto
              ? 'Preparing photo...'
              : savingProfile
              ? 'Saving profile...'
              : 'Save Profile Changes'}
          </button>
        </form>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="h-40 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  // Pending / Rejected NID Approval Gate — strictly blocks job list, but lets worker edit profile!
  if (!data?.approved) {
    const isRejected = data?.approvalStatus === 'rejected';
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="flex items-center justify-center gap-3">
            {user.profilePhotoUrl && (
              <img
                src={user.profilePhotoUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="w-16 h-16 aspect-square rounded-xl object-cover border border-slate-200 shrink-0"
              />
            )}
            <div className="w-12 h-12 rounded-full bg-amber-50 text-[#B45309] flex items-center justify-center">
              {isRejected ? (
                <ShieldAlert className="w-6 h-6 text-[#B91C1C]" />
              ) : (
                <Clock className="w-6 h-6" />
              )}
            </div>
          </div>
          <h1 className="mt-4 text-2xl font-bold text-[#0F2544]">
            {isRejected
              ? t(lang, 'rejectedApprovalTitle')
              : t(lang, 'pendingApprovalTitle')}
          </h1>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-lg mx-auto">
            {isRejected
              ? t(lang, 'rejectedApprovalBody')
              : t(lang, 'pendingApprovalBody')}
          </p>
          <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap justify-center gap-x-4 gap-y-1">
            <span>{user.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{user.phone}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {user.nidNumber
                ? `NID: ${user.nidNumber}`
                : 'NID Photo: Submitted for verification'}
            </span>
          </div>
          <div className="mt-5">
            <button
              type="button"
              onClick={() => {
                setProfileError(null);
                setProfileSuccess(null);
                setShowPendingProfileEdit((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-slate-300 hover:border-[#0D9488] text-[#0F2544] rounded-lg transition-colors cursor-pointer"
            >
              <UserIcon className="w-3.5 h-3.5 text-[#0D9488]" />
              <span>
                {showPendingProfileEdit
                  ? 'Hide Profile Editor'
                  : 'Edit My Profile & Photo'}
              </span>
            </button>
          </div>
        </div>

        {showPendingProfileEdit && renderProfileEditor()}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header + Availability Switch */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-slate-200">
        <div className="flex items-center gap-4">
          {user.profilePhotoUrl ? (
            <img
              src={user.profilePhotoUrl}
              alt={user.name}
              referrerPolicy="no-referrer"
              className="w-16 h-16 aspect-square rounded-xl object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-16 h-16 aspect-square rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-lg font-bold text-[#0F2544] shrink-0">
              {user.name.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div>
            <p className="text-xs text-slate-500">
              {user.name} · <span className="font-mono">{user.phone}</span>
              {user.areaNameEn
                ? ` · ${lang === 'bn' ? user.areaNameBn : user.areaNameEn}`
                : ''}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#0F2544] mt-0.5">
              {t(lang, 'workerPanelTitle')}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="text-sm">
            <span className="text-slate-500 mr-2">
              {t(lang, 'availabilityLabel')}:
            </span>
            <span
              className={`font-bold ${
                data.available ? 'text-[#15803D]' : 'text-[#B45309]'
              }`}
            >
              {data.available
                ? t(lang, 'statusAvailable')
                : t(lang, 'statusBusy')}
            </span>
          </div>
          <button
            type="button"
            disabled={toggling}
            onClick={handleToggleAvailability}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
              data.available
                ? 'border border-slate-300 bg-white text-[#0F2544] hover:border-amber-500'
                : 'bg-[#0D9488] hover:bg-[#0F766E] text-white'
            }`}
          >
            {data.available
              ? t(lang, 'toggleToBusy')
              : t(lang, 'toggleToAvailable')}
          </button>
        </div>
      </div>

      {/* Tabs + Earnings Summary (NO "my rating" section per spec!) */}
      <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('jobs')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'jobs'
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-[#0F2544]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>
              {t(lang, 'assignedJobsTab')} ({data.activeJobs.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'history'
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-[#0F2544]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>
              {t(lang, 'historyTab')} ({data.history.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setProfileError(null);
              setProfileSuccess(null);
              setTab('profile');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'profile'
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-[#0F2544]'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>{t(lang, 'editProfileTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPassError(null);
              setPassSuccess(null);
              setTab('security');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'security'
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-[#0F2544]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Password</span>
          </button>
        </div>

        <div className="text-sm">
          <span className="text-slate-500 mr-2">
            {t(lang, 'totalEarnings')}:
          </span>
          <span className="font-mono tabular-nums text-lg font-bold text-[#0F2544]">
            {formatBDT(data.totalEarnings)}
          </span>
        </div>
      </div>

      {/* ASSIGNED JOBS LIST (No accept/decline!) */}
      {tab === 'jobs' && (
        <div className="mt-6">
          {data.activeJobs.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-base font-semibold text-[#0F2544]">
                No active assigned jobs right now.
              </p>
              <p className="text-sm text-slate-600 mt-1">
                Keep your availability set to Available so the Admin desk can
                dispatch Sylhet jobs to you.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {data.activeJobs.map((job) => {
                const isBusy = busyJobId === job.id;
                return (
                  <article
                    key={job.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                          <span className="font-mono">#{job.id}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {lang === 'bn' ? job.areaNameBn : job.areaNameEn}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {job.preferredDateTime}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-bold ${statusColorClass(job.status)}`}
                          >
                            {statusLabel(lang, job.status)}
                          </span>
                        </div>

                        <h3 className="mt-1.5 text-lg font-bold text-[#0F2544]">
                          {lang === 'bn' ? job.serviceNameBn : job.serviceNameEn}
                        </h3>
                        <p className="mt-1.5 text-sm text-slate-700 leading-relaxed">
                          {job.problem}
                        </p>
                        <IssuePhotoViewer
                          photoUrl={job.issuePhotoUrl}
                          lang={lang}
                          caption={`${job.customerName || 'Customer'} · ${
                            lang === 'bn'
                              ? job.serviceNameBn
                              : job.serviceNameEn
                          }`}
                        />

                        <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                          <div>
                            <span className="text-slate-500">Customer: </span>
                            <span className="font-semibold text-[#0F2544]">
                              {job.customerName}
                            </span>
                          </div>
                          {job.customerPhone && (
                            <a
                              href={`tel:${job.customerPhone}`}
                              className="inline-flex items-center gap-1.5 font-mono text-[#0D9488] hover:text-[#0F2544] font-medium"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>{job.customerPhone}</span>
                            </a>
                          )}
                          <div className="sm:col-span-2 text-xs text-slate-600">
                            Address: {job.address}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
                        <div className="lg:text-right">
                          <div className="text-xs text-slate-500">
                            {t(lang, 'finalPrice')}
                          </div>
                          <div className="font-mono tabular-nums text-xl font-bold text-[#0F2544]">
                            {formatBDT(job.price)}
                          </div>
                        </div>

                        {job.status === 'Assigned' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStartJob(job.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>
                              {isBusy ? 'Starting...' : t(lang, 'startJobBtn')}
                            </span>
                          </button>
                        )}

                        {job.status === 'In Progress' &&
                          (job.workerCompleted ? (
                            <div className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[#92400E] text-xs font-semibold whitespace-nowrap">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>Marked Completed · Waiting for Customer</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCompleteJob(job.id)}
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-[#0F2544] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {isBusy
                                  ? 'Updating...'
                                  : t(lang, 'completeJobBtn')}
                              </span>
                            </button>
                          ))}
                      </div>
                    </div>

                    {job.status === 'In Progress' && (
                      <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span className="font-semibold text-[#0F2544]">
                            Dual Completion:
                          </span>
                          <span
                            className={
                              job.workerCompleted
                                ? 'font-semibold text-[#0F766E]'
                                : 'text-slate-600'
                            }
                          >
                            Technician:{' '}
                            {job.workerCompleted ? 'Completed ✓' : 'Pending'}
                          </span>
                          <span
                            className={
                              job.customerCompleted
                                ? 'font-semibold text-[#0F766E]'
                                : 'text-slate-600'
                            }
                          >
                            Customer:{' '}
                            {job.customerCompleted ? 'Completed ✓' : 'Pending'}
                          </span>
                        </div>
                        <span className="text-slate-500">
                          Job moves to Completed (Unpaid) once both confirm.
                        </span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* JOB HISTORY & EARNINGS TABLE */}
      {tab === 'history' && (
        <div className="mt-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {data.history.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600">
              Completed jobs and earnings will appear here once you finish your
              first assignment.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Job</th>
                    <th className="py-3 px-4">Customer &amp; Area</th>
                    <th className="py-3 px-4">Visit Time</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {data.history.map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0F2544]">
                          {lang === 'bn' ? job.serviceNameBn : job.serviceNameEn}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          #{job.id}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-slate-800">{job.customerName}</div>
                        <div className="text-xs text-slate-500">
                          {lang === 'bn' ? job.areaNameBn : job.areaNameEn}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600">
                        {job.preferredDateTime}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`text-xs font-bold ${statusColorClass(job.status)}`}
                        >
                          {statusLabel(lang, job.status)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0F2544]">
                        {formatBDT(job.price)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* EDIT WORKER PROFILE */}
      {tab === 'profile' && (
        <div className="mt-6 max-w-2xl">{renderProfileEditor()}</div>
      )}

      {/* PASSWORD SECURITY */}
      {tab === 'security' && (
        <div className="mt-6 max-w-lg bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#0D9488]" />
            <h2 className="text-lg font-bold text-[#0F2544]">
              Update Technician Password
            </h2>
          </div>

          {passError && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-sm font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{passError}</span>
            </div>
          )}

          {passSuccess && (
            <div
              role="status"
              className="mt-4 p-3 rounded-lg bg-teal-50 border border-teal-200 text-[#115E59] text-sm font-medium flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#0D9488]" />
              <span>{passSuccess}</span>
            </div>
          )}

          <form
            onSubmit={handleChangePassword}
            noValidate
            className="mt-5 space-y-4"
          >
            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                Current Password
              </label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setPassError(null);
                    setPassSuccess(null);
                  }}
                  required
                  className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPass ? 'Hide passwords' : 'Show passwords'}
                >
                  {showPass ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                New Password ({t(lang, 'passwordMin6Hint')})
              </label>
              <input
                type={showPass ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setPassError(null);
                }}
                required
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                Confirm New Password
              </label>
              <input
                type={showPass ? 'text' : 'password'}
                value={confirmNewPassword}
                onChange={(e) => {
                  setConfirmNewPassword(e.target.value);
                  setPassError(null);
                }}
                required
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>

            <button
              type="submit"
              disabled={savingPass}
              className="px-5 py-2.5 bg-[#0F2544] hover:bg-[#173663] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {savingPass ? 'Updating password...' : 'Update Password'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
