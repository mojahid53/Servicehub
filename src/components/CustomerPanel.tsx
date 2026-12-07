import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Phone,
  Plus,
  Star,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  areaName,
  formatBDT,
  serviceName,
  statusColorClass,
  statusLabel,
  t,
} from '../i18n';
import { useFirebaseCloud } from '../context/FirebaseContext';
import { ApiError, apiRequest } from '../lib/api';
import { isLikelyImageFile, processUploadedImage } from '../lib/imageTools';
import type {
  AreaItem,
  EnrichedRequest,
  Lang,
  PaymentMethod,
  PublicUser,
  RequestStatus,
  ReviewRecord,
  ServiceItem,
} from '../types';
import { IssuePhotoViewer } from './IssuePhotoViewer';

// Current local time in the "YYYY-MM-DDTHH:mm" format used by <input type="datetime-local">.
function nowForDateTimeInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface CustomerPanelProps {
  lang: Lang;
  user: PublicUser;
  services: ServiceItem[];
  areas: AreaItem[];
  companyPaymentNumber: string;
  initialPreset?: { serviceId?: string; areaId?: string } | null;
  onConsumePreset?: () => void;
  onDataMutated?: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onFlash: (type: 'success' | 'error' | 'info', text: string) => void;
}

type CustomerTab = 'requests' | 'new' | 'profile';

const PROGRESS_STEPS: RequestStatus[] = [
  'Pending',
  'Priced',
  'Confirmed',
  'Assigned',
  'In Progress',
  'Completed',
  'Paid',
];

