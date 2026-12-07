import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Compass,
  Disc3,
  Droplets,
  Hammer,
  LayoutGrid,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Star,
  ThermometerSnowflake,
  Wind,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { areaName, serviceName, t } from '../i18n';
import { CONTACT_EMAILS, OFFICE_LOCATION } from '../siteContact';
import type {
  AreaItem,
  EnrichedReview,
  Lang,
  PublicUser,
  ServiceItem,
} from '../types';
import {
  HomepageFaqSection,
  ServiceHubGuaranteeStrip,
} from './HomepageTrustAndFaq';
import { ServiceQuickBookModal } from './ServiceQuickBookModal';

interface SylhetBannerSlide {
  id: string;
  src: string;
  titleEn: string;
  titleBn: string;
  alt: string;
  objectPosition: string;
}

const SYLHET_BANNER_SLIDES: SylhetBannerSlide[] = [
  {
    id: 'tea_valleys',
    src: '/src/assets/images/sylhet_real_tea_valleys.jpg',
    titleEn: 'Sylhet Tea Valleys & Hills',
    titleBn: 'সিলেটের চা-বাগান ও পাহাড়',
    alt: 'Real golden-hour photograph of lush green Sylhet tea gardens framed by misty hills',
    objectPosition: '50% 42%',
  },
  {
    id: 'sylhet_city_view',
    src: '/src/assets/images/sylhet_real_city_view.jpg',
    titleEn: 'Sylhet City View',
    titleBn: 'সিলেট শহর দৃশ্য',
    alt: 'Real panoramic photograph of Sylhet City skyline, neighborhoods, trees, and avenues',
    objectPosition: '50% 62%',
  },
  {
    id: 'ali_amjad_clock',
    src: '/src/assets/images/sylhet_real_ali_amjad_tower.jpg',
    titleEn: "Ali Amjad's Clock Tower",
    titleBn: 'আলী আমজাদের ঘড়িঘর',
    alt: "Real daylight photograph of historic Ali Amjad's Clock Tower beside Keane Bridge in Sylhet",
    objectPosition: '50% 35%',
  },
  {
    id: 'jaflong',
    src: '/src/assets/images/sylhet_real_jaflong_river.jpg',
    titleEn: 'Jaflong · Piyain River',
    titleBn: 'জাফলং · পিয়াইন নদী',
    alt: 'Real photograph of wooden boats on the Piyain River in Jaflong, Sylhet with green hills behind',
    objectPosition: '50% 55%',
  },
  {
    id: 'shahjalal_dargah',
    src: '/src/assets/images/sylhet_real_shahjalal_dargah.jpg',
    titleEn: 'Hazrat Shah Jalal (R.) Dargah',
    titleBn: 'হযরত শাহজালাল (র.) মাজার',
    alt: 'Real photograph of the iconic Dargah Gate archway at Hazrat Shah Jalal Mazar Sharif in Sylhet',
    objectPosition: '50% 38%',
  },
];

// Clone the first slide at the tail so the last slide glides smoothly forward into slide 1 with zero rewind
const EXTENDED_SYLHET_SLIDES: SylhetBannerSlide[] = [
  ...SYLHET_BANNER_SLIDES,
  {
    ...SYLHET_BANNER_SLIDES[0],
    id: 'tea_valleys_loop_clone',
  },
];

type TradeCategoryKey = 'cooling_power' | 'appliances' | 'building' | 'other';

interface TradeCategoryDef {
  key: TradeCategoryKey;
  codeEn: string;
  codeBn: string;
  titleEn: string;
  titleBn: string;
  subtitleEn: string;
  subtitleBn: string;
}

const TRADE_CATEGORIES: TradeCategoryDef[] = [
  {
    key: 'cooling_power',
    codeEn: 'A',
    codeBn: 'ক',
    titleEn: 'Electrical & Cooling',
    titleBn: 'ইলেকট্রিক্যাল ও কুলিং',
    subtitleEn:
      'Power distribution, circuit safety, IPS lines & split/inverter AC specialists',
    subtitleBn:
      'বৈদ্যুতিক ওয়্যারিং, সার্কিট ব্রেকার, আইপিএস ও এসি সার্ভিসিং',
  },
  {
    key: 'appliances',
    codeEn: 'B',
    codeBn: 'খ',
    titleEn: 'Home Appliances',
    titleBn: 'হোম অ্যাপ্লায়েন্স',
    subtitleEn:
      'Kitchen & laundry diagnostics, compressors, drain pumps & cooling repairs',
    subtitleBn:
      'ফ্রিজ ও ওয়াশিং মেশিনের কম্প্রেসার, পাম্প ও কুলিং সমস্যার সমাধান',
  },
  {
    key: 'building',
    codeEn: 'C',
    codeBn: 'গ',
    titleEn: 'Plumbing, Masonry & Finishing',
    titleBn: 'প্লাম্বিং, রাজমিস্ত্রি ও টাইলস',
    subtitleEn:
      'Sanitary pipelines, water motors, plastering & precision floor/wall tiling',
    subtitleBn:
      'পাইপলাইন, পানির মোটর, দেয়াল প্লাস্টার ও নিখুঁত টাইলস ফিটিং',
  },
  {
    key: 'other',
    codeEn: 'D',
    codeBn: 'ঘ',
    titleEn: 'Additional Home Services',
    titleBn: 'অন্যান্য হোম সেবা',
    subtitleEn:
      'Specialized household trades added from the ServiceHub dispatch desk',
    subtitleBn:
      'সার্ভিসহাব অ্যাডমিন ডেস্ক থেকে যুক্ত অতিরিক্ত হোম সেবা',
  },
];

interface TradeMeta {
  category: TradeCategoryKey;
  Icon: LucideIcon;
  scopeEn: string;
  scopeBn: string;
}

