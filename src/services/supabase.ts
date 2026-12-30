import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

export type SupabaseAuthUser = User;
export type SupabaseAuthSession = Session;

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

function normalizeUrl(raw: string | undefined): string {
  let trimmed = stripQuotes(raw);
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed) && /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return trimmed.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export const SUPABASE_URL = normalizeUrl(import.meta.env.VITE_SUPABASE_URL);
export const SUPABASE_ANON_KEY =
  stripQuotes(import.meta.env.VITE_SUPABASE_ANON_KEY) ||
  stripQuotes(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let clientInstance: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  clientInstance = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
    },
  });
}

export const supabase: SupabaseClient | null = clientInstance;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.'
    );
  }
  return supabase;
}

export function getMagicLinkRedirectUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}`;
}

export async function sendEmailMagicLink(email: string): Promise<void> {
  const client = requireSupabase();
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Please enter your email address.');
  }
  const { error } = await client.auth.signInWithOtp({
    email: cleanEmail,
    options: {
      emailRedirectTo: getMagicLinkRedirectUrl(),
      shouldCreateUser: true,
    },
  });
  if (error) {
    const rawMsg = (error.message || '').trim();
    const isRejectedEmail =
      /database error saving new user|signups not allowed|user not found|whitelist|not allowed|not authorized|unauthorized email|invalid email/i.test(
        rawMsg
      );
    if (isRejectedEmail) {
      throw new Error('Email is invalid');
    }
    throw new Error(rawMsg || 'Unable to send magic link.');
  }
}

export async function verifyEmailOtpCode(email: string, token: string): Promise<void> {
  const client = requireSupabase();
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = token.replace(/\s+/g, '').trim();
  if (!cleanEmail || !cleanToken) {
    throw new Error('Enter both your email address and the 6-digit verification code.');
  }
  const { error } = await client.auth.verifyOtp({
    email: cleanEmail,
    token: cleanToken,
    type: 'email',
  });
  if (error) {
    throw new Error(error.message || 'Invalid or expired verification code.');
  }
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(error.message || 'Failed to sign out.');
  }
}

export async function getSupabaseAccessToken(): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) {
    throw new Error(error.message || 'Unable to verify session.');
  }
  let session = data.session;
  if (session?.expires_at && session.expires_at * 1000 - Date.now() < 30_000) {
    const refreshed = await client.auth.refreshSession();
    if (refreshed.data.session) {
      session = refreshed.data.session;
    }
  }
  if (!session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return session.access_token;
}
