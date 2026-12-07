import { useEffect, useState } from 'react';
import { Camera, Maximize2, X } from 'lucide-react';
import { fetchAuthorizedBlobUrl } from '../lib/api';
import type { Lang } from '../types';

interface IssuePhotoViewerProps {
  photoUrl?: string;
  lang: Lang;
  caption?: string;
  compact?: boolean;
}

export function IssuePhotoViewer({
  photoUrl,
  lang,
  caption,
  compact = false,
}: IssuePhotoViewerProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    if (!photoUrl) {
      setBlobUrl(null);
      setFailed(false);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setFailed(false);

    fetchAuthorizedBlobUrl(photoUrl)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoUrl]);

  useEffect(() => {
    if (!zoomOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [zoomOpen]);

  if (!photoUrl) return null;

  const label = lang === 'bn' ? 'সমস্যার ছবি' : 'Issue Photo';
  const zoomHint = lang === 'bn' ? 'বড় করে দেখুন' : 'Click to inspect';

  return (
    <>
      <div className="mt-3">
        {loading ? (
          <div
            className={`${
              compact ? 'w-32 h-20' : 'w-44 h-28'
            } rounded-lg bg-slate-100 border border-slate-200 animate-pulse`}
          />
        ) : failed || !blobUrl ? (
          <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500">
            <Camera className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>
              {lang === 'bn'
                ? 'সমস্যার ছবিটি এখন লোড করা যাচ্ছে না'
                : 'Issue photo unavailable'}
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            className="group inline-flex items-center gap-3 p-2 pr-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 hover:border-[#0D9488] transition-colors text-left cursor-pointer max-w-full"
          >
            <div
              className={`${
                compact ? 'w-16 h-12' : 'w-20 h-14'
              } rounded-lg overflow-hidden bg-slate-200 shrink-0 border border-slate-200/80`}
            >
              <img
                src={blobUrl}
                alt={caption || label}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F2544]">
                <Camera className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                <span className="truncate">{label}</span>
              </div>
              <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500 group-hover:text-[#0D9488] transition-colors">
                <Maximize2 className="w-3 h-3 shrink-0" />
                <span>{zoomHint}</span>
              </div>
            </div>
          </button>
        )}
      </div>

      {zoomOpen && blobUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#0F2544]/75 backdrop-blur-[2px] modal-backdrop-in"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomOpen(false);
          }}
        >
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden modal-panel-in flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0D9488]">
                  {label}
                </div>
                {caption && (
                  <p className="text-sm font-semibold text-[#0F2544] truncate mt-0.5">
                    {caption}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close preview'}
                className="p-2 text-slate-400 hover:text-[#0F2544] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 bg-[#F8FAFC] overflow-auto flex items-center justify-center">
              <img
                src={blobUrl}
                alt={caption || label}
                className="max-h-[70vh] w-auto max-w-full rounded-xl border border-slate-200 object-contain shadow-sm"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
