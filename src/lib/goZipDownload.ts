import { apiRequest } from './api';

export interface GoDownloadFile {
  path: string;
  content: string;
}

export interface GoZipDownloadResult {
  ok: boolean;
  fileCount?: number;
  source?: 'server' | 'client';
  error?: string;
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    (Math.floor(date.getSeconds() / 2) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { time: dosTime, date: dosDate };
}

function isPureAscii(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

function collectParentDirectories(paths: string[]): string[] {
  const seen = new Set<string>();
  const dirs: string[] = [];
  for (const raw of paths) {
    const clean = raw.replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = clean.split('/');
    let acc = '';
    for (let i = 0; i < parts.length - 1; i++) {
      if (!parts[i]) continue;
      acc += `${parts[i]}/`;
      if (!seen.has(acc)) {
        seen.add(acc);
        dirs.push(acc);
      }
    }
  }
  return dirs;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/**
 * Verify that downloaded bytes form a genuine ZIP archive (not an HTML redirect,
 * proxy error page, or truncated stream).
 */
export function isValidZipBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 22) return false;
  // Local file header signature: PK\x03\x04
  if (
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 0x03 ||
    bytes[3] !== 0x04
  ) {
    return false;
  }
  // Search backwards for End of Central Directory signature: PK\x05\x06
  const minStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minStart; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + i, 22);
      const totalEntries = view.getUint16(10, true);
      const cdSize = view.getUint32(12, true);
      const cdOffset = view.getUint32(16, true);
      if (totalEntries > 0 && cdOffset + cdSize <= i) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pure browser-side ZIP builder (STORE method 0, explicit directory entries,
 * standard MS-DOS attributes, verified CRC32). Produces an archive readable by
 * Windows Explorer, 7-Zip, WinRAR, macOS Archive Utility, and Linux unzip.
 */
export function buildClientZip(files: GoDownloadFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  let totalEntries = 0;
  const now = dosDateTime(new Date());

  const normalized = files.map((f) => ({
    name: f.path.replace(/\\/g, '/').replace(/^\/+/, ''),
    content: f.content,
  }));

  const appendEntry = (
    name: string,
    payload: Uint8Array,
    isDirectory: boolean
  ) => {
    const nameBytes = encoder.encode(name);
    const utf8Flag = isPureAscii(name) ? 0x0000 : 0x0800;
    const crc = isDirectory ? 0 : crc32Bytes(payload);
    const externalAttrs = isDirectory ? 0x00000010 : 0x00000020;

    const localHeader = new Uint8Array(30);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 10, true); // version needed: 1.0 (STORE)
    lv.setUint16(6, utf8Flag, true);
    lv.setUint16(8, 0, true); // method: 0 (STORE)
    lv.setUint16(10, now.time, true);
    lv.setUint16(12, now.date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, payload.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);

    localParts.push(localHeader, nameBytes, payload);

    const centralHeader = new Uint8Array(46);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by: MS-DOS 2.0
    cv.setUint16(6, 10, true); // version needed: 1.0
    cv.setUint16(8, utf8Flag, true);
    cv.setUint16(10, 0, true); // method: 0 (STORE)
    cv.setUint16(12, now.time, true);
    cv.setUint16(14, now.date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, payload.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, externalAttrs, true);
    cv.setUint32(42, offset, true);

    centralParts.push(centralHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + payload.length;
    totalEntries += 1;
  };

  for (const dir of collectParentDirectories(normalized.map((e) => e.name))) {
    appendEntry(dir, new Uint8Array(0), true);
  }

  for (const file of normalized) {
    appendEntry(file.name, encoder.encode(file.content), false);
  }

  const centralDir = concatUint8Arrays(centralParts);
  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, totalEntries, true);
  ev.setUint16(10, totalEntries, true);
  ev.setUint32(12, centralDir.length, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return concatUint8Arrays([...localParts, centralDir, endRecord]);
}

function triggerBrowserSave(zipBytes: Uint8Array, filename: string) {
  const safeCopy = new Uint8Array(zipBytes.byteLength);
  safeCopy.set(zipBytes);
  const blob = new Blob([safeCopy.buffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Reliably downloads servicehub-go.zip:
 * 1. Fetches the binary archive from /api/go-project/download and validates ZIP signatures.
 * 2. If a proxy/iframe alters or rejects the binary response, transparently builds a
 *    verified ZIP right in the browser from /api/go-project/files JSON so the user
 *    never receives a corrupted archive.
 */
export async function downloadGoProjectZip(
  preloadedFiles?: GoDownloadFile[]
): Promise<GoZipDownloadResult> {
  // Attempt 1: Verified binary download from Express endpoint
  try {
    const res = await fetch('/api/go-project/download', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/zip, application/octet-stream' },
    });
    if (res.ok) {
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (isValidZipBytes(bytes)) {
        triggerBrowserSave(bytes, 'servicehub-go.zip');
        return {
          ok: true,
          source: 'server',
          fileCount: preloadedFiles?.length,
        };
      }
    }
  } catch {
    // Fall through to client-side ZIP assembly
  }

  // Attempt 2: Pure client-side ZIP assembly from JSON file bundle
  try {
    let files = preloadedFiles && preloadedFiles.length > 0 ? preloadedFiles : [];
    if (files.length === 0) {
      const payload = await apiRequest<{ files: GoDownloadFile[] }>(
        '/api/go-project/files'
      );
      files = payload.files || [];
    }
    if (files.length === 0) {
      return {
        ok: false,
        error: 'Could not load project files to create the ZIP archive.',
      };
    }

    const zipBytes = buildClientZip(files);
    if (!isValidZipBytes(zipBytes)) {
      return {
        ok: false,
        error: 'Generated ZIP archive failed integrity verification.',
      };
    }
    triggerBrowserSave(zipBytes, 'servicehub-go.zip');
    return { ok: true, source: 'client', fileCount: files.length };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to prepare servicehub-go.zip. Please try again.',
    };
  }
}
