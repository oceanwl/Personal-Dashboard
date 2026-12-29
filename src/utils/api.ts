export type AssistantEndpointMode = 'supabase' | 'custom' | 'local';

export interface ResolvedAssistantEndpoint {
  url: string;
  mode: AssistantEndpointMode;
}

function stripQuotes(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeHttpBase(raw: string | undefined): string | null {
  let trimmed = stripQuotes(raw);
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed) && /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return trimmed.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function normalizeHttpUrl(raw: string | undefined): string | null {
  let trimmed = stripQuotes(raw);
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed) && /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const ENV_ASSISTANT_API_URL = stripQuotes(import.meta.env.VITE_ASSISTANT_API_URL);
const ENV_SUPABASE_URL = stripQuotes(import.meta.env.VITE_SUPABASE_URL);
const ENV_SUPABASE_ANON_KEY = stripQuotes(import.meta.env.VITE_SUPABASE_ANON_KEY);
const ENV_SUPABASE_PUBLISHABLE_KEY = stripQuotes(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
const ENV_SUPABASE_ASSISTANT_FN = stripQuotes(import.meta.env.VITE_SUPABASE_ASSISTANT_FUNCTION);
const ENV_SUPABASE_EXPORT_FN = stripQuotes(import.meta.env.VITE_SUPABASE_EXPORT_FUNCTION);
const ENV_API_BASE_URL = stripQuotes(import.meta.env.VITE_API_BASE_URL);
const ENV_ICS_PROXY_URL = stripQuotes(import.meta.env.VITE_ICS_PROXY_URL);
const ENV_SUPABASE_ICS_PROXY_FN = stripQuotes(import.meta.env.VITE_SUPABASE_ICS_PROXY_FUNCTION);

/**
 * Resolves the AI assistant endpoint in priority order:
 * 1. VITE_ASSISTANT_API_URL (explicit full URL)
 * 2. VITE_SUPABASE_URL (+ optional VITE_SUPABASE_ASSISTANT_FUNCTION, default "assistant")
 * 3. VITE_API_BASE_URL (+ "/api/assistant")
 * 4. Same-origin "/api/assistant" (AI Studio preview & local Express server)
 */
export function resolveAssistantEndpoint(): ResolvedAssistantEndpoint {
  const explicitUrl = normalizeHttpUrl(ENV_ASSISTANT_API_URL);
  if (explicitUrl) {
    const isSupabase = /\.supabase\.(co|in)\/functions\/v1\//i.test(explicitUrl);
    return { url: explicitUrl, mode: isSupabase ? 'supabase' : 'custom' };
  }

  const supabaseBase = normalizeHttpBase(ENV_SUPABASE_URL);
  if (supabaseBase) {
    const fnNameRaw = ENV_SUPABASE_ASSISTANT_FN || 'assistant';
    const fnName = encodeURIComponent(fnNameRaw.replace(/^\/+|\/+$/g, ''));
    return {
      url: `${supabaseBase}/functions/v1/${fnName}`,
      mode: 'supabase',
    };
  }

  const apiBase = normalizeHttpBase(ENV_API_BASE_URL);
  if (apiBase) {
    return { url: `${apiBase}/api/assistant`, mode: 'custom' };
  }

  return { url: '/api/assistant', mode: 'local' };
}

/**
 * Builds authenticated headers for assistant requests.
 * For Supabase Edge Functions, includes the public anon/publishable `apikey` header
 * alongside the signed Firebase ID token in `Authorization`.
 */
export function buildAssistantHeaders(
  firebaseIdToken: string,
  mode: AssistantEndpointMode
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${firebaseIdToken}`,
    'x-client-info': 'productivity-tools-web',
  };
  if (mode === 'supabase') {
    const anonKey = ENV_SUPABASE_ANON_KEY || ENV_SUPABASE_PUBLISHABLE_KEY;
    if (anonKey) {
      headers.apikey = anonKey;
    }
  }
  return headers;
}

/**
 * Resolves the ICS proxy endpoint for calendar feed syncing.
 */
export function resolveIcsProxyEndpoint(): string {
  const explicit = normalizeHttpUrl(ENV_ICS_PROXY_URL);
  if (explicit) return explicit;

  const supabaseBase = normalizeHttpBase(ENV_SUPABASE_URL);
  const icsFn = ENV_SUPABASE_ICS_PROXY_FN;
  if (supabaseBase && icsFn) {
    return `${supabaseBase}/functions/v1/${encodeURIComponent(icsFn.replace(/^\/+|\/+$/g, ''))}`;
  }

  const apiBase = normalizeHttpBase(ENV_API_BASE_URL);
  if (apiBase) {
    return `${apiBase}/api/ics-proxy`;
  }

  return '/api/ics-proxy';
}

export function formatAssistantErrorMessage(
  status: number,
  detail: string,
  mode: AssistantEndpointMode
): string {
  const clean = (detail || '').trim();
  if (status === 404 || status === 405) {
    if (mode === 'supabase') {
      return 'Supabase Edge Function not found. Deploy the "assistant" function to your Supabase project and double-check VITE_SUPABASE_URL.';
    }
    return 'AI backend is not reachable from this static host yet. Set VITE_SUPABASE_URL (and VITE_SUPABASE_ANON_KEY) or VITE_API_BASE_URL in your GitHub Actions build.';
  }
  if (status === 401 && mode === 'supabase' && /invalid jwt/i.test(clean)) {
    return 'Supabase rejected the Firebase sign-in token. Redeploy the assistant Edge Function with verify_jwt disabled (--no-verify-jwt) so it can verify Firebase tokens directly.';
  }
  if (status === 500 && /GEMINI_API_KEY/i.test(clean)) {
    return mode === 'supabase'
      ? 'GEMINI_API_KEY is not set in your Supabase Edge Function secrets yet.'
      : 'GEMINI_API_KEY is not configured on the backend server yet.';
  }
  if (status === 429) {
    return 'Gemini API rate limit or quota exceeded. Please try again shortly or check your API plan.';
  }
  return clean || `Request failed (HTTP ${status})`;
}

/**
 * Resolves the Supabase Edge Function endpoint used to export workspace data.
 * Returns null if VITE_SUPABASE_URL is not configured in the build.
 */
export function resolveExportDataEndpoint(): ResolvedAssistantEndpoint | null {
  const supabaseBase = normalizeHttpBase(ENV_SUPABASE_URL);
  if (!supabaseBase) return null;
  const fnNameRaw = ENV_SUPABASE_EXPORT_FN || 'export-data';
  const fnName = encodeURIComponent(fnNameRaw.replace(/^\/+|\/+$/g, ''));
  return {
    url: `${supabaseBase}/functions/v1/${fnName}`,
    mode: 'supabase',
  };
}

export function formatExportErrorMessage(status: number, detail: string): string {
  const clean = (detail || '').trim();
  if (status === 404 || status === 405) {
    return 'Supabase export function not found. Deploy "export-data" to your Supabase project first.';
  }
  if (status === 401 && /invalid jwt/i.test(clean)) {
    return 'Supabase rejected the Firebase sign-in token. Redeploy "export-data" with --no-verify-jwt.';
  }
  if (status === 500 && /does not exist|schema\.sql/i.test(clean)) {
    return clean;
  }
  return clean || `Export failed (HTTP ${status})`;
}

