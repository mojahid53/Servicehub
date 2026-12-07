import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Loader2,
  Terminal,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { downloadGoProjectZip } from '../lib/goZipDownload';
import type { Lang } from '../types';

interface GoFileEntry {
  path: string;
  category: string;
  summary: string;
  beginnerNote: string;
  content: string;
}

interface GoProjectViewProps {
  lang: Lang;
}

export function GoProjectView({ lang }: GoProjectViewProps) {
  const [files, setFiles] = useState<GoFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [downloadState, setDownloadState] = useState<
    'idle' | 'downloading' | 'done' | 'error'
  >('idle');
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    apiRequest<{ files: GoFileEntry[] }>('/api/go-project/files')
      .then((res) => {
        setFiles(res.files);
        if (res.files.length > 0) {
          const mainFile =
            res.files.find((f) => f.path.endsWith('START_SERVICEHUB.bat')) ||
            res.files.find((f) => f.path.endsWith('main.go')) ||
            res.files[0];
          setSelectedPath(mainFile.path);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const activeFile = files.find((f) => f.path === selectedPath);

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleDownloadZip = async () => {
    if (downloadState === 'downloading') return;
    setDownloadState('downloading');
    setDownloadError('');
    const result = await downloadGoProjectZip(files);
    if (result.ok) {
      setDownloadState('done');
      window.setTimeout(() => setDownloadState('idle'), 3000);
    } else {
      setDownloadState('error');
      setDownloadError(
        result.error || 'Could not save servicehub-go.zip. Please try again.'
      );
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header + Verified ZIP Download */}
      <div className="bg-[#0F2544] text-white rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-[#5EEAD4]">
            {lang === 'bn'
              ? 'কোনো এক্সটার্নাল প্যাকেজ ছাড়া সম্পূর্ণ Go স্ট্যান্ডার্ড লাইব্রেরি'
              : 'Pure Go Standard Library · Zero External Packages'}
          </p>
          <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold text-white">
            ServiceHub Go Project &amp; Beginner Guide
          </h1>
          <p className="mt-2 text-sm text-slate-300 leading-relaxed">
            Built with <span className="font-mono text-white">net/http</span>,{' '}
            <span className="font-mono text-white">html/template</span>,{' '}
            <span className="font-mono text-white">encoding/json</span>, and{' '}
            <span className="font-mono text-white">sync.Mutex</span>. Download
            the verified ZIP archive and double-click{' '}
            <span className="font-mono text-[#FACC15]">
              START_SERVICEHUB.bat
            </span>{' '}
            on Windows.
          </p>
          {downloadError && (
            <p className="mt-3 text-xs text-rose-300">{downloadError}</p>
          )}
        </div>

        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloadState === 'downloading'}
          className="inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-70 text-[#0F2544] font-bold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {downloadState === 'downloading' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : downloadState === 'done' ? (
            <Check className="w-4 h-4" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          <span>
            {downloadState === 'downloading'
              ? 'Preparing verified ZIP...'
              : downloadState === 'done'
                ? 'Saved servicehub-go.zip'
                : 'Download servicehub-go.zip'}
          </span>
        </button>
      </div>

      {/* Windows Run Instructions */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-[#0D9488] text-sm font-semibold">
          <Terminal className="w-4 h-4" />
          <span>Windows Setup &amp; 1-Click Run Instructions</span>
        </div>
        <h2 className="mt-1.5 text-xl font-bold text-[#0F2544]">
          How to Open &amp; Run ServiceHub on Windows
        </h2>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]">
            <div className="font-mono text-xs font-semibold text-[#0D9488]">
              01. Extract the ZIP Folder
            </div>
            <p className="mt-2 text-sm text-slate-700 leading-relaxed">
              Right-click <span className="font-mono">servicehub-go.zip</span>{' '}
              and choose <strong>Extract All...</strong> so you have a normal{' '}
              <span className="font-mono font-semibold">servicehub</span> folder
              (do not run files from inside the ZIP preview).
            </p>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]">
            <div className="font-mono text-xs font-semibold text-[#0D9488]">
              02. Double-Click One-Click Launcher
            </div>
            <pre className="mt-2 p-2.5 bg-[#0F2544] text-[#FACC15] rounded text-xs font-mono overflow-x-auto">
{`servicehub\\START_SERVICEHUB.bat`}
            </pre>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Install Go 1.21+ from{' '}
              <span className="font-mono font-semibold">go.dev/dl</span> if not
              installed yet. Double-clicking{' '}
              <span className="font-mono font-semibold">
                START_SERVICEHUB.bat
              </span>{' '}
              runs <span className="font-mono">go run .</span> and opens{' '}
              <span className="font-mono font-semibold">
                http://localhost:8080
              </span>{' '}
              automatically.
            </p>
          </div>

          <div className="border border-slate-200 rounded-lg p-4 bg-[#F8FAFC]">
            <div className="font-mono text-xs font-semibold text-[#0D9488]">
              03. Optional Manual Terminal Command
            </div>
            <pre className="mt-2 p-2.5 bg-[#0F2544] text-slate-100 rounded text-xs font-mono overflow-x-auto">
{`cd servicehub
go run .`}
            </pre>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Admin login: phone <span className="font-mono">admin</span>,
              password <span className="font-mono">admin123</span>. Always use{' '}
              <span className="font-mono font-semibold">go run .</span> (with
              the dot) if starting manually.
            </p>
          </div>
        </div>
      </section>

      {/* Interactive Beginner Code Explorer */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-[#0D9488]" />
            <h2 className="text-base font-bold text-[#0F2544]">
              Beginner Code Walkthrough ({files.length} files in ZIP)
            </h2>
          </div>
          {activeFile && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 text-[#0F2544] hover:border-[#0D9488] rounded-md cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy File'}</span>
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-sm text-slate-500">Loading Go project bundle...</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* File List */}
            <div className="lg:col-span-4 xl:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-[#F8FAFC] max-h-[600px] overflow-y-auto divide-y divide-slate-200/70">
              {files.map((f) => {
                const active = f.path === selectedPath;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedPath(f.path)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F2544] text-white'
                        : 'hover:bg-slate-100 text-slate-800'
                    }`}
                  >
                    <div className="font-mono text-xs font-semibold truncate">
                      {f.path.replace(/^servicehub\//, '')}
                    </div>
                    <div
                      className={`text-[11px] mt-0.5 line-clamp-2 ${
                        active ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {f.summary}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Code & Beginner Explanation */}
            <div className="lg:col-span-8 xl:col-span-9 min-w-0 flex flex-col">
              {activeFile && (
                <>
                  <div className="p-5 border-b border-slate-200 bg-white">
                    <div className="font-mono text-sm font-bold text-[#0F2544]">
                      {activeFile.path}
                    </div>
                    <p className="mt-1 text-sm text-slate-700">
                      {activeFile.summary}
                    </p>
                    <p className="mt-2.5 text-xs text-[#0F2544] bg-[#FEF9C3] border border-[#EAB308]/60 rounded-lg px-3.5 py-2.5 leading-relaxed">
                      <strong>Beginner Note:</strong> {activeFile.beginnerNote}
                    </p>
                  </div>
                  <pre className="p-5 bg-[#0F172A] text-slate-100 text-xs font-mono leading-relaxed overflow-auto max-h-[480px] flex-1">
                    <code>{activeFile.content || '// Empty placeholder file to preserve directory in ZIP'}</code>
                  </pre>
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
