import { useState } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { t } from '../i18n';
import type { Lang } from '../types';

interface ServiceHubGuaranteeStripProps {
  lang: Lang;
  verifiedWorkers: number;
  areasCount: number;
}

export function ServiceHubGuaranteeStrip({
  lang,
  verifiedWorkers,
  areasCount,
}: ServiceHubGuaranteeStripProps) {
  const guarantees = [
    {
      id: 'nid',
      indexEn: '01',
      indexBn: '০১',
      metricEn: '100% NID + Photo',
      metricBn: '১০০% এনআইডি + ছবি',
      titleEn: 'Manually vetted technicians',
      titleBn: 'সরাসরি যাচাইকৃত টেকনিশিয়ান',
      descEn:
        verifiedWorkers > 0
          ? `${verifiedWorkers} approved Sylhet specialists verified side-by-side by Sylhet HQ before dispatch.`
          : 'Every technician submits their national ID and face photo for manual Sylhet HQ review before dispatch.',
      descBn:
        verifiedWorkers > 0
          ? `সিলেট অ্যাডমিন ডেস্কে এনআইডি ও ছবি মিলিয়ে যাচাইকৃত ${verifiedWorkers} জন দক্ষ টেকনিশিয়ান।`
          : 'কাজে পাঠানোর আগে প্রতিটি টেকনিশিয়ানের এনআইডি ও প্রোফাইল ছবি সিলেট অফিসে যাচাই করা হয়।',
    },
    {
      id: 'visit',
      indexEn: '02',
      indexBn: '০২',
      metricEn: 'Same-Day Visit',
      metricBn: 'একই দিনে ভিজিট',
      titleEn: 'Local Sylhet coverage',
      titleBn: 'পুরো সিলেটে দ্রুত ডিসপ্যাচ',
      descEn: `Technicians stationed across ${areasCount} Sylhet thanas keep arrival windows short once you confirm.`,
      descBn: `সিলেটের ${areasCount}টি থানায় স্থানীয় টেকনিশিয়ান থাকায় কনফার্ম করার পর দ্রুত সেবা পৌঁছে যায়।`,
    },
    {
      id: 'price',
      indexEn: '03',
      indexBn: '০৩',
      metricEn: '1 Upfront Price',
      metricBn: '১টি স্বচ্ছ মূল্য',
      titleEn: 'Zero on-site haggling',
      titleBn: 'কোনো গোপন খরচ বা দরদাম নয়',
      descEn:
        'Admin sets one transparent BDT price upfront. Accept to dispatch or cancel free before confirming.',
      descBn:
        'অ্যাডমিন ডেস্ক আগেই চূড়ান্ত টাকা জানিয়ে দেয়। পছন্দ হলে কনফার্ম করুন, নাহলে বিনামূল্যে বাতিল করুন।',
    },
    {
      id: 'warranty',
      indexEn: '04',
      indexBn: '০৪',
      metricEn: '7-Day Warranty',
      metricBn: '৭ দিনের ওয়ারেন্টি',
      titleEn: 'Post-completion payment',
      titleBn: 'কাজ শেষে নিশ্চিন্ত পেমেন্ট',
      descEn:
        'Pay via bKash, Nagad, or Cash only after work is done, backed by 7-day workmanship follow-up.',
      descBn:
        'কাজ সম্পন্ন হওয়ার পর বিকাশ, নগদ বা ক্যাশে পরিশোধ করুন—সাথে থাকছে ৭ দিনের সার্ভিস ওয়ারেন্টি।',
    },
  ];

  const renderGuaranteeIcon = (id: string) => {
    const cls = 'w-5 h-5';
    switch (id) {
      case 'nid':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
        );
      case 'visit':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15.5 14" />
          </svg>
        );
      case 'price':
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
            <path d="M7 7h.01" />
          </svg>
        );
      case 'warranty':
      default:
        return (
          <svg
            className={cls}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M2 10h20" />
            <path d="M6 15h4" />
          </svg>
        );
    }
  };

  return (
    <section
      aria-label={
        lang === 'bn' ? 'সার্ভিসহাব গ্যারান্টি' : 'The ServiceHub Guarantee'
      }
      className="bg-white border-t border-b border-[#E1E8F6] py-16 sm:py-20 home-commercial-shell"
    >
      <div className="max-w-[1180px] mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 min-[900px]:grid-cols-12 gap-5 items-end">
          <div className="min-[900px]:col-span-8">
            <div className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-[#0D9488]">
              {t(lang, 'guaranteeEyebrow')}
            </div>
            <h2
              className="home-heading mt-2 text-[28px] sm:text-[34px] font-extrabold text-[#0B1F4D] leading-[1.15]"
              style={{ textWrap: 'balance' }}
            >
              {t(lang, 'guaranteeTitle')}
            </h2>
          </div>
          <div className="min-[900px]:col-span-4">
            <p className="text-[14px] text-[#5A6A8F] leading-relaxed min-[900px]:text-right">
              {t(lang, 'guaranteeSub')}
            </p>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 min-[900px]:grid-cols-4 gap-5">
          {guarantees.map((item) => (
            <article
              key={item.id}
              className="home-guarantee-card rounded-[22px] p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="home-guarantee-icon w-12 h-12 rounded-[14px] flex items-center justify-center shrink-0">
                    {renderGuaranteeIcon(item.id)}
                  </div>
                  <span
                    className="home-guarantee-num home-heading text-[42px] font-extrabold leading-none tabular-nums select-none"
                    aria-hidden="true"
                  >
                    {lang === 'bn' ? item.indexBn : item.indexEn}
                  </span>
                </div>

                <div className="mt-6 text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#0D9488]">
                  {lang === 'bn' ? item.metricBn : item.metricEn}
                </div>

                <h3 className="home-heading mt-2 text-[17px] font-extrabold text-[#0B1F4D] leading-snug">
                  {lang === 'bn' ? item.titleBn : item.titleEn}
                </h3>

                <p className="mt-2.5 text-[13.5px] text-[#5A6A8F] leading-[1.65]">
                  {lang === 'bn' ? item.descBn : item.descEn}
                </p>
              </div>

              <span className="home-guarantee-bar" aria-hidden="true" />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

interface HomepageFaqSectionProps {
  lang: Lang;
  areasCount: number;
  onStartBooking: () => void;
}

export function HomepageFaqSection({
  lang,
  areasCount,
  onStartBooking,
}: HomepageFaqSectionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const faqs = [
    {
      qEn: 'How is the final repair price decided?',
      qBn: 'মেরামতের চূড়ান্ত মূল্য কীভাবে নির্ধারণ করা হয়?',
      aEn: 'You never have to guess a budget or negotiate at your door. Once you describe the issue, our Sylhet operations desk reviews the scope and sends one upfront BDT price directly to your dashboard before any technician is dispatched.',
      aBn: 'আপনাকে কোনো বাজেট অনুমান করতে বা টেকনিশিয়ানের সাথে দরদাম করতে হয় না। সমস্যার বিবরণ পাঠালে আমাদের সিলেট অ্যাডমিন ডেস্ক কাজটি যাচাই করে আগেই একটি চূড়ান্ত মূল্য আপনার ড্যাশবোর্ডে পাঠায়।',
    },
    {
      qEn: 'How does ServiceHub verify its technicians?',
      qBn: 'সার্ভিসহাব কীভাবে টেকনিশিয়ানদের যাচাই করে?',
      aEn: 'Every technician applicant uploads both their National ID (NID) card photo and a clear profile portrait. Our admin team inspects both photos side-by-side and checks trade experience before approving anyone to receive customer dispatches.',
      aBn: 'প্রতিটি টেকনিশিয়ানকে নিবন্ধনের সময় জাতীয় পরিচয়পত্র (এনআইডি) ও স্পষ্ট প্রোফাইল ছবি জমা দিতে হয়। আমাদের অ্যাডমিন টিম দুটি ছবি পাশাপাশি মিলিয়ে ও কাজের অভিজ্ঞতা যাচাই করে অনুমোদন দেয়।',
    },
    {
      qEn: 'When and how do I pay for the service?',
      qBn: 'সেবার বিল কখন এবং কীভাবে পরিশোধ করতে হয়?',
      aEn: 'You pay only after the work is finished and both you and the technician confirm job completion. You can settle the exact quoted amount via official bKash, Nagad, or direct Cash, with your payment recorded in your customer history.',
      aBn: 'কাজ সম্পন্ন হওয়ার পর আপনি এবং টেকনিশিয়ান উভয়েই নিশ্চিত করলে তখন বিল পরিশোধ করতে হয়। নির্ধারিত টাকা আমাদের অফিসিয়াল বিকাশ, নগদ অথবা সরাসরি ক্যাশে পরিশোধ করা যায়।',
    },
    {
      qEn: 'Which areas of Sylhet are covered?',
      qBn: 'সিলেটের কোন কোন এলাকায় সেবা পাওয়া যায়?',
      aEn: `We currently dispatch skill-matched technicians across ${areasCount} Sylhet thanas—including Kotwali, Jalalabad, Shahporan, South Surma, Airport, Moglabazar, Beanibazar, Golapganj, Bishwanath, and Jaintiapur.`,
      aBn: `বর্তমানে সিলেটের ${areasCount}টি থানায় আমাদের সেবা চালু আছে—কোতোয়ালী, জালালাবাদ, শাহপরান, দক্ষিণ সুরমা, এয়ারপোর্ট, মোগলাবাজার, বিয়ানীবাজার, গোলাপগঞ্জ, বিশ্বনাথ এবং জৈন্তাপুরসহ আশপাশের এলাকা।`,
    },
    {
      qEn: 'Can I cancel if I do not like the quoted price?',
      qBn: 'নির্ধারিত মূল্য পছন্দ না হলে কি অনুরোধ বাতিল করা যাবে?',
      aEn: 'Yes, completely free. After our admin desk posts the upfront BDT price, you are in full control—click Accept to schedule dispatch or decline and cancel with zero fee.',
      aBn: 'হ্যাঁ, সম্পূর্ণ বিনামূল্যে। অ্যাডমিন ডেস্ক থেকে চূড়ান্ত মূল্য জানানোর পর আপনার পছন্দ হলে কনফার্ম করবেন, আর পছন্দ না হলে কোনো চার্জ ছাড়াই বাতিল করতে পারবেন।',
    },
    {
      qEn: 'What if the same problem returns after repair?',
      qBn: 'মেরামতের পর একই সমস্যা আবার দেখা দিলে কী হবে?',
      aEn: 'All completed ServiceHub jobs are backed by a 7-day workmanship guarantee. If the exact same issue recurs within 7 days of completion, contact our Sylhet desk with your job ID for a priority follow-up visit.',
      aBn: 'সার্ভিসহাবের প্রতিটি সম্পন্ন কাজে ৭ দিনের সার্ভিস ওয়ারেন্টি থাকে। কাজ শেষ হওয়ার ৭ দিনের মধ্যে একই সমস্যা আবার হলে আপনার জব আইডি জানিয়ে আমাদের সাথে যোগাযোগ করলে অগ্রাধিকার ভিত্তিতে সমাধান দেওয়া হয়।',
    },
  ];

  return (
    <section
      id="faq"
      className="scroll-mt-20 bg-[#F8FAFC] border-b border-slate-200 py-16 lg:py-20"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* Left 4 columns: Editorial Heading + Direct Action */}
          <div className="lg:col-span-4 lg:sticky lg:top-24">
            <div className="inline-flex items-center gap-2.5 text-xs font-semibold tracking-wide text-[#0D9488]">
              <span className="w-6 h-px bg-[#0D9488]" aria-hidden="true" />
              <span>
                {lang === 'bn' ? 'সাধারণ জিজ্ঞাসা' : 'Common Questions'}
              </span>
            </div>

            <h2
              className="mt-3 text-2xl sm:text-3xl font-bold text-[#0F2544] tracking-tight leading-[1.18]"
              style={{ textWrap: 'balance' }}
            >
              {lang === 'bn'
                ? 'বুকিং করার আগে যা জানা দরকার'
                : 'Clear answers before you book'}
            </h2>

            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              {lang === 'bn'
                ? 'মূল্য নির্ধারণ, টেকনিশিয়ান যাচাই, পেমেন্ট ও ওয়ারেন্টি সম্পর্কে সিলেটের গ্রাহকদের সবচেয়ে সাধারণ প্রশ্নগুলোর উত্তর।'
                : 'Straightforward details on upfront BDT pricing, manual NID vetting, post-job payments, and our 7-day guarantee.'}
            </p>

            <div className="mt-6 pt-6 border-t border-slate-200">
              <button
                type="button"
                onClick={onStartBooking}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F2544] hover:bg-[#173663] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>
                  {lang === 'bn'
                    ? 'সেবার অনুরোধ পাঠান'
                    : 'Request a Technician'}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#FACC15]" />
              </button>
            </div>
          </div>

          {/* Right 8 columns: Clean Hairline-Divided Accordion */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {faqs.map((item, idx) => {
              const isOpen = openIndex === idx;
              const numLabel = String(idx + 1).padStart(2, '0');
              return (
                <div key={item.qEn}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${idx}`}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    className="w-full px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0D9488]"
                  >
                    <span className="flex items-baseline gap-3.5 min-w-0">
                      <span className="font-mono tabular-nums text-xs font-semibold text-[#0D9488] shrink-0">
                        {numLabel}
                      </span>
                      <span className="text-sm sm:text-base font-semibold text-[#0F2544] leading-snug">
                        {lang === 'bn' ? item.qBn : item.qEn}
                      </span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#0D9488]' : ''
                      }`}
                    />
                  </button>

                  {isOpen && (
                    <div
                      id={`faq-panel-${idx}`}
                      className="px-6 pb-5 pl-[3.35rem] text-sm text-slate-600 leading-relaxed admin-fade-in"
                    >
                      {lang === 'bn' ? item.aBn : item.aEn}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