function StatusProgressTrack({
  status,
  lang,
}: {
  status: RequestStatus;
  lang: Lang;
}) {
  if (status === 'Rejected' || status === 'Cancelled') return null;
  const currentIdx = PROGRESS_STEPS.indexOf(status);
  if (currentIdx === -1) return null;

  return (
    <div className="mt-4 pt-3 border-t border-slate-100">
      <div className="grid grid-cols-7 gap-1">
        {PROGRESS_STEPS.map((step, idx) => {
          const done = idx <= currentIdx;
          const isCurrent = idx === currentIdx;
          return (
            <div key={step} className="min-w-0">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  isCurrent
                    ? 'bg-[#0D9488]'
                    : done
                    ? 'bg-[#0F2544]'
                    : 'bg-slate-200'
                }`}
              />
              <div
                className={`mt-1 text-[10px] truncate ${
                  isCurrent
                    ? 'font-bold text-[#0D9488]'
                    : done
                    ? 'font-medium text-[#0F2544]'
                    : 'text-slate-400'
                }`}
                title={statusLabel(lang, step)}
              >
                {statusLabel(lang, step)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CustomerPanel({
  lang,
  user,
  services,
  areas,
  companyPaymentNumber,
  initialPreset,
  onConsumePreset,
  onDataMutated,
  onUserUpdated,
  onFlash,
}: CustomerPanelProps) {
  const { saveReviewToCloud } = useFirebaseCloud();
  const [tab, setTab] = useState<CustomerTab>(
    initialPreset?.serviceId || initialPreset?.areaId ? 'new' : 'requests'
  );
  const [requests, setRequests] = useState<EnrichedRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // New request form (NO budget field!)
  const [serviceId, setServiceId] = useState(services[0]?.id || '');
  const [areaId, setAreaId] = useState(areas[0]?.id || '');
  const [address, setAddress] = useState(user.address || '');
  const [preferredDateTime, setPreferredDateTime] = useState('');
  const [problem, setProblem] = useState('');
  const [issuePhotoFile, setIssuePhotoFile] = useState<File | null>(null);
  const [issuePhotoPreview, setIssuePhotoPreview] = useState<string | null>(
    null
  );
  const issuePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const [submittingReq, setSubmittingReq] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);

  // Edit profile form
  const [profName, setProfName] = useState(user.name);
  const [profAddress, setProfAddress] = useState(user.address);
  const [savingProf, setSavingProf] = useState(false);
  const [profError, setProfError] = useState<string | null>(null);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);
  const [passSuccess, setPassSuccess] = useState<string | null>(null);

  // Active inline payment drawer
  const [payingId, setPayingId] = useState<string | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('bKash');
  const [paySender, setPaySender] = useState(user.phone);
  const [payTrxId, setPayTrxId] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Active inline review form
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [ratingVal, setRatingVal] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ requests: EnrichedRequest[] }>(
        '/api/customer/requests'
      );
      setRequests(data.requests);
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Failed to load requests.'
      );
    } finally {
      setLoading(false);
    }
  }, [onFlash]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (!serviceId && services[0]) setServiceId(services[0].id);
    if (!areaId && areas[0]) setAreaId(areas[0].id);
  }, [services, areas, serviceId, areaId]);

  // Apply click-to-book pre-selection from Homepage Services / Sylhet Areas cards
  useEffect(() => {
    if (!initialPreset) return;
    if (initialPreset.serviceId) {
      setServiceId(initialPreset.serviceId);
    }
    if (initialPreset.areaId) {
      setAreaId(initialPreset.areaId);
    }
    if (initialPreset.serviceId || initialPreset.areaId) {
      setReqError(null);
      setTab('new');
      onConsumePreset?.();
    }
  }, [initialPreset, onConsumePreset]);

  useEffect(() => {
    return () => {
      if (issuePhotoPreview) {
        URL.revokeObjectURL(issuePhotoPreview);
      }
    };
  }, [issuePhotoPreview]);

  const clearIssuePhoto = () => {
    if (issuePhotoPreview) {
      URL.revokeObjectURL(issuePhotoPreview);
    }
    setIssuePhotoFile(null);
    setIssuePhotoPreview(null);
    if (issuePhotoInputRef.current) {
      issuePhotoInputRef.current.value = '';
    }
  };

  const handleIssuePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReqError(null);
    if (!isLikelyImageFile(file)) {
      setReqError(
        lang === 'bn'
          ? 'অনুগ্রহ করে একটি বৈধ ছবি (JPG, PNG বা WEBP) নির্বাচন করুন।'
          : 'Please choose a valid image file (JPG, PNG, or WEBP).'
      );
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setReqError(
        lang === 'bn'
          ? 'ছবির সাইজ ১০ মেগাবাইটের কম হতে হবে।'
          : 'Issue photo must be 10 MB or smaller.'
      );
      e.target.value = '';
      return;
    }
    if (issuePhotoPreview) {
      URL.revokeObjectURL(issuePhotoPreview);
    }
    setIssuePhotoFile(file);
    setIssuePhotoPreview(URL.createObjectURL(file));
  };

  const handleNewRequest = async (e: FormEvent) => {
    e.preventDefault();
    setReqError(null);
    if (address.trim().length < 5) {
      setReqError('Please enter your full Sylhet house/road address.');
      return;
    }
    if (!preferredDateTime.trim()) {
      setReqError('Select your preferred visit date and time.');
      return;
    }
    if (preferredDateTime.trim() < nowForDateTimeInput()) {
      setReqError('Please choose a visit date and time from now onwards, not in the past.');
      return;
    }
    if (problem.trim().length < 8) {
      setReqError(
        'Describe the problem in a little more detail (at least 8 characters).'
      );
      return;
    }
    setSubmittingReq(true);
    try {
      const chosenServiceId = serviceId || services[0]?.id || '';
      const chosenAreaId = areaId || areas[0]?.id || '';
      if (issuePhotoFile) {
        const processed = await processUploadedImage(issuePhotoFile, 'issue');
        const fd = new FormData();
        fd.append('serviceId', chosenServiceId);
        fd.append('areaId', chosenAreaId);
        fd.append('address', address.trim());
        fd.append('preferredDateTime', preferredDateTime.trim());
        fd.append('problem', problem.trim());
        fd.append('issuePhoto', processed);
        await apiRequest('/api/customer/requests', {
          method: 'POST',
          formData: fd,
        });
      } else {
        await apiRequest('/api/customer/requests', {
          method: 'POST',
          body: {
            serviceId: chosenServiceId,
            areaId: chosenAreaId,
            address: address.trim(),
            preferredDateTime: preferredDateTime.trim(),
            problem: problem.trim(),
          },
        });
      }
      setProblem('');
      setPreferredDateTime('');
      clearIssuePhoto();
      onFlash(
        'success',
        'Service request submitted. Our admin desk will review it and send one final price.'
      );
      setTab('requests');
      await loadRequests();
    } catch (err) {
      setReqError(
        err instanceof Error ? err.message : 'Could not post request.'
      );
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleAcceptPrice = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/api/customer/requests/${id}/accept`, {
        method: 'POST',
      });
      onFlash(
        'success',
        'Final price accepted! Admin will assign a verified technician shortly.'
      );
      await loadRequests();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not accept price.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (id: string) => {
    setBusyId(id);
    try {
      await apiRequest(`/api/customer/requests/${id}/cancel`, {
        method: 'POST',
      });
      onFlash('info', 'Service request cancelled.');
      await loadRequests();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not cancel request.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCustomerComplete = async (id: string) => {
    setBusyId(id);
    try {
      const res = await apiRequest<{ bothCompleted?: boolean }>(
        `/api/customer/requests/${id}/complete`,
        { method: 'POST' }
      );
      if (res.bothCompleted) {
        onFlash(
          'success',
          'Both you and the technician confirmed completion! Job is now Completed (Unpaid) — you can submit payment now.'
        );
      } else {
        onFlash(
          'info',
          'You confirmed work completed. Waiting for the technician to also mark Completed.'
        );
      }
      await loadRequests();
    } catch (err) {
      onFlash(
        'error',
        err instanceof Error ? err.message : 'Could not confirm work completion.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePaySubmit = async (e: FormEvent, requestId: string) => {
    e.preventDefault();
    setPayError(null);
    setSubmittingPay(true);
    try {
      await apiRequest(`/api/customer/requests/${requestId}/pay`, {
        method: 'POST',
        body: {
          method: payMethod,
          senderNumber: paySender.trim(),
          trxId: payTrxId.trim(),
        },
      });
      setPayingId(null);
      setPayTrxId('');
      onFlash(
        'success',
        'Payment recorded! Status is Awaiting admin confirmation.'
      );
      await loadRequests();
    } catch (err) {
      setPayError(
        err instanceof Error ? err.message : 'Payment submission failed.'
      );
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleReviewSubmit = async (e: FormEvent, requestId: string) => {
    e.preventDefault();
    setReviewError(null);
    if (reviewComment.trim().length < 3) {
      setReviewError('Please write a short comment about the service.');
      return;
    }
    setSubmittingReview(true);
    try {
      const res = await apiRequest<{ review?: ReviewRecord }>(
        `/api/customer/requests/${requestId}/review`,
        {
          method: 'POST',
          body: {
            rating: ratingVal,
            comment: reviewComment.trim(),
          },
        }
      );
      const targetReq = requests.find((r) => r.id === requestId);
      if (res.review && targetReq) {
        await saveReviewToCloud({
          ...res.review,
          customerName: user.name,
          workerName: targetReq.workerName || 'Verified Technician',
          serviceNameEn: targetReq.serviceNameEn,
          serviceNameBn: targetReq.serviceNameBn,
          areaNameEn: targetReq.areaNameEn,
          areaNameBn: targetReq.areaNameBn,
        });
      }
      setReviewingId(null);
      setReviewComment('');
      setRatingVal(5);
      onFlash('success', 'Thank you! Your rating and review have been saved.');
      onDataMutated?.();
      await loadRequests();
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Could not submit review.'
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setProfError(null);
    if (profName.trim().length < 2) {
      setProfError('Full name is required.');
      return;
    }
    if (profAddress.trim().length < 5) {
      setProfError('Please enter your Sylhet address.');
      return;
    }
    setSavingProf(true);
    try {
      const data = await apiRequest<{ user: PublicUser }>('/api/profile', {
        method: 'PUT',
        body: { name: profName.trim(), address: profAddress.trim() },
      });
      onUserUpdated(data.user);
      setAddress(data.user.address);
      onFlash('success', 'Profile updated.');
    } catch (err) {
      setProfError(
        err instanceof Error ? err.message : 'Could not update profile.'
      );
    } finally {
      setSavingProf(false);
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
          : 'Could not change password.'
      );
    } finally {
      setSavingPass(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Workspace Header & Segmented Navigation */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {user.name} · <span className="font-mono">{user.phone}</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0F2544] mt-1">
            {t(lang, 'custPanelTitle')}
          </h1>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start md:self-auto">
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'requests'
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-[#0F2544]'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>
              {t(lang, 'myReqTab')} ({requests.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReqError(null);
              setTab('new');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'new'
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-[#0F2544]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t(lang, 'postReqTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setProfError(null);
              setPassError(null);
              setPassSuccess(null);
              setTab('profile');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'profile'
                ? 'bg-white text-[#0F2544] shadow-xs'
                : 'text-slate-600 hover:text-[#0F2544]'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            <span>{t(lang, 'profileTab')}</span>
          </button>
        </div>
      </div>

      {/* TAB: NEW REQUEST */}
      {tab === 'new' && (
        <div className="mt-8 max-w-2xl bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <h2 className="text-xl font-bold text-[#0F2544]">
            {t(lang, 'postReqHeading')}
          </h2>
          <p className="mt-1 text-sm text-slate-600">{t(lang, 'postReqNote')}</p>

          {reqError && (
            <div
              role="alert"
              className="mt-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-sm font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{reqError}</span>
            </div>
          )}

          <form onSubmit={handleNewRequest} noValidate className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1">
                  {t(lang, 'serviceLabel')}
                </label>
                <select
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {serviceName(lang, s)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1">
                  {t(lang, 'areaLabel')}
                </label>
                <select
                  value={areaId}
                  onChange={(e) => setAreaId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                >
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {areaName(lang, a)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                {t(lang, 'addressLabel')}
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setReqError(null);
                }}
                required
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                {t(lang, 'preferredTimeLabel')}
              </label>
              <input
                type="datetime-local"
                value={preferredDateTime}
                min={nowForDateTimeInput()}
                onChange={(e) => {
                  setPreferredDateTime(e.target.value);
                  setReqError(null);
                }}
                required
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-[#0F2544] mb-1">
                {t(lang, 'problemLabel')}
              </label>
              <textarea
                rows={4}
                value={problem}
                onChange={(e) => {
                  setProblem(e.target.value);
                  setReqError(null);
                }}
                required
                placeholder="Describe the fault clearly (appliance model, symptoms, floor/access notes)..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
              />
            </div>

            {/* Optional Issue Photo Upload */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="customer-issue-photo"
                  className="block text-sm font-medium text-[#0F2544]"
                >
                  {lang === 'bn'
                    ? 'সমস্যার ছবি যুক্ত করুন (ঐচ্ছিক)'
                    : 'Attach Issue Photo (Optional)'}
                </label>
                <span className="text-xs text-slate-500">
                  {lang === 'bn' ? 'JPG, PNG বা WEBP · সর্বোচ্চ ১০ MB' : 'JPG, PNG or WEBP · up to 10 MB'}
                </span>
              </div>

              <input
                ref={issuePhotoInputRef}
                id="customer-issue-photo"
                type="file"
                accept="image/*"
                onChange={handleIssuePhotoChange}
                className="sr-only"
              />

              {issuePhotoPreview && issuePhotoFile ? (
                <div className="p-3 rounded-xl border border-slate-200 bg-[#F8FAFC] flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <img
                      src={issuePhotoPreview}
                      alt={
                        lang === 'bn'
                          ? 'আপলোড করা সমস্যার ছবির প্রিভিউ'
                          : 'Selected issue photo preview'
                      }
                      className="w-20 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F2544] truncate">
                        {issuePhotoFile.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {(issuePhotoFile.size / (1024 * 1024)).toFixed(2)} MB ·{' '}
                        {lang === 'bn'
                          ? 'অ্যাডমিন ও টেকনিশিয়ান দেখতে পারবেন'
                          : 'Visible to Admin & Assigned Technician'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => issuePhotoInputRef.current?.click()}
                      className="px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white hover:border-[#0D9488] text-[#0F2544] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {lang === 'bn' ? 'পরিবর্তন' : 'Replace'}
                    </button>
                    <button
                      type="button"
                      onClick={clearIssuePhoto}
                      aria-label={
                        lang === 'bn' ? 'ছবি সরান' : 'Remove issue photo'
                      }
                      className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => issuePhotoInputRef.current?.click()}
                  className="w-full px-4 py-5 rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] hover:border-[#0D9488] hover:bg-teal-50/30 transition-colors flex flex-col sm:flex-row items-center justify-center gap-3 text-left cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0D9488] shrink-0">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div className="text-center sm:text-left">
                    <div className="text-sm font-semibold text-[#0F2544]">
                      {lang === 'bn'
                        ? 'নষ্ট এসি, পাইপ বা ওয়্যারিং-এর ছবি আপলোড করুন'
                        : 'Upload a photo of the broken AC, wiring, or pipe'}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {lang === 'bn'
                        ? 'সঠিক মূল্য নির্ধারণ এবং টেকনিশিয়ানের প্রস্তুতির জন্য সহায়ক।'
                        : 'Helps our Admin set an accurate fixed price and lets the technician prepare tools beforehand.'}
                    </p>
                  </div>
                </button>
              )}
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                type="submit"
                disabled={submittingReq}
                className="px-6 py-2.5 bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-[#0F2544] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {submittingReq ? 'Submitting...' : t(lang, 'submitReqBtn')}
              </button>
              <button
                type="button"
                onClick={() => setTab('requests')}
                className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:text-[#0F2544] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB: EDIT PROFILE + CHANGE PASSWORD */}
      {tab === 'profile' && (
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <h2 className="text-xl font-bold text-[#0F2544]">
              {t(lang, 'profileTab')}
            </h2>

            {profError && (
              <div
                role="alert"
                className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-sm font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <span>{profError}</span>
              </div>
            )}

            <form
              onSubmit={handleProfileSave}
              noValidate
              className="mt-5 space-y-4"
            >
              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1">
                  {t(lang, 'fullNameLabel')}
                </label>
                <input
                  type="text"
                  value={profName}
                  onChange={(e) => {
                    setProfName(e.target.value);
                    setProfError(null);
                  }}
                  required
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[#0F2544] mb-1">
                  {t(lang, 'phoneLabel')}
                </label>
                <input
                  type="text"
                  value={user.phone}
                  disabled
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-100 text-slate-500 border border-slate-200 rounded-lg"
                />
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
                    setProfError(null);
                  }}
                  required
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                />
              </div>

              <button
                type="submit"
                disabled={savingProf}
                className="px-5 py-2.5 bg-[#0F2544] hover:bg-slate-800 disabled:opacity-60 text-white font-semibold text-sm rounded-lg transition-colors cursor-pointer"
              >
                {savingProf ? 'Saving...' : t(lang, 'saveProfileBtn')}
              </button>
            </form>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#0D9488]" />
              <h2 className="text-xl font-bold text-[#0F2544]">
                Change Password
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Update your account password. Your active session stays signed in.
            </p>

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
                className="px-5 py-2.5 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white font-semibold text-sm rounded-lg transition-colors cursor-pointer"
              >
                {savingPass ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB: MY REQUESTS */}
      {tab === 'requests' && (
        <div className="mt-8">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : requests.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-base font-semibold text-[#0F2544]">
                No service requests yet.
              </p>
              <p className="text-sm text-slate-600 mt-1">
                Submit your first request and our Sylhet admin desk will set a
                transparent final price.
              </p>
              <button
                type="button"
                onClick={() => setTab('new')}
                className="mt-5 px-5 py-2.5 bg-[#FACC15] hover:bg-[#EAB308] text-[#0F2544] font-semibold text-sm rounded-lg cursor-pointer"
              >
                {t(lang, 'postReqTab')}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {requests.map((req) => {
                const svcText =
                  lang === 'bn' ? req.serviceNameBn : req.serviceNameEn;
                const areaText =
                  lang === 'bn' ? req.areaNameBn : req.areaNameEn;
                const isPaying = payingId === req.id;
                const isReviewing = reviewingId === req.id;
                const isBusy = busyId === req.id;

                return (
                  <article
                    key={req.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                          <span className="font-mono text-slate-600">
                            #{req.id}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{areaText}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {req.preferredDateTime}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-bold ${statusColorClass(req.status)}`}
                          >
                            {statusLabel(lang, req.status)}
                            {req.status === 'Completed'
                              ? ' (Unpaid)'
                              : req.status === 'Rejected' ||
                                req.status === 'Cancelled'
                              ? ' (Closed)'
                              : ''}
                          </span>
                        </div>

                        <h3 className="mt-1.5 text-lg font-bold text-[#0F2544]">
                          {svcText}
                        </h3>
                        <p className="mt-1.5 text-sm text-slate-700 leading-relaxed">
                          {req.problem}
                        </p>
                        <IssuePhotoViewer
                          photoUrl={req.issuePhotoUrl}
                          lang={lang}
                          caption={`${svcText} · #${req.id}`}
                        />
                        <p className="mt-1.5 text-xs text-slate-500">
                          {req.address}
                        </p>

                        {req.rejectReason && (
                          <p className="mt-2.5 text-sm text-[#B91C1C] font-medium">
                            Rejection reason: {req.rejectReason}
                          </p>
                        )}

                        {req.workerName && (
                          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-sm text-[#0F2544]">
                            <span className="font-semibold">
                              {t(lang, 'assignedTech')}: {req.workerName}
                            </span>
                            {req.workerPhone && (
                              <a
                                href={`tel:${req.workerPhone}`}
                                className="inline-flex items-center gap-1.5 font-mono text-[#0D9488] hover:text-[#0F2544] font-medium"
                              >
                                <Phone className="w-3.5 h-3.5" />
                                {req.workerPhone}
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Price & Primary Actions */}
                      <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
                        <div className="lg:text-right">
                          <div className="text-xs text-slate-500">
                            {t(lang, 'finalPrice')}
                          </div>
                          <div className="font-mono tabular-nums text-xl font-bold text-[#0F2544]">
                            {req.price > 0 ? formatBDT(req.price) : '—'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {req.status === 'Pending' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCancel(req.id)}
                              className="px-3.5 py-2 text-xs font-semibold border border-slate-300 text-slate-700 hover:border-red-400 hover:text-red-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              {isBusy ? '...' : t(lang, 'cancelRequest')}
                            </button>
                          )}

                          {req.status === 'Priced' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleAcceptPrice(req.id)}
                                className="px-4 py-2 text-xs font-semibold bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                              >
                                {isBusy ? '...' : t(lang, 'acceptFinalPrice')}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCancel(req.id)}
                                className="px-3.5 py-2 text-xs font-semibold border border-slate-300 text-slate-700 hover:border-red-400 hover:text-red-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                              >
                                {t(lang, 'cancelRequest')}
                              </button>
                            </>
                          )}

                          {req.status === 'In Progress' &&
                            (req.customerCompleted ? (
                              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[#92400E] text-xs font-semibold whitespace-nowrap">
                                You Confirmed · Waiting for Technician
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCustomerComplete(req.id)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {isBusy
                                    ? 'Confirming...'
                                    : 'Confirm Work Completed'}
                                </span>
                              </button>
                            ))}

                          {req.status === 'Completed' && !req.payment && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayError(null);
                                setPayingId(isPaying ? null : req.id);
                              }}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FACC15] hover:bg-[#EAB308] text-[#0F2544] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{t(lang, 'payNowBtn')}</span>
                            </button>
                          )}

                          {req.status === 'Completed' && req.payment && (
                            <div className="text-xs font-semibold text-[#B45309]">
                              {req.payment.method} · {req.payment.status}
                            </div>
                          )}

                          {req.status === 'Paid' && !req.review && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewError(null);
                                setReviewingId(isReviewing ? null : req.id);
                              }}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F2544] hover:bg-slate-800 text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Star className="w-3.5 h-3.5" />
                              <span>{t(lang, 'rateHeading')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <StatusProgressTrack status={req.status} lang={lang} />

                    {/* Dual-completion checklist while In Progress */}
                    {req.status === 'In Progress' && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span className="font-semibold text-[#0F2544]">
                            Completion Confirmation:
                          </span>
                          <span
                            className={
                              req.workerCompleted
                                ? 'font-semibold text-[#0F766E]'
                                : 'text-slate-600'
                            }
                          >
                            Technician:{' '}
                            {req.workerCompleted ? 'Completed ✓' : 'In Progress'}
                          </span>
                          <span
                            className={
                              req.customerCompleted
                                ? 'font-semibold text-[#0F766E]'
                                : 'text-[#B45309] font-medium'
                            }
                          >
                            Customer (You):{' '}
                            {req.customerCompleted
                              ? 'Completed ✓'
                              : 'Confirm when finished'}
                          </span>
                        </div>
                        <span className="text-slate-500">
                          Payment unlocks after both confirm completion.
                        </span>
                      </div>
                    )}

                    {/* Priced non-negotiable note */}
                    {req.status === 'Priced' && (
                      <p className="mt-3 text-xs text-slate-500 border-t border-slate-100 pt-2.5">
                        This price is final from the ServiceHub operations desk
                        (non-negotiable). Accept to proceed with technician
                        assignment or cancel at no charge.
                      </p>
                    )}

                    {/* Payment Form Panel */}
                    {isPaying && req.status === 'Completed' && !req.payment && (
                      <form
                        onSubmit={(e) => handlePaySubmit(e, req.id)}
                        noValidate
                        className="mt-5 pt-5 border-t border-slate-200 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="font-semibold text-[#0F2544]">
                            {t(lang, 'companyWalletNote')}
                          </span>
                          <span className="font-mono font-bold text-[#0D9488]">
                            {companyPaymentNumber}
                          </span>
                        </div>

                        {payError && (
                          <div
                            role="alert"
                            className="p-3 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-xs font-medium flex items-start gap-2"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
                            <span>{payError}</span>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-[#0F2544] mb-1">
                              {t(lang, 'paymentMethodLabel')}
                            </label>
                            <select
                              value={payMethod}
                              onChange={(e) => {
                                setPayMethod(e.target.value as PaymentMethod);
                                setPayError(null);
                              }}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                            >
                              <option value="bKash">bKash</option>
                              <option value="Nagad">Nagad</option>
                              <option value="Cash">Cash</option>
                            </select>
                          </div>

                          {payMethod !== 'Cash' && (
                            <>
                              <div>
                                <label className="block text-xs font-semibold text-[#0F2544] mb-1">
                                  {t(lang, 'senderNumberLabel')}
                                </label>
                                <input
                                  type="text"
                                  value={paySender}
                                  onChange={(e) => {
                                    setPaySender(e.target.value);
                                    setPayError(null);
                                  }}
                                  required
                                  placeholder="01XXXXXXXXX"
                                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-semibold text-[#0F2544] mb-1">
                                  {t(lang, 'trxIdLabel')}
                                </label>
                                <input
                                  type="text"
                                  value={payTrxId}
                                  onChange={(e) => {
                                    setPayTrxId(e.target.value);
                                    setPayError(null);
                                  }}
                                  required
                                  placeholder="e.g. BKH82910XY"
                                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                                />
                              </div>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          <button
                            type="submit"
                            disabled={submittingPay}
                            className="px-4 py-2 bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            {submittingPay
                              ? 'Submitting...'
                              : `Confirm ${formatBDT(req.price)} via ${payMethod}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPayError(null);
                              setPayingId(null);
                            }}
                            className="text-xs font-medium text-slate-600 hover:text-[#0F2544] cursor-pointer"
                          >
                            Close
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Review Form Panel */}
                    {isReviewing && req.status === 'Paid' && !req.review && (
                      <form
                        onSubmit={(e) => handleReviewSubmit(e, req.id)}
                        noValidate
                        className="mt-5 pt-5 border-t border-slate-200 space-y-3"
                      >
                        {reviewError && (
                          <div
                            role="alert"
                            className="p-3 rounded-lg bg-red-50 border border-red-200 text-[#991B1B] text-xs font-medium flex items-start gap-2"
                          >
                            <AlertCircle className="w-4 h-4 shrink-0 text-[#DC2626]" />
                            <span>{reviewError}</span>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#0F2544]">
                            Rating:
                          </span>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setRatingVal(star)}
                              className={`p-1 rounded cursor-pointer ${
                                star <= ratingVal
                                  ? 'text-[#EAB308]'
                                  : 'text-slate-300'
                              }`}
                              aria-label={`${star} stars`}
                            >
                              <Star
                                className="w-5 h-5"
                                fill={star <= ratingVal ? 'currentColor' : 'none'}
                              />
                            </button>
                          ))}
                          <span className="font-mono text-xs font-semibold text-slate-700 ml-1">
                            {ratingVal}/5
                          </span>
                        </div>
                        <textarea
                          rows={2}
                          value={reviewComment}
                          onChange={(e) => {
                            setReviewComment(e.target.value);
                            setReviewError(null);
                          }}
                          required
                          placeholder={t(lang, 'reviewPlaceholder')}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                        <div className="flex items-center gap-3">
                          <button
                            type="submit"
                            disabled={submittingReview}
                            className="px-4 py-2 bg-[#0F2544] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            {submittingReview
                              ? 'Saving...'
                              : t(lang, 'submitReviewBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReviewError(null);
                              setReviewingId(null);
                            }}
                            className="text-xs font-medium text-slate-600 cursor-pointer"
                          >
                            Close
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Submitted Review Summary */}
                    {req.review && (
                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-start gap-2 text-sm text-slate-700">
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                        <div>
                          <span className="font-mono font-semibold text-[#0F2544]">
                            {req.review.rating}/5 Stars
                          </span>
                          <span className="mx-2 text-slate-400">·</span>
                          <span>&ldquo;{req.review.comment}&rdquo;</span>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
