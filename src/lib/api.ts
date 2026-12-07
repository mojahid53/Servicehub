let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
}

export function clearMemorySessionToken() {
  memorySessionToken = null;
}

export class ApiError extends Error {
  status: number;
  field?: string;
  constructor(message: string, status: number, field?: string) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    formData?: FormData;
    retries?: number;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'X-Requested-With': 'ServiceHub',
  };
  if (memorySessionToken) {
    headers['Authorization'] = `Bearer ${memorySessionToken}`;
  }
  let body: BodyInit | undefined;

  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const maxAttempts = Math.max(1, (options.retries ?? 0) + 1);
  let res: Response | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      res = await fetch(url, {
        method,
        headers,
        body,
        credentials: 'include',
      });
      break;
    } catch {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw new ApiError(
        'Unable to reach the server. Please check your connection and try again.',
        0,
        'form'
      );
    }
  }
  if (!res) {
    throw new ApiError(
      'Unable to reach the server. Please check your connection and try again.',
      0,
      'form'
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fallback =
      res.status === 413
        ? 'Uploaded photo is too large. Please pick a smaller JPG or PNG image.'
        : `Request failed (HTTP ${res.status}). Please try again.`;
    throw new ApiError(data?.error || fallback, res.status, data?.field);
  }
  return data as T;
}

export async function fetchAuthorizedBlobUrl(url: string): Promise<string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ServiceHub',
  };
  if (memorySessionToken) {
    headers['Authorization'] = `Bearer ${memorySessionToken}`;
  }
  const res = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    throw new ApiError('Could not load protected document.', res.status);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

