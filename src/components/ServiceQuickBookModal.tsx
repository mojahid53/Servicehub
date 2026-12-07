import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  MapPin,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react';
import { areaName, serviceName } from '../i18n';
import type { AreaItem, Lang, ServiceItem } from '../types';

export interface ServiceDetailProfile {
  durationEn: string;
  durationBn: string;
  checklistEn: string[];
  checklistBn: string[];
  noteEn: string;
  noteBn: string;
}

function getServiceDetailProfile(svc: ServiceItem): ServiceDetailProfile {
  const key = `${svc.id} ${svc.nameEn}`.toLowerCase();

  if (key.includes('electric') || key.includes('wiring') || key.includes('ips')) {
    return {
      durationEn: '45–90 min',
      durationBn: '৪৫–৯০ মিনিট',
      checklistEn: [
        'Circuit breaker, main distribution board & short-circuit fault testing',
        'IPS / inverter changeover line setup & voltage load check',
        'Ceiling fan, regulator, socket, switchboard & concealed wiring repair',
        'Final load and earthing safety check before sign-off',
      ],
      checklistBn: [
        'সার্কিট ব্রেকার, মেইন ডিস্ট্রিবিউশন বোর্ড ও শর্ট-সার্কিট পরীক্ষা',
        'আইপিএস / ইনভার্টার লাইন সংযোগ ও ভোল্টেজ লোড যাচাই',
        'সিলিং ফ্যান, রেগুলেটর, সকেট, সুইচবোর্ড ও কনসিল্ড ওয়্যারিং মেরামত',
        'কাজ শেষে লোড ও আর্থিং নিরাপত্তা পরীক্ষা',
      ],
      noteEn:
        'Replacement switches, breakers, or cables are quoted separately only with your approval.',
      noteBn:
        'অতিরিক্ত সুইচ, ব্রেকার বা তারের প্রয়োজন হলে আপনার অনুমোদন নিয়েই মূল্য নির্ধারণ করা হয়।',
    };
  }

  if (key.includes('ac') || key.includes('cooling')) {
    return {
      durationEn: '60–120 min',
      durationBn: '৬০–১২০ মিনিট',
      checklistEn: [
        'Indoor filter, blower & evaporator coil deep pressure wash',
        'Drain line flushing to stop indoor water dripping',
        'Cooling performance, amp draw & refrigerant pressure diagnostics',
        'Split & inverter PCB/sensor fault inspection with test run',
      ],
      checklistBn: [
        'ইনডোর ফিল্টার, ব্লোয়ার ও কয়েলের গভীর প্রেশার ওয়াশ',
        'ভেতরে পানি পড়া বন্ধ করতে ড্রেন লাইন পরিষ্কার',
        'কুলিং ক্ষমতা, অ্যাম্পিয়ার ও গ্যাস প্রেশার পরীক্ষা',
        'স্প্লিট ও ইনভার্টার পিসিবি/সেন্সর চেক এবং টেস্ট রান',
      ],
      noteEn:
        'Gas top-up or capacitor replacement is confirmed by our Sylhet desk before work begins.',
      noteBn:
        'গ্যাস রিফিল বা ক্যাপাসিটর পরিবর্তনের প্রয়োজন হলে কাজ শুরুর আগেই নির্দিষ্ট মূল্য জানানো হয়।',
    };
  }

  if (key.includes('fridge') || key.includes('refrigerator')) {
    return {
      durationEn: '60–90 min',
      durationBn: '৬০–৯০ মিনিট',
      checklistEn: [
        'Compressor start relay, overload protector & capacitor inspection',
        'Thermostat, defrost timer & dual-chamber airflow calibration',
        'Refrigerant leak detection and cooling coil diagnostics',
        'Door gasket seal check and temperature recovery test',
      ],
      checklistBn: [
        'কম্প্রেসার রিলে, ওভারলোড প্রোটেক্টর ও ক্যাপাসিটর পরীক্ষা',
        'থার্মোস্ট্যাট, ডিফ্রস্ট টাইমার ও কুলিং এয়ারফ্লো সমন্বয়',
        'গ্যাস লিক শনাক্তকরণ ও কুলিং কয়েল ডায়াগনস্টিকস',
        'ডোর গ্যাসকেট সিল ও ঠান্ডা হওয়ার কার্যকারিতা যাচাই',
      ],
      noteEn:
        'Covers single-door, double-door, frost, and inverter refrigerators across all major brands.',
      noteBn:
        'সিঙ্গেল-ডোর, ডাবল-ডোর, নন-ফ্রস্ট ও ইনভার্টার—সব ব্র্যান্ডের ফ্রিজ মেরামত করা হয়।',
    };
  }

  if (key.includes('washer') || key.includes('washing')) {
    return {
      durationEn: '60–100 min',
      durationBn: '৬০–১০০ মিনিট',
      checklistEn: [
        'Drain pump, outlet hose & lint filter blockage clearing',
        'Water inlet solenoid valve & pressure sensor calibration',
        'Drum balance, spin-cycle vibration & belt/bearing inspection',
        'Door lock switch & digital error-code troubleshooting',
      ],
      checklistBn: [
        'ড্রেন পাম্প, আউটলেট হোস ও লিন্ট ফিল্টার পরিষ্কার',
        'ওয়াটার ইনলেট ভালভ ও প্রেশার সেন্সর পরীক্ষা',
        'ড্রাম ব্যালেন্স, স্পিন ভাইব্রেশন ও বেল্ট/বিয়ারিং মেরামত',
        'ডোর লক সুইচ ও ডিজিটাল এরর-কোড সমাধান',
      ],
      noteEn:
        'Supports both top-load and front-load automatic washing machines.',
      noteBn:
        'টপ-লোড এবং ফ্রন্ট-লোড—উভয় ধরনের অটোমেটিক ওয়াশিং মেশিন সার্ভিস করা হয়।',
    };
  }

  if (key.includes('plumb') || key.includes('sanitary')) {
    return {
      durationEn: '45–90 min',
      durationBn: '৪৫–৯০ মিনিট',
      checklistEn: [
        'Concealed bathroom pipe, mixer tap & shower valve leak repair',
        'Kitchen sink trap, drainage blockage & commode flush servicing',
        'Overhead tank float valve & residential water motor troubleshooting',
        'Water pressure test across repaired joints before completion',
      ],
      checklistBn: [
        'বাথরুমের কনসিল্ড পাইপ, মিক্সার ট্যাপ ও শাওয়ার লিকেজ মেরামত',
        'কিচেন সিঙ্ক ট্র্যাপ, ড্রেনেজ ব্লকেজ ও কমোড ফ্ল্যাশ সার্ভিসিং',
        'ছাদের ট্যাংক ফ্লোট ভালভ ও বাসার পানির মোটর পরীক্ষা',
        'কাজ শেষে প্রতিটি জয়েন্টে পানির প্রেশার ও লিক টেস্ট',
      ],
      noteEn:
        'Technicians carry standard sealing tools and confirm any extra fittings upfront.',
      noteBn:
        'টেকনিশিয়ানরা প্রয়োজনীয় সিলিং টুলস সাথে আনেন এবং অতিরিক্ত ফিটিংস লাগলে আগেই জানিয়ে দেন।',
    };
  }

  if (key.includes('mason')) {
    return {
      durationEn: '2–5 hrs',
      durationBn: '২–৫ ঘণ্টা',
      checklistEn: [
        'Interior & exterior wall plaster patching and crack restoration',
        'Damp-affected wall scraping, waterproofing coat & smooth finish',
        'Staircase nosing, window sill & minor masonry structure fixes',
        'Clean site sweep and debris stacking after finishing',
      ],
      checklistBn: [
        'ভেতর ও বাইরের দেয়াল প্লাস্টার প্যাচিং ও ফাটল মেরামত',
        'ড্যাম্প-আক্রান্ত দেয়াল পরিষ্কার করে ওয়াটারপ্রুফিং ও স্মুথ ফিনিশ',
        'সিঁড়ি, জানালার সিল ও বাসার ছোটখাটো গাঁথুনির কাজ',
        'কাজ শেষে জায়গা পরিষ্কার ও বর্জ্য গুছিয়ে রাখা',
      ],
      noteEn:
        'Sand, cement, and damp-proof chemicals can be customer-supplied or itemized by Sylhet HQ.',
      noteBn:
        'বালি, সিমেন্ট বা কেমিক্যাল গ্রাহক নিজে দিতে পারেন অথবা আমাদের ডেস্ক থেকে মূল্যসহ যুক্ত করতে পারেন।',
    };
  }

  if (key.includes('tile')) {
    return {
      durationEn: '2–6 hrs',
      durationBn: '২–৬ ঘণ্টা',
      checklistEn: [
        'Loose or cracked ceramic & porcelain tile removal and replacement',
        'Laser/spirit-level alignment for bathroom walls and room floors',
        'Water-resistant tile adhesive application & anti-fungal grouting',
        'Clean joint wiping and curing instructions before handover',
      ],
      checklistBn: [
        'আলগা বা ভাঙা সিরামিক ও পোরসেলিন টাইলস খুলে নতুনভাবে বসানো',
        'সঠিক লেভেলিংসহ মেঝে ও বাথরুমের দেয়ালে টাইলস ফিটিং',
        'মজবুত অ্যাডহেসিভ ব্যবহার ও অ্যান্টি-ফাঙ্গাল গ্রাউটিং',
        'কাজ শেষে টাইলস জয়েন্ট পরিষ্কার ও কিউরিং নির্দেশনা',
      ],
      noteEn:
        'Fixed labor quote is calculated cleanly from tile count or room area before dispatch.',
      noteBn:
        'টাইলসের সংখ্যা বা আয়তন অনুযায়ী কাজ শুরুর আগেই নির্দিষ্ট মজুরি জানিয়ে দেওয়া হয়।',
    };
  }

  return {
    durationEn: '60–120 min',
    durationBn: '৬০–১২০ মিনিট',
    checklistEn: [
      'On-site inspection and root-cause diagnosis by a vetted specialist',
      'Company-fixed BDT quote confirmed by Sylhet HQ before dispatch',
      'Clean workmanship using standard trade tools and safety practices',
      'Joint completion sign-off with 7-day workmanship coverage',
    ],
    checklistBn: [
      'যাচাইকৃত টেকনিশিয়ানের মাধ্যমে সমস্যার মূল কারণ নির্ণয়',
      'কাজ শুরুর আগে সিলেট অ্যাডমিন ডেস্ক থেকে নির্দিষ্ট মূল্য নিশ্চিতকরণ',
      'আধুনিক টুলস ও নিরাপত্তা মেনে পরিচ্ছন্নভাবে কাজ সম্পন্ন করা',
      'উভয়ের নিশ্চিতকরণের পর ৭ দিনের সার্ভিস ওয়ারেন্টি',
    ],
    noteEn:
      'Every request is priced transparently before you confirm — zero haggling on site.',
    noteBn:
      'আপনি নিশ্চিত করার আগেই চূড়ান্ত মূল্য জানানো হয়—বাসায় এসে কোনো দরদাম নেই।',
  };
}

