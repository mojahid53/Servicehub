export const PROFILE_FIXED_SIZE_PX = 300;
export const NID_MAX_DIM_PX = 1000;
const NID_TARGET_MAX_BYTES = 240 * 1024;

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|jfif|heic|heif)$/i;

export function isLikelyImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/svg+xml') return false;
  if (mime.startsWith('image/')) return true;
  // Many mobile/Windows file pickers leave file.type empty or application/octet-stream
  if ((!mime || mime === 'application/octet-stream') && IMAGE_EXT_RE.test(file.name || '')) {
    return true;
  }
  return false;
}

/**
 * Copies a browser File into an in-memory File backed by a fresh ArrayBuffer.
 * Prevents Chrome ERR_UPLOAD_FILE_CHANGED when a selected file stays in state
 * before form submission.
 */
async function cloneFileInMemory(file: File): Promise<File> {
  try {
    const buf = await file.arrayBuffer();
    return new File([buf], file.name || 'upload.jpg', {
      type: file.type || 'image/jpeg',
    });
  } catch {
    return file;
  }
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

export async function processUploadedImage(
  file: File,
  kind: 'nid' | 'profile' | 'issue'
): Promise<File> {
  const safeFallback = await cloneFileInMemory(file);

  return new Promise((resolve) => {
    let settled = false;
    let objectUrl = '';

    const finish = (out: File) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // ignore
        }
      }
      resolve(out);
    };

    // Safety timeout so unreadable/HEIC photos never hang the Submit button
    const timer = window.setTimeout(() => {
      finish(safeFallback);
    }, 4500);

    try {
      objectUrl = URL.createObjectURL(safeFallback);
    } catch {
      finish(safeFallback);
      return;
    }

    const img = new Image();
    img.onload = async () => {
      try {
        if (!img.naturalWidth || !img.naturalHeight) {
          finish(safeFallback);
          return;
        }
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(safeFallback);
          return;
        }

        if (kind === 'profile') {
          // Center-crop to an exact fixed 300x300 square
          canvas.width = PROFILE_FIXED_SIZE_PX;
          canvas.height = PROFILE_FIXED_SIZE_PX;
          const side = Math.min(img.naturalWidth, img.naturalHeight);
          const sx = Math.max(0, (img.naturalWidth - side) / 2);
          const sy = Math.max(0, (img.naturalHeight - side) / 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, PROFILE_FIXED_SIZE_PX, PROFILE_FIXED_SIZE_PX);
          ctx.drawImage(
            img,
            sx,
            sy,
            side,
            side,
            0,
            0,
            PROFILE_FIXED_SIZE_PX,
            PROFILE_FIXED_SIZE_PX
          );
        } else {
          // Preserve NID / issue aspect ratio, capping max dimension for fast, reliable uploads
          const scale = Math.min(
            1,
            NID_MAX_DIM_PX / Math.max(img.naturalWidth, img.naturalHeight)
          );
          const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
          const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
          canvas.width = targetW;
          canvas.height = targetH;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
        }

        const primaryQuality = kind === 'profile' ? 0.78 : 0.76;
        let blob = await canvasToJpegBlob(canvas, primaryQuality);
        if (blob && kind !== 'profile' && blob.size > NID_TARGET_MAX_BYTES) {
          const smaller = await canvasToJpegBlob(canvas, 0.62);
          if (smaller && smaller.size < blob.size) {
            blob = smaller;
          }
        }
        if (!blob) {
          finish(safeFallback);
          return;
        }

        const outName =
          kind === 'profile'
            ? 'profile-300x300.jpg'
            : kind === 'issue'
              ? 'issue-photo.jpg'
              : 'nid-card.jpg';
        finish(new File([blob], outName, { type: 'image/jpeg' }));
      } catch {
        finish(safeFallback);
      }
    };
    img.onerror = () => {
      finish(safeFallback);
    };
    img.src = objectUrl;
  });
}