function getTradeMeta(svc: ServiceItem): TradeMeta {
  const key = `${svc.id} ${svc.nameEn}`.toLowerCase();
  if (key.includes('electric') || key.includes('wiring') || key.includes('ips')) {
    return {
      category: 'cooling_power',
      Icon: Zap,
      scopeEn:
        'Distribution boards, circuit breakers, IPS lines, ceiling fans & full residential wiring.',
      scopeBn:
        'মেইন বোর্ড, সার্কিট ব্রেকার, আইপিএস লাইন, ফ্যান ও বাসার সম্পূর্ণ ওয়্যারিং।',
    };
  }
  if (key.includes('ac') || key.includes('cooling')) {
    return {
      category: 'cooling_power',
      Icon: Wind,
      scopeEn:
        'Split & inverter AC servicing, cooling diagnostics, gas refilling & water leak fixes.',
      scopeBn:
        'স্প্লিট ও ইনভার্টার এসি সার্ভিসিং, কুলিং চেক, গ্যাস রিফিল ও পানি পড়া সমাধান।',
    };
  }
  if (key.includes('fridge') || key.includes('refrigerator')) {
    return {
      category: 'appliances',
      Icon: ThermometerSnowflake,
      scopeEn:
        'Compressor relays, thermostat calibration, gas charging & dual-chamber cooling faults.',
      scopeBn:
        'কম্প্রেসার রিলে, থার্মোস্ট্যাট, গ্যাস চার্জিং ও ফ্রিজ ঠান্ডা না হওয়ার সমাধান।',
    };
  }
  if (key.includes('washer') || key.includes('washing')) {
    return {
      category: 'appliances',
      Icon: Disc3,
      scopeEn:
        'Front-load & top-load drum bearings, drain pumps, spin errors & inlet valves.',
      scopeBn:
        'ফ্রন্ট-লোড ও টপ-লোড ড্রাম, ড্রেন পাম্প, স্পিন ত্রুটি ও ওয়াটার ভালভ মেরামত।',
    };
  }
  if (
    key.includes('oven') ||
    key.includes('microwave') ||
    key.includes('geyser') ||
    key.includes('appliance')
  ) {
    return {
      category: 'appliances',
      Icon: Wrench,
      scopeEn:
        'Heating elements, power boards, thermostat sensors & full household appliance care.',
      scopeBn:
        'হিটিং এলিমেন্ট, পাওয়ার বোর্ড, থার্মোস্ট্যাট ও হোম অ্যাপ্লায়েন্স মেরামত।',
    };
  }
  if (key.includes('plumb') || key.includes('sanitary')) {
    return {
      category: 'building',
      Icon: Droplets,
      scopeEn:
        'Concealed bathroom pipes, basin mixers, kitchen traps, water motors & pressure checks.',
      scopeBn:
        'বাথরুম পাইপলাইন, বেসিন মিক্সার, কিচেন সিঙ্ক লিকেজ ও পানির মোটর মেরামত।',
    };
  }
  if (key.includes('mason')) {
    return {
      category: 'building',
      Icon: Hammer,
      scopeEn:
        'Wall plastering, damp-proof patching, staircase finishing & structural home repairs.',
      scopeBn:
        'দেয়াল প্লাস্টার, ড্যাম্প প্রতিরোধ, সিঁড়ি ফিনিশিং ও বাসার রাজমিস্ত্রি কাজ।',
    };
  }
  if (key.includes('tile')) {
    return {
      category: 'building',
      Icon: LayoutGrid,
      scopeEn:
        'Precision ceramic & porcelain floor leveling, bathroom wall tiling & clean grouting.',
      scopeBn:
        'নিখুঁত লেভেলিংসহ মেঝে ও বাথরুমের সিরামিক টাইলস বসানো ও গ্রাউটিং।',
    };
  }
  if (key.includes('paint') || key.includes('carpenter') || key.includes('glass')) {
    return {
      category: 'building',
      Icon: Hammer,
      scopeEn:
        'Interior finishing, woodwork fittings, wall prep & clean residential renovation work.',
      scopeBn:
        'ইন্টেরিয়র ফিনিশিং, কাঠের কাজ, দেয়াল প্রস্তুতি ও বাসার সংস্কার সেবা।',
    };
  }
  return {
    category: 'other',
    Icon: Wrench,
    scopeEn:
      'NID-verified Sylhet specialist dispatched with one transparent upfront rate.',
    scopeBn:
      'এনআইডি-যাচাইকৃত সিলেট টেকনিশিয়ান, আগেই স্বচ্ছ মূল্যে সেবা।',
  };
}

const SYLHET_LANDMARKS: Record<string, { en: string; bn: string }> = {
  area_kotwali: {
    en: 'Zindabazar, Amberkhana & Keane Bridge',
    bn: 'জিন্দাবাজার, আম্বরখানা ও ক্বীন ব্রিজ',
  },
  area_jalalabad: {
    en: 'Subidbazar, Modina Market & SUST',
    bn: 'সুবিদবাজার, মদিনা মার্কেট ও শাবিপ্রবি',
  },
  area_shahporan: {
    en: 'Tilagarh, Major Tila & Shrine Road',
    bn: 'টিলাগড়, মেজরটিলা ও শাহপরান রোড',
  },
  area_moglabazar: {
    en: 'Moglabazar & Fenchuganj Link Road',
    bn: 'মোগলাবাজার ও ফেঞ্চুগঞ্জ লিংক রোড',
  },
  area_south_surma: {
    en: 'Kadamtali & Humayun Rashid Square',
    bn: 'কদমতলী ও হুমায়ুন রশীদ চত্বর',
  },
  area_airport: {
    en: 'Osmani Airport & Lakkatura Tea Valley',
    bn: 'ওসমানী বিমানবন্দর ও লাক্কাতুড়া চা-বাগান',
  },
  area_beanibazar: {
    en: 'Beanibazar Pourashava & Charkhai',
    bn: 'বিয়ানীবাজার পৌরসভা ও চারখাই',
  },
  area_golapganj: {
    en: 'Golapganj Bazar & Dhaka Dakshin',
    bn: 'গোলাপগঞ্জ বাজার ও ঢাকাদক্ষিণ',
  },
  area_bishwanath: {
    en: 'Bishwanath Bazar & Ramerdhara',
    bn: 'বিশ্বনাথ বাজার ও রামেরধরা',
  },
  area_jaintiapur: {
    en: 'Jaintiapur, Haripur & Jaflong Highway',
    bn: 'জৈন্তাপুর, হরিপুর ও জাফলং রোড',
  },
};

function getAreaLandmark(area: AreaItem, lang: Lang): string {
  const known = SYLHET_LANDMARKS[area.id];
  if (known) return lang === 'bn' ? known.bn : known.en;
  return lang === 'bn'
    ? 'সিলেট বিভাগ · একই দিনে ডিসপ্যাচ'
    : 'Sylhet Division · Same-day dispatch';
}

// Turns a local BD number like "01789-463474" into "+8801789463474" for tel: links.
function telHref(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  return digits.startsWith('0') ? `+88${digits}` : digits;
}

interface HomePageProps {
  lang: Lang;
  user: PublicUser | null;
  services: ServiceItem[];
  areas: AreaItem[];
  reviews: EnrichedReview[];
  publicStats: {
    verifiedWorkers: number;
    completedJobs: number;
    areasCovered: number;
    servicesOffered: number;
  };
  onNavigate: (route: string) => void;
  onBookWithPreset: (preset: { serviceId?: string; areaId?: string }) => void;
  contactPhone: string;
}