interface ServiceQuickBookModalProps {
  service: ServiceItem | null;
  categoryLabel: string;
  Icon: LucideIcon;
  scopeSummary: string;
  areas: AreaItem[];
  lang: Lang;
  onClose: () => void;
  onConfirmBook: (preset: { serviceId: string; areaId?: string }) => void;
}

export function ServiceQuickBookModal({
  service,
  categoryLabel,
  Icon,
  scopeSummary,
  areas,
  lang,
  onClose,
  onConfirmBook,
}: ServiceQuickBookModalProps) {
  const [selectedAreaId, setSelectedAreaId] = useState('');

  // Reset area selection whenever a new trade is opened
  useEffect(() => {
    setSelectedAreaId('');
  }, [service?.id]);

  // Escape key dismissal + background scroll lock
  useEffect(() => {
    if (!service) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [service, onClose]);

  if (!service) return null;

  const profile = getServiceDetailProfile(service);
  const titlePrimary = serviceName(lang, service);
  const titleSecondary = lang === 'bn' ? service.nameEn : service.nameBn;
  const checklist = lang === 'bn' ? profile.checklistBn : profile.checklistEn;
  const duration = lang === 'bn' ? profile.durationBn : profile.durationEn;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#0F2544]/60 backdrop-blur-[2px] modal-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden modal-panel-in max-h-[90vh] flex flex-col">
        {/* Modal Header */}
        <div className="px-6 pt-6 pb-5 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-11 h-11 rounded-lg bg-[#F0FDFA] border border-[#CCFBF1] text-[#0D9488] flex items-center justify-center shrink-0 mt-0.5">
              <Icon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#0D9488]">
                {categoryLabel}
              </div>
              <h3
                id="service-modal-title"
                className="mt-0.5 text-xl font-bold text-[#0F2544] tracking-tight leading-snug"
              >
                {titlePrimary}
              </h3>
              {titleSecondary && titleSecondary !== titlePrimary && (
                <p className="text-xs text-slate-500 mt-0.5">{titleSecondary}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close dialog'}
            className="p-2 -mr-1 -mt-1 text-slate-400 hover:text-[#0F2544] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="px-6 py-5 overflow-y-auto space-y-6">
          <p className="text-sm text-slate-600 leading-relaxed">
            {scopeSummary}
          </p>

          {/* Clean unboxed operational metadata */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600 pb-4 border-b border-slate-100">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#0F2544]">
              <Clock className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
              <span className="font-mono tabular-nums">{duration}</span>
              <span className="text-slate-500 font-normal">
                {lang === 'bn' ? 'গড় সময়' : 'typical visit'}
              </span>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
              <span>
                {lang === 'bn'
                  ? '৭ দিনের সার্ভিস ওয়ারেন্টি'
                  : '7-day workmanship guarantee'}
              </span>
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              {lang === 'bn'
                ? 'কাজ শেষে বিকাশ / নগদ / ক্যাশ'
                : 'Pay after completion (bKash / Nagad / Cash)'}
            </span>
          </div>

          {/* What's Included Checklist */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">
              {lang === 'bn' ? 'এই সেবায় যা অন্তর্ভুক্ত' : "What's Included"}
            </h4>
            <ul className="mt-3 space-y-2.5">
              {checklist.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed"
                >
                  <Check className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3.5 text-xs text-slate-500 leading-relaxed">
              {lang === 'bn' ? profile.noteBn : profile.noteEn}
            </p>
          </div>

          {/* Optional Sylhet Area Selector */}
          <div className="pt-4 border-t border-slate-100">
            <label
              htmlFor="modal-sylhet-area"
              className="flex items-center gap-1.5 text-xs font-semibold text-[#0F2544]"
            >
              <MapPin className="w-3.5 h-3.5 text-[#0D9488]" />
              <span>
                {lang === 'bn'
                  ? 'আপনার সিলেটের এলাকা নির্বাচন করুন (ঐচ্ছিক)'
                  : 'Select your Sylhet thana (optional)'}
              </span>
            </label>
            <select
              id="modal-sylhet-area"
              value={selectedAreaId}
              onChange={(e) => setSelectedAreaId(e.target.value)}
              className="mt-2 w-full px-3.5 py-2.5 text-sm text-[#0F2544] bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D9488] focus:border-[#0D9488] transition-colors"
            >
              <option value="">
                {lang === 'bn'
                  ? 'পরে বুকিং ফর্মে নির্বাচন করব'
                  : 'Choose later in the booking form'}
              </option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {areaName(lang, a)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Modal Footer — Single Primary CTA */}
        <div className="px-6 py-4 bg-[#F8FAFC] border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:text-[#0F2544] transition-colors whitespace-nowrap cursor-pointer"
          >
            {lang === 'bn' ? 'ফিরে যান' : 'Cancel'}
          </button>

          <button
            type="button"
            onClick={() =>
              onConfirmBook({
                serviceId: service.id,
                areaId: selectedAreaId || undefined,
              })
            }
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#FACC15] hover:bg-[#EAB308] text-[#0F2544] text-sm font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>
              {lang === 'bn' ? 'বুকিং এগিয়ে নিন' : 'Continue to Booking'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