export function HomePage({
  lang,
  contactPhone,
  user,
  services,
  areas,
  reviews,
  publicStats,
  onNavigate,
  onBookWithPreset,
}: HomePageProps) {
  const [bannerTrackIdx, setBannerTrackIdx] = useState(0);
  const [bannerInstantSnap, setBannerInstantSnap] = useState(false);
  const [bannerPaused, setBannerPaused] = useState(false);
  const [failedBannerSrcs, setFailedBannerSrcs] = useState<
    Record<string, boolean>
  >({});
  const [selectedTrade, setSelectedTrade] = useState<{
    svc: ServiceItem;
    categoryLabel: string;
    Icon: LucideIcon;
    scopeSummary: string;
  } | null>(null);
  const [reviewsVisible, setReviewsVisible] = useState(false);
  const reviewsSectionRef = useRef<HTMLElement | null>(null);

  const activeBannerIdx = bannerTrackIdx % SYLHET_BANNER_SLIDES.length;

  const snapBannerToStart = () => {
    setBannerInstantSnap(true);
    setBannerTrackIdx(0);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setBannerInstantSnap(false);
      });
    });
  };

  useEffect(() => {
    const target = reviewsSectionRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') {
      setReviewsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setReviewsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -32px 0px' }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  // Auto-advance the 5 real Sylhet landmark photos every 5 seconds in an endless forward loop
  useEffect(() => {
    if (bannerPaused) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const timer = window.setInterval(() => {
      setBannerInstantSnap(false);
      setBannerTrackIdx((prev) =>
        prev >= SYLHET_BANNER_SLIDES.length ? 1 : prev + 1
      );
    }, 5000);
    return () => window.clearInterval(timer);
  }, [bannerPaused]);

  // Safety reset in case a backgrounded tab misses transitionend on the cloned tail slide
  useEffect(() => {
    if (bannerTrackIdx !== SYLHET_BANNER_SLIDES.length) return;
    const fallback = window.setTimeout(() => {
      snapBannerToStart();
    }, 1050);
    return () => window.clearTimeout(fallback);
  }, [bannerTrackIdx]);

  const handleSelectBannerSlide = (idx: number) => {
    if (idx === activeBannerIdx) return;
    if (bannerTrackIdx === SYLHET_BANNER_SLIDES.length - 1 && idx === 0) {
      setBannerInstantSnap(false);
      setBannerTrackIdx(SYLHET_BANNER_SLIDES.length);
      return;
    }
    if (bannerTrackIdx === SYLHET_BANNER_SLIDES.length) {
      setBannerInstantSnap(true);
      setBannerTrackIdx(0);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setBannerInstantSnap(false);
          setBannerTrackIdx(idx);
        });
      });
      return;
    }
    setBannerInstantSnap(false);
    setBannerTrackIdx(idx);
  };

  const handlePrimaryBook = () => {
    if (user?.role === 'customer') {
      onNavigate('/customer');
    } else if (user) {
      onNavigate(`/${user.role}`);
    } else {
      onNavigate('/register/customer');
    }
  };

  const avgRating =
    reviews.length > 0
      ? (
          reviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) /
          reviews.length
        ).toFixed(1)
      : '5.0';

  // Organize services into structured, photo-free category groups with sequential numbering
  let runningTradeIndex = 0;
  const groupedServices = TRADE_CATEGORIES.map((cat) => {
    const matched = services
      .filter((svc) => getTradeMeta(svc).category === cat.key)
      .map((svc) => {
        runningTradeIndex += 1;
        return {
          svc,
          meta: getTradeMeta(svc),
          displayIndex: runningTradeIndex,
        };
      });
    return { ...cat, items: matched };
  }).filter((group) => group.items.length > 0);

  const renderCriteriaLine = (text: string) => {
    const colonIdx = text.indexOf(':');
    if (colonIdx === -1) return text;
    return (
      <>
        <strong className="font-bold text-[#0B1F4D]">
          {text.slice(0, colonIdx + 1)}
        </strong>
        {text.slice(colonIdx + 1)}
      </>
    );
  };

  return (
    <div className="bg-[#F8FAFC] home-commercial-shell">
      {/* ===================================================================== */}
      {/* HERO SECTION (#0B1F4D, solid translucent geometric circles, no grad)  */}
      {/* ===================================================================== */}
      <section className="relative bg-[#0B1F4D] text-white overflow-hidden">
        {/* Decorative Translucent Solid Circles (No Gradients) */}
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-[420px] h-[420px] rounded-full bg-white/[0.04]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 -left-24 w-[380px] h-[380px] rounded-full border-[36px] border-white/[0.04]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[720px] h-[720px] rounded-full border border-white/[0.04]"
          aria-hidden="true"
        />

        <div className="relative z-10 max-w-[1180px] mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-24 sm:pb-28">
          <div className="grid grid-cols-1 min-[900px]:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Copy Column */}
            <div className="min-[900px]:col-span-6 flex flex-col justify-center">
              <div className="inline-flex items-center gap-2 self-start px-3.5 py-1.5 rounded-full bg-[#152E69] border border-white/10 text-[12px] font-semibold text-slate-200">
                <span
                  className="w-2 h-2 rounded-full bg-[#2DD4BF] shrink-0"
                  aria-hidden="true"
                />
                <span>{t(lang, 'heroKicker')}</span>
              </div>

              <h1
                className="home-heading mt-5 text-[36px] sm:text-[46px] lg:text-[54px] font-extrabold leading-[1.06] tracking-[-0.03em] text-white max-w-[560px]"
                style={{ textWrap: 'balance' }}
              >
                <span>{t(lang, 'heroTitleMain')} </span>
                <span className="text-[#FFC72C]">
                  {t(lang, 'heroTitleHighlight')}
                </span>
              </h1>

              <p className="mt-5 text-[15px] text-slate-300 leading-[1.68] max-w-[520px]">
                {t(lang, 'heroLead')}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={handlePrimaryBook}
                  className="home-cta-btn inline-flex items-center gap-2 px-6 py-3.5 bg-[#FFC72C] hover:bg-[#F5BA14] text-[#0B1F4D] font-extrabold text-[14px] rounded-[12px] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{t(lang, 'heroPrimaryCta')}</span>
                  <svg
                    className="w-4 h-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/register/worker')}
                  className="home-cta-btn inline-flex items-center gap-2 px-5.5 py-3.5 border border-white/25 hover:border-[#FFC72C]/75 hover:bg-white/[0.06] text-white font-bold text-[14px] rounded-[12px] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t(lang, 'heroSecondaryCta')}
                </button>
              </div>

              {/* Three Trust Marks with Check Icons */}
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] font-medium text-slate-300">
                {[
                  t(lang, 'heroTrust1'),
                  t(lang, 'heroTrust2'),
                  t(lang, 'heroTrust3'),
                ].map((label) => (
                  <span key={label} className="inline-flex items-center gap-1.5">
                    <svg
                      className="w-4 h-4 text-[#2DD4BF] shrink-0"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>{label}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* Right Interactive Visual Panel (Blue Geometric Backdrop + Floating Job Card) */}
            <div className="min-[900px]:col-span-6 flex justify-center min-[900px]:justify-end">
              <div className="home-hero-visual relative w-full max-w-[490px] pt-4 pb-5 px-2 sm:px-4">
                {/* Geometric Blue Panel (No Gradients) */}
                <div className="relative rounded-[28px] bg-[#1840A5] p-6 sm:p-8 min-h-[330px] sm:min-h-[360px] flex items-center justify-center border border-white/10">
                  {/* Clipped Translucent Geometric Circles */}
                  <div
                    className="pointer-events-none absolute inset-0 rounded-[28px] overflow-hidden"
                    aria-hidden="true"
                  >
                    <div className="absolute -top-16 -right-12 w-56 h-56 rounded-full bg-white/[0.07]" />
                    <div className="absolute -bottom-20 -left-16 w-64 h-64 rounded-full bg-[#0B1F4D]/35" />
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 rounded-full border border-white/[0.08]" />
                  </div>

                  {/* Top-Right Floating Badge: NID + Photo verified */}
                  <div className="home-hero-badge absolute -top-3.5 right-3 sm:-right-3 z-20 inline-flex items-center gap-2 px-3.5 py-2 rounded-[14px] bg-white border border-[#E1E8F6] text-[#0B1F4D] text-[12px] font-extrabold whitespace-nowrap">
                    <span className="w-6 h-6 rounded-[8px] bg-[#E6FAF7] text-[#0D9488] flex items-center justify-center shrink-0">
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <span>{t(lang, 'heroBadgeNid')}</span>
                  </div>

                  {/* White Floating Job Card (Tilts & Lifts on Hero Visual Hover) */}
                  <div className="home-hero-job-card relative z-10 w-full max-w-[332px] bg-white rounded-[22px] p-5 sm:p-6 text-left border border-[#E1E8F6]">
                    <div className="text-[12px] font-semibold text-[#5A6A8F]">
                      {t(lang, 'heroCardReq')}
                    </div>

                    <div className="mt-2 flex items-baseline gap-2.5">
                      <span className="home-heading text-[32px] sm:text-[34px] font-extrabold text-[#0B1F4D] leading-none tabular-nums">
                        ৳1,850
                      </span>
                      <span className="text-[12.5px] font-semibold text-[#5A6A8F]">
                        {t(lang, 'heroCardTotal')}
                      </span>
                    </div>

                    {/* 4-Step Progress Bar (3 Done in Teal) */}
                    <div
                      className="mt-4 grid grid-cols-4 gap-2"
                      role="img"
                      aria-label="Job progress: 3 of 4 steps completed"
                    >
                      <span className="h-[5px] rounded-full bg-[#0D9488]" />
                      <span className="h-[5px] rounded-full bg-[#0D9488]" />
                      <span className="h-[5px] rounded-full bg-[#0D9488]" />
                      <span className="h-[5px] rounded-full bg-[#DCE5F7]" />
                    </div>

                    {/* Assigned Technician Row */}
                    <div className="mt-4 p-3 rounded-[14px] bg-[#F5F8FF] border border-[#E1E8F6] flex items-center gap-3">
                      <span className="w-10 h-10 rounded-[11px] bg-[#0B1F4D] text-[#FFC72C] font-extrabold text-[13px] tracking-tight flex items-center justify-center shrink-0">
                        RT
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-extrabold text-[#0B1F4D] leading-snug truncate">
                          {t(lang, 'heroCardTechRole')}
                        </div>
                        <div className="text-[11.5px] font-semibold text-[#5A6A8F] mt-0.5 truncate">
                          {t(lang, 'heroCardTechSub')}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Bottom-Left Floating Yellow Badge: 7-day warranty */}
                  <div className="home-hero-badge absolute -bottom-3.5 left-3 sm:-left-3 z-20 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFC72C] text-[#0B1F4D] text-[12px] font-extrabold whitespace-nowrap">
                    <span>{t(lang, 'heroBadgeWarranty')}</span>
                  </div>

                  {/* Bottom-Right Floating White Badge: Pay after work is done */}
                  <div className="home-hero-badge absolute -bottom-3.5 right-3 sm:-right-2 z-20 inline-flex items-center gap-2 px-3.5 py-2 rounded-[14px] bg-white border border-[#E1E8F6] text-[#0B1F4D] text-[12px] font-extrabold whitespace-nowrap">
                    <span className="w-6 h-6 rounded-[8px] bg-[#EAF1FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="2" y="5" width="20" height="14" rx="2" />
                        <path d="M2 10h20" />
                      </svg>
                    </span>
                    <span>{t(lang, 'heroBadgePay')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* OVERLAPPING LIVE STATS ROW + PORTALS BY ROLE (#F5F8FF)                */}
      {/* ===================================================================== */}
      <section className="bg-[#F5F8FF] pb-16 sm:pb-20">
        <div className="max-w-[1180px] mx-auto px-4 sm:px-6">
          {/* 4 Overlapping White Stat Cards */}
          <div className="-mt-[54px] relative z-20 grid grid-cols-1 sm:grid-cols-2 min-[900px]:grid-cols-4 gap-4 sm:gap-5">
            {/* Stat 1: Verified Technicians */}
            <div className="home-stat-card bg-white border border-[#E1E8F6] rounded-[20px] p-5 flex items-center gap-4">
              <div className="home-stat-icon w-12 h-12 rounded-[14px] bg-[#FFF6D6] text-[#D97706] flex items-center justify-center shrink-0">
                <svg
                  className="w-5 h-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="m16 11 2 2 4-4" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="home-heading text-[28px] font-extrabold text-[#0B1F4D] leading-none tabular-nums">
                  {publicStats.verifiedWorkers}
                </div>
                <div className="text-[12.5px] font-semibold text-[#5A6A8F] mt-1.5 leading-snug">
                  {t(lang, 'statWorkers')}
                </div>
              </div>
            </div>

            {/* Stat 2: Completed Jobs */}
            <div className="home-stat-card bg-white border border-[#E1E8F6] rounded-[20px] p-5 flex items-center gap-4">
              <div className="home-stat-icon w-12 h-12 rounded-[14px] bg-[#E6FAF7] text-[#0D9488] flex items-center justify-center shrink-0">
                <svg
                  className="w-5 h-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="home-heading text-[28px] font-extrabold text-[#0B1F4D] leading-none tabular-nums">
                  {publicStats.completedJobs}
                </div>
                <div className="text-[12.5px] font-semibold text-[#5A6A8F] mt-1.5 leading-snug">
                  {t(lang, 'statCompleted')}
                </div>
              </div>
            </div>

            {/* Stat 3: Sylhet Thanas Covered */}
            <div className="home-stat-card bg-white border border-[#E1E8F6] rounded-[20px] p-5 flex items-center gap-4">
              <div className="home-stat-icon w-12 h-12 rounded-[14px] bg-[#EAF1FF] text-[#2563EB] flex items-center justify-center shrink-0">
                <svg
                  className="w-5 h-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="home-heading text-[28px] font-extrabold text-[#0B1F4D] leading-none tabular-nums">
                  {areas.length || publicStats.areasCovered}
                </div>
                <div className="text-[12.5px] font-semibold text-[#5A6A8F] mt-1.5 leading-snug">
                  {t(lang, 'statAreas')}
                </div>
              </div>
            </div>

            {/* Stat 4: Specialized Trades */}
            <div className="home-stat-card bg-white border border-[#E1E8F6] rounded-[20px] p-5 flex items-center gap-4">
              <div className="home-stat-icon w-12 h-12 rounded-[14px] bg-[#F3EEFF] text-[#6D28D9] flex items-center justify-center shrink-0">
                <svg
                  className="w-5 h-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="home-heading text-[28px] font-extrabold text-[#0B1F4D] leading-none tabular-nums">
                  {services.length || publicStats.servicesOffered}
                </div>
                <div className="text-[12.5px] font-semibold text-[#5A6A8F] mt-1.5 leading-snug">
                  {t(lang, 'statTrades')}
                </div>
              </div>
            </div>
          </div>

          {/* Portals by Role Header */}
          <div className="mt-16 sm:mt-20 grid grid-cols-1 min-[900px]:grid-cols-12 gap-5 items-end">
            <div className="min-[900px]:col-span-7">
              <div className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-[#0D9488]">
                {t(lang, 'portalsEyebrow')}
              </div>
              <h2
                className="home-heading mt-2 text-[28px] sm:text-[34px] font-extrabold text-[#0B1F4D] leading-[1.15]"
                style={{ textWrap: 'balance' }}
              >
                {t(lang, 'portalsHeading')}
              </h2>
            </div>
            <div className="min-[900px]:col-span-5">
              <p className="text-[14px] text-[#5A6A8F] leading-relaxed min-[900px]:text-right">
                {t(lang, 'portalsSub')}
              </p>
            </div>
          </div>

          {/* Three Role Portal Cards */}
          <div className="mt-9 grid grid-cols-1 min-[900px]:grid-cols-3 gap-6">
            {/* 01 · Customer Portal (Amber #F59E0B) */}
            <article className="home-portal-card home-portal-amber bg-white border border-[#E1E8F6] rounded-[24px] overflow-hidden flex flex-col">
              <div className="h-[6px] w-full bg-[#F59E0B]" aria-hidden="true" />
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="home-portal-icon w-[54px] h-[54px] rounded-[16px] bg-[#FFF7DF] text-[#D97706] flex items-center justify-center shrink-0">
                      <svg
                        className="w-6 h-6"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                        <polyline points="9 22 9 12 15 12 15 22" />
                      </svg>
                    </div>
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#5A6A8F]">
                      01 · {t(lang, 'roleCustomer')}
                    </span>
                  </div>

                  <h3 className="home-heading mt-5 text-[20px] font-extrabold text-[#0B1F4D]">
                    {t(lang, 'custCriteriaTitle')}
                  </h3>
                  <p className="mt-2.5 text-[14px] text-[#5A6A8F] leading-[1.65]">
                    {t(lang, 'custCriteriaDesc')}
                  </p>
                  <p className="mt-5 pt-4 border-t border-dashed border-[#D6E0F5] text-[12.5px] text-[#5A6A8F] leading-[1.6]">
                    {renderCriteriaLine(t(lang, 'custCriteriaNeeds'))}
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('/register/customer')}
                    className="home-cta-btn px-4.5 py-2.5 text-[13px] font-extrabold bg-[#FFC72C] hover:bg-[#F5BA14] text-[#0B1F4D] rounded-[11px] whitespace-nowrap cursor-pointer"
                  >
                    {t(lang, 'tabRegister')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login?role=customer')}
                    className="home-cta-btn px-4.5 py-2.5 text-[13px] font-bold border border-[#D6E0F5] bg-white hover:border-[#0B1F4D] text-[#0B1F4D] rounded-[11px] whitespace-nowrap cursor-pointer"
                  >
                    {t(lang, 'tabSignIn')}
                  </button>
                </div>
              </div>
            </article>

            {/* 02 · Technician (Worker) Portal (Teal #0D9488) */}
            <article className="home-portal-card home-portal-teal bg-white border border-[#E1E8F6] rounded-[24px] overflow-hidden flex flex-col">
              <div className="h-[6px] w-full bg-[#0D9488]" aria-hidden="true" />
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="home-portal-icon w-[54px] h-[54px] rounded-[16px] bg-[#E6FAF7] text-[#0D9488] flex items-center justify-center shrink-0">
                      <svg
                        className="w-6 h-6"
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
                    </div>
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#5A6A8F]">
                      02 · {t(lang, 'roleWorker')}
                    </span>
                  </div>

                  <h3 className="home-heading mt-5 text-[20px] font-extrabold text-[#0B1F4D]">
                    {t(lang, 'workerCriteriaTitle')}
                  </h3>
                  <p className="mt-2.5 text-[14px] text-[#5A6A8F] leading-[1.65]">
                    {t(lang, 'workerCriteriaDesc')}
                  </p>
                  <p className="mt-5 pt-4 border-t border-dashed border-[#D6E0F5] text-[12.5px] text-[#5A6A8F] leading-[1.6]">
                    {renderCriteriaLine(t(lang, 'workerCriteriaNeeds'))}
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('/register/worker')}
                    className="home-cta-btn px-4.5 py-2.5 text-[13px] font-extrabold bg-[#0D9488] hover:bg-[#0F766E] text-white rounded-[11px] whitespace-nowrap cursor-pointer"
                  >
                    {t(lang, 'tabWorkerRegister')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login?role=worker')}
                    className="home-cta-btn px-4.5 py-2.5 text-[13px] font-bold border border-[#D6E0F5] bg-white hover:border-[#0B1F4D] text-[#0B1F4D] rounded-[11px] whitespace-nowrap cursor-pointer"
                  >
                    {t(lang, 'tabSignIn')}
                  </button>
                </div>
              </div>
            </article>

            {/* 03 · Admin Operations Portal (Navy #0B1F4D) */}
            <article className="home-portal-card home-portal-navy bg-white border border-[#E1E8F6] rounded-[24px] overflow-hidden flex flex-col">
              <div className="h-[6px] w-full bg-[#0B1F4D]" aria-hidden="true" />
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="home-portal-icon w-[54px] h-[54px] rounded-[16px] bg-[#EEF3FF] text-[#0B1F4D] flex items-center justify-center shrink-0">
                      <svg
                        className="w-6 h-6"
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
                    </div>
                    <span className="text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#5A6A8F]">
                      03 · {t(lang, 'roleAdmin')}
                    </span>
                  </div>

                  <h3 className="home-heading mt-5 text-[20px] font-extrabold text-[#0B1F4D]">
                    {t(lang, 'adminCriteriaTitle')}
                  </h3>
                  <p className="mt-2.5 text-[14px] text-[#5A6A8F] leading-[1.65]">
                    {t(lang, 'adminCriteriaDesc')}
                  </p>
                  <p className="mt-5 pt-4 border-t border-dashed border-[#D6E0F5] text-[12.5px] text-[#5A6A8F] leading-[1.6]">
                    {renderCriteriaLine(t(lang, 'adminCriteriaNeeds'))}
                  </p>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('/login?role=admin')}
                    className="home-cta-btn px-4.5 py-2.5 text-[13px] font-extrabold bg-[#0B1F4D] hover:bg-[#142D6B] text-white rounded-[11px] whitespace-nowrap cursor-pointer"
                  >
                    {t(lang, 'roleAdmin')} {t(lang, 'tabSignIn')}
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* ServiceHub Operational Trust & Guarantee Strip */}
      <ServiceHubGuaranteeStrip
        lang={lang}
        verifiedWorkers={publicStats.verifiedWorkers}
        areasCount={areas.length || publicStats.areasCovered}
      />

      {/* ===================================================================== */}
      {/* SECTION 01 (UP TOP): PHOTO-FREE CATEGORY-GROUPED SERVICES SHOWCASE    */}
      {/* ===================================================================== */}
      <section
        id="services"
        className="scroll-mt-20 bg-[#F8FAFC] border-b border-slate-200 py-20 lg:py-24"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Classic Editorial Section Header */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-10 border-b border-slate-200">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2.5 text-xs font-semibold tracking-wide text-[#0D9488]">
                <span className="w-6 h-px bg-[#0D9488]" aria-hidden="true" />
                <span>
                  {lang === 'bn'
                    ? '০১ · হোম রিপেয়ার সেবাসমূহ'
                    : '01 · Home Repair Trades'}
                </span>
              </div>
              <h2
                className="mt-3 text-3xl sm:text-4xl font-bold text-[#0F2544] tracking-tight leading-[1.15]"
                style={{ textWrap: 'balance' }}
              >
                {lang === 'bn'
                  ? 'বিভাগ অনুযায়ী সিলেটের হোম টেকনিশিয়ান সেবা'
                  : 'Home Repair Trades by Category'}
              </h2>
              <p className="mt-3 text-base text-slate-600 leading-relaxed">
                {t(lang, 'sectionServicesSub')}
              </p>
            </div>

            <div className="flex items-center gap-6 shrink-0 border-t lg:border-t-0 pt-4 lg:pt-0 border-slate-200">
              <div>
                <div className="font-mono tabular-nums text-2xl font-bold text-[#0F2544]">
                  {String(services.length).padStart(2, '0')}
                </div>
                <div className="text-xs text-slate-500">
                  {lang === 'bn' ? 'সক্রিয় সেবা' : 'Active Trades'}
                </div>
              </div>
              <div className="w-px h-9 bg-slate-200" aria-hidden="true" />
              <div>
                <div className="font-mono tabular-nums text-2xl font-bold text-[#0D9488]">
                  {String(groupedServices.length).padStart(2, '0')}
                </div>
                <div className="text-xs text-slate-500">
                  {lang === 'bn' ? 'সেবা বিভাগ' : 'Service Groups'}
                </div>
              </div>
              <div className="hidden sm:block w-px h-9 bg-slate-200" aria-hidden="true" />
              <div className="hidden sm:block text-xs text-slate-600 leading-snug max-w-[175px]">
                {lang === 'bn'
                  ? 'প্রতিটি কাজের আগে অ্যাডমিন ডেস্ক থেকে স্বচ্ছ চূড়ান্ত মূল্য।'
                  : 'One upfront BDT price confirmed before dispatch.'}
              </div>
            </div>
          </div>

          {/* Section-Wise Category Groups — Crisp White Cards with Teal Icon Marks */}
          <div className="mt-12 space-y-12">
            {groupedServices.map((group) => {
              const gridColsClass =
                group.items.length >= 3
                  ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
                  : 'grid-cols-1 md:grid-cols-2';

              return (
                <div key={group.key}>
                  {/* Category Group Sub-Header */}
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#0D9488]">
                        <span className="font-mono tabular-nums">
                          {lang === 'bn' ? group.codeBn : group.codeEn}
                        </span>
                        <span aria-hidden="true">·</span>
                        <h3 className="text-base sm:text-lg font-bold text-[#0F2544] tracking-tight">
                          {lang === 'bn' ? group.titleBn : group.titleEn}
                        </h3>
                      </div>
                      <p className="mt-1 text-sm text-slate-500">
                        {lang === 'bn' ? group.subtitleBn : group.subtitleEn}
                      </p>
                    </div>

                    <div className="hidden sm:flex items-center gap-3 shrink-0 pb-1">
                      <span
                        className="w-16 h-px bg-slate-200"
                        aria-hidden="true"
                      />
                      <span className="font-mono tabular-nums text-xs text-slate-500">
                        {String(group.items.length).padStart(2, '0')}{' '}
                        {lang === 'bn'
                          ? 'সেবা'
                          : group.items.length === 1
                            ? 'Trade'
                            : 'Trades'}
                      </span>
                    </div>
                  </div>

                  {/* Crisp White Trade Cards */}
                  <div className={`grid ${gridColsClass} gap-5`}>
                    {group.items.map(({ svc, meta, displayIndex }) => {
                      const TradeIcon = meta.Icon;
                      const numLabel = String(displayIndex).padStart(2, '0');
                      const primaryLabel = serviceName(lang, svc);
                      const secondaryLabel =
                        lang === 'bn' ? svc.nameEn : svc.nameBn;

                      return (
                        <article
                          key={svc.id}
                          className="home-trade-card group rounded-2xl p-6 flex flex-col justify-between"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-4">
                              <div className="home-trade-icon w-11 h-11 rounded-xl flex items-center justify-center shrink-0">
                                <TradeIcon className="w-5 h-5" />
                              </div>
                              <span className="home-trade-num home-heading tabular-nums text-2xl font-extrabold leading-none select-none">
                                {numLabel}
                              </span>
                            </div>

                            <h4 className="mt-4 text-lg font-bold text-[#0F2544] tracking-tight">
                              {primaryLabel}
                            </h4>
                            {secondaryLabel && secondaryLabel !== primaryLabel && (
                              <p className="mt-0.5 text-xs text-slate-500">
                                {secondaryLabel}
                              </p>
                            )}
                            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                              {lang === 'bn' ? meta.scopeBn : meta.scopeEn}
                            </p>
                          </div>

                          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                              <ShieldCheck className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                              <span>
                                {lang === 'bn'
                                  ? 'আগেই স্বচ্ছ মূল্য · এনআইডি যাচাইকৃত'
                                  : 'Upfront Price · NID-Verified'}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedTrade({
                                  svc,
                                  categoryLabel:
                                    lang === 'bn'
                                      ? `${group.codeBn} · ${group.titleBn}`
                                      : `${group.codeEn} · ${group.titleEn}`,
                                  Icon: meta.Icon,
                                  scopeSummary:
                                    lang === 'bn' ? meta.scopeBn : meta.scopeEn,
                                })
                              }
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2544] hover:text-[#0D9488] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span>
                                {lang === 'bn'
                                  ? 'বিবরণ ও বুকিং'
                                  : 'View Scope & Book'}
                              </span>
                              <ArrowRight className="home-trade-arrow w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="home-hover-bar" aria-hidden="true" />
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Clean Closing Booking Strip */}
          <div className="mt-12 pt-6 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-slate-600">
              {lang === 'bn'
                ? 'কোনো দরদাম নয় — কাজ শেষে উভয়ের নিশ্চিতকরণের পর বিকাশ, নগদ বা ক্যাশে পরিশোধ করুন।'
                : 'No haggling — confirm work completion together before paying via bKash, Nagad, or Cash.'}
            </p>
            <button
              type="button"
              onClick={handlePrimaryBook}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F2544] hover:bg-[#173663] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
            >
              <span>
                {lang === 'bn' ? 'এখনই সেবা অনুরোধ দিন' : 'Request Any Service'}
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[#FACC15]" />
            </button>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 02 (DOWN BELOW): STANDALONE CLASSIC SYLHET AREAS SHOWCASE     */}
      {/* ===================================================================== */}
      <section
        id="areas"
        className="bg-[#0F2544] text-white border-b border-slate-800 py-20 lg:py-24"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Classic Sylhet Golden-Hour 5-Landmark Looping Banner */}
          <div
            className="sylhet-banner-shell relative rounded-2xl overflow-hidden border border-slate-700/80 bg-[#0A1930]"
            onMouseEnter={() => setBannerPaused(true)}
            onMouseLeave={() => setBannerPaused(false)}
            onFocus={() => setBannerPaused(true)}
            onBlur={() => setBannerPaused(false)}
          >
            <div className="relative min-h-[290px] sm:min-h-[360px] flex flex-col justify-between">
              {/* Seamless Infinite Forward-Sliding Track (5 Real Photos + Cloned Slide 1) */}
              <div
                className={`sylhet-banner-track absolute inset-0 flex h-full w-full ${
                  bannerInstantSnap ? 'sylhet-banner-track-instant' : ''
                }`}
                style={{ transform: `translateX(-${bannerTrackIdx * 100}%)` }}
                onTransitionEnd={(e) => {
                  if (
                    e.target === e.currentTarget &&
                    e.propertyName === 'transform' &&
                    bannerTrackIdx === SYLHET_BANNER_SLIDES.length
                  ) {
                    snapBannerToStart();
                  }
                }}
              >
                {EXTENDED_SYLHET_SLIDES.map((slide) => (
                  <div
                    key={slide.id}
                    className="relative w-full h-full shrink-0 overflow-hidden"
                  >
                    {!failedBannerSrcs[slide.src] ? (
                      <img
                        src={slide.src}
                        alt={slide.alt}
                        loading="eager"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedBannerSrcs((prev) => ({
                            ...prev,
                            [slide.src]: true,
                          }))
                        }
                        style={{ objectPosition: slide.objectPosition }}
                        className="sylhet-banner-img w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#0F2544] via-[#13315C] to-[#0D9488]/40" />
                    )}
                  </div>
                ))}
              </div>

              {/* Contrast Scrim */}
              <div
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0F2544] via-[#0F2544]/60 to-[#0F2544]/25"
                aria-hidden="true"
              />

              {/* Top-Right Quiet Landmark Label & Clickable Slide Dots */}
              <div className="relative z-10 px-6 sm:px-10 pt-5 sm:pt-7 flex items-center justify-end gap-4">
                <span
                  key={activeBannerIdx}
                  className="sylhet-banner-caption text-[12px] font-semibold text-white/95 drop-shadow-xs"
                >
                  {lang === 'bn'
                    ? SYLHET_BANNER_SLIDES[activeBannerIdx].titleBn
                    : SYLHET_BANNER_SLIDES[activeBannerIdx].titleEn}
                </span>
                <div
                  role="tablist"
                  aria-label="Sylhet landmark slides"
                  className="inline-flex items-center gap-1.5"
                >
                  {SYLHET_BANNER_SLIDES.map((slide, idx) => {
                    const isActive = idx === activeBannerIdx;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-label={`Show ${slide.titleEn} (${idx + 1} of ${SYLHET_BANNER_SLIDES.length})`}
                        onClick={() => handleSelectBannerSlide(idx)}
                        className={`h-2 rounded-full transition-all duration-400 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC72C] ${
                          isActive
                            ? 'w-6 bg-[#FFC72C]'
                            : 'w-2 bg-white/45 hover:bg-white/85'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="relative z-10 p-7 sm:p-10 lg:p-12 pt-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                <div className="max-w-2xl">
                  <div className="inline-flex items-center gap-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#FACC15]">
                    <span className="w-6 h-px bg-[#FACC15]" aria-hidden="true" />
                    <span>
                      {lang === 'bn'
                        ? '০২ · সিলেট বিভাগ কভারেজ'
                        : '02 · Sylhet Division Coverage'}
                    </span>
                  </div>
                  <h2
                    className="mt-3 text-3xl sm:text-4xl font-bold text-white tracking-tight leading-[1.14]"
                    style={{ textWrap: 'balance' }}
                  >
                    {lang === 'bn'
                      ? 'জিন্দাবাজার থেকে চা-বাগান উপত্যকা — পুরো সিলেটে আমাদের সেবা'
                      : 'From Zindabazar to the Tea Valleys — Every Corner of Sylhet'}
                  </h2>
                  <p className="mt-3 text-sm sm:text-base text-slate-200/90 leading-relaxed max-w-xl">
                    {lang === 'bn'
                      ? 'সিলেট মহানগর ও জেলার প্রতিটি থানায় স্থানীয় এনআইডি-যাচাইকৃত টেকনিশিয়ান দল প্রস্তুত রয়েছে।'
                      : 'Local NID-verified technician rosters stationed across Sylhet Metropolitan & District thanas for dependable same-day visits.'}
                  </p>
                </div>

                <div className="flex items-center gap-6 shrink-0 border-t lg:border-t-0 border-white/15 pt-4 lg:pt-0">
                  <div>
                    <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#FACC15]">
                      {String(areas.length).padStart(2, '0')}
                    </div>
                    <div className="text-xs text-slate-200">
                      {lang === 'bn' ? 'সিলেট থানা' : 'Sylhet Thanas'}
                    </div>
                  </div>
                  <div className="w-px h-10 bg-white/20" aria-hidden="true" />
                  <div>
                    <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white">
                      {publicStats.verifiedWorkers}
                    </div>
                    <div className="text-xs text-slate-200">
                      {lang === 'bn' ? 'যাচাইকৃত কর্মী' : 'Vetted Techs'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Landmark Zone Cards Grid — 2 crisp rows of 5 on desktop */}
          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {areas.map((area, idx) => {
              const zoneNum = String(idx + 1).padStart(2, '0');
              const primaryArea = areaName(lang, area);
              const secondaryArea = lang === 'bn' ? area.nameEn : area.nameBn;
              const landmark = getAreaLandmark(area, lang);

              return (
                <article
                  key={area.id}
                  className="bg-[#153057]/90 border border-slate-700/80 hover:border-[#FACC15]/70 rounded-xl p-5 transition-colors flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono tabular-nums text-xs font-bold tracking-wider text-[#FACC15]">
                        {zoneNum}
                      </span>
                      <MapPin className="w-3.5 h-3.5 text-[#5EEAD4]" />
                    </div>

                    <h3 className="mt-3 text-base font-bold text-white leading-snug">
                      {primaryArea}
                    </h3>
                    {secondaryArea && secondaryArea !== primaryArea && (
                      <p className="mt-0.5 text-xs text-slate-300/80">
                        {secondaryArea}
                      </p>
                    )}

                    <p className="mt-3 text-xs text-slate-300 leading-relaxed">
                      {landmark}
                    </p>
                  </div>

                  <div className="mt-5 pt-3.5 border-t border-slate-700/70">
                    <button
                      type="button"
                      onClick={() => onBookWithPreset({ areaId: area.id })}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FACC15] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>
                        {lang === 'bn' ? 'এই এলাকায় বুক করুন' : 'Book in Area'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-6 border-t border-slate-800 text-xs text-slate-300">
            <div className="inline-flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#5EEAD4] shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'আপনার এলাকার নাম নির্বাচন করলে বুকিং ফর্মে সেটি স্বয়ংক্রিয়ভাবে নির্বাচিত হয়ে যাবে।'
                  : 'Click any Sylhet thana above to start a service request with your area pre-selected.'}
              </span>
            </div>
            <button
              type="button"
              onClick={handlePrimaryBook}
              className="inline-flex items-center gap-1.5 font-semibold text-[#5EEAD4] hover:text-[#FACC15] transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
            >
              <span>
                {lang === 'bn'
                  ? 'নতুন সেবার অনুরোধ দিন'
                  : 'Open Full Booking Form'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* How ServiceHub Works — 4-step editorial sequence */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="max-w-2xl">
          <h2
            className="text-2xl sm:text-3xl font-bold text-[#0F2544] tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            {t(lang, 'sectionHowTitle')}
          </h2>
          <p className="mt-2 text-slate-600 text-base">
            {t(lang, 'sectionHowSub')}
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              numEn: '01',
              numBn: '০১',
              title: t(lang, 'step1Title'),
              desc: t(lang, 'step1Desc'),
            },
            {
              numEn: '02',
              numBn: '০২',
              title: t(lang, 'step2Title'),
              desc: t(lang, 'step2Desc'),
            },
            {
              numEn: '03',
              numBn: '০৩',
              title: t(lang, 'step3Title'),
              desc: t(lang, 'step3Desc'),
            },
            {
              numEn: '04',
              numBn: '০৪',
              title: t(lang, 'step4Title'),
              desc: t(lang, 'step4Desc'),
            },
          ].map((step) => (
            <article
              key={step.numEn}
              className="home-step-card rounded-2xl p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-bold text-[#0F2544] leading-snug">
                    {step.title}
                  </h3>
                  <span
                    className="home-step-num home-heading text-2xl font-extrabold leading-none tabular-nums select-none shrink-0"
                    aria-hidden="true"
                  >
                    {lang === 'bn' ? step.numBn : step.numEn}
                  </span>
                </div>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                  {step.desc}
                </p>
              </div>
              <span className="home-hover-bar" aria-hidden="true" />
            </article>
          ))}
        </div>
      </section>

      {/* Verified Customer Ratings & Reviews (Permanently Synced with Firestore) */}
      <section
        ref={reviewsSectionRef}
        id="reviews"
        className="scroll-mt-20 bg-white border-t border-b border-slate-200 py-16"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 border-b border-slate-200">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0D9488]">
                {lang === 'bn'
                  ? 'যাচাইকৃত গ্রাহক মতামত'
                  : 'Verified Customer Reviews'}
              </div>
              <h2 className="mt-2 text-2xl sm:text-3xl font-bold text-[#0F2544] tracking-tight">
                {lang === 'bn'
                  ? 'সিলেটের গ্রাহকদের বাস্তব রেটিং ও রিভিউ'
                  : 'Rated by Sylhet Homeowners'}
              </h2>
            </div>

            {reviews.length > 0 && (
              <div className="flex items-center gap-3 shrink-0">
                <div className="font-mono tabular-nums text-3xl font-bold text-[#0F2544]">
                  {avgRating}
                </div>
                <div>
                  <div className="flex items-center gap-0.5 text-[#CA8A04]">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className="w-3.5 h-3.5 fill-[#FACC15] text-[#CA8A04]"
                      />
                    ))}
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                    {reviews.length}{' '}
                    {reviews.length === 1
                      ? 'verified review'
                      : 'verified reviews'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {reviews.length === 0 ? (
            <div
              className={`mt-8 bg-[#F8FAFC] border border-slate-200 rounded-xl p-10 text-center ${
                reviewsVisible ? 'review-card-visible' : 'review-card-hidden'
              }`}
            >
              <div className="mx-auto w-11 h-11 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center">
                <Star className="w-5 h-5 text-[#CA8A04]" />
              </div>
              <h3 className="mt-4 text-base font-bold text-[#0F2544]">
                {lang === 'bn'
                  ? 'এখনো কোনো গ্রাহক রিভিউ জমা পড়েনি'
                  : 'No customer reviews yet'}
              </h3>
              <p className="mt-1.5 max-w-md mx-auto text-sm text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? 'কাজ সম্পন্ন এবং পেমেন্ট নিশ্চিত হওয়ার পর সিলেটের গ্রাহকদের যাচাইকৃত রেটিং ও মতামত এখানে দেখা যাবে।'
                  : 'Verified ratings and feedback from Sylhet homeowners will appear here as soon as completed jobs are reviewed.'}
              </p>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {reviews.slice(0, 6).map((rev, idx) => (
                <article
                  key={rev.id}
                  className={`bg-[#F8FAFC] border border-slate-200 rounded-xl p-6 flex flex-col justify-between transition-shadow duration-200 hover:shadow-sm ${
                    reviewsVisible
                      ? `review-card-visible review-delay-${idx}`
                      : 'review-card-hidden'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`w-4 h-4 ${
                              n <= rev.rating
                                ? 'fill-[#FACC15] text-[#CA8A04]'
                                : 'text-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="font-mono tabular-nums text-xs text-slate-500">
                        {rev.rating}/5
                      </span>
                    </div>

                    <p className="mt-4 text-sm text-slate-700 leading-relaxed">
                      “{rev.comment}”
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-slate-200/80 text-xs">
                    <div className="font-bold text-[#0F2544]">
                      {rev.customerName}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {lang === 'bn' ? rev.serviceNameBn : rev.serviceNameEn} ·{' '}
                      {lang === 'bn' ? rev.areaNameBn : rev.areaNameEn}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Bilingual Frequently Asked Questions */}
      <HomepageFaqSection
        lang={lang}
        areasCount={areas.length || publicStats.areasCovered}
        onStartBooking={handlePrimaryBook}
      />

      {/* Contact Section (company phone, email and office) */}
      <section id="contact" className="bg-white border-t border-[#E1E8F6] py-14 sm:py-16">
        <div className="max-w-[1180px] mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <span className="text-[11.5px] font-extrabold uppercase tracking-[0.14em] text-[#0D9488]">
              {t(lang, 'contactKicker')}
            </span>
            <h2 className="home-heading mt-2 text-[26px] sm:text-[30px] font-extrabold text-[#0B1F4D] leading-tight">
              {t(lang, 'contactTitle')}
            </h2>
            <p className="mt-2 text-[14.5px] font-medium text-[#5A6A8F] leading-relaxed">
              {t(lang, 'contactSub')}
            </p>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {/* Phone */}
            <div className="bg-[#F8FAFC] border border-[#E1E8F6] rounded-[20px] p-6 flex items-start gap-4">
              <div className="w-12 h-12 rounded-[14px] bg-[#E6FAF7] text-[#0D9488] flex items-center justify-center shrink-0">
                <Phone className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[#5A6A8F]">
                  {t(lang, 'contactPhoneLabel')}
                </div>
                <a
                  href={`tel:${telHref(contactPhone)}`}
                  className="mt-1.5 block home-heading text-[19px] font-extrabold text-[#0B1F4D] hover:text-[#0D9488] tabular-nums transition-colors"
                >
                  {contactPhone}
                </a>
                <div className="mt-1 text-[12.5px] font-medium text-[#5A6A8F]">
                  {t(lang, 'contactPhoneNote')}
                </div>
              </div>
            </div>

            {/* Email */}
            <div className="bg-[#F8FAFC] border border-[#E1E8F6] rounded-[20px] p-6 flex items-start gap-4">
              <div className="w-12 h-12 rounded-[14px] bg-[#EAF1FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[#5A6A8F]">
                  {t(lang, 'contactEmailLabel')}
                </div>
                <div className="mt-1.5 space-y-1">
                  {CONTACT_EMAILS.map((email) => (
                    <a
                      key={email}
                      href={`mailto:${email}`}
                      className="block text-[14px] font-bold text-[#0B1F4D] hover:text-[#1D4ED8] break-all transition-colors"
                    >
                      {email}
                    </a>
                  ))}
                </div>
                <div className="mt-1 text-[12.5px] font-medium text-[#5A6A8F]">
                  {t(lang, 'contactEmailNote')}
                </div>
              </div>
            </div>

            {/* Office */}
            <div className="bg-[#F8FAFC] border border-[#E1E8F6] rounded-[20px] p-6 flex items-start gap-4">
              <div className="w-12 h-12 rounded-[14px] bg-[#FFF6DB] text-[#B45309] flex items-center justify-center shrink-0">
                <MapPin className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[#5A6A8F]">
                  {t(lang, 'contactOfficeLabel')}
                </div>
                <div className="mt-1.5 home-heading text-[17px] font-extrabold text-[#0B1F4D] leading-snug">
                  {lang === 'bn' ? OFFICE_LOCATION.bn : OFFICE_LOCATION.en}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Service Detail & Quick-Book Modal */}
      <ServiceQuickBookModal
        service={selectedTrade?.svc ?? null}
        categoryLabel={selectedTrade?.categoryLabel ?? ''}
        Icon={selectedTrade?.Icon ?? Wrench}
        scopeSummary={selectedTrade?.scopeSummary ?? ''}
        areas={areas}
        lang={lang}
        onClose={() => setSelectedTrade(null)}
        onConfirmBook={(preset) => {
          setSelectedTrade(null);
          onBookWithPreset(preset);
        }}
      />
    </div>
  );
}
