import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Cloud,
  Database,
  KeyRound,
  LayoutGrid,
  LogOut,
  Mail,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

interface SignInScreenProps {
  configured: boolean;
  onSendMagicLink: (email: string) => Promise<void>;
  onVerifyCode: (email: string, code: string) => Promise<void>;
  loading: boolean;
  error: string | null;
  onClearError: () => void;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({
  configured,
  onSendMagicLink,
  onVerifyCode,
  loading,
  error,
  onClearError,
}) => {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendCooldown]);

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || loading || !configured) return;
    const clean = email.trim().toLowerCase();
    try {
      await onSendMagicLink(clean);
      setSentTo(clean);
      setResendCooldown(30);
    } catch {
      // error is surfaced via error prop
    }
  };

  const handleResend = async () => {
    if (!sentTo || resendCooldown > 0 || loading) return;
    try {
      await onSendMagicLink(sentTo);
      setResendCooldown(30);
    } catch {
      // error surfaced via prop
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sentTo || otpCode.trim().length < 6 || loading) return;
    try {
      await onVerifyCode(sentTo, otpCode);
    } catch {
      // error surfaced via prop
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-4">
      <div className="w-full max-w-[420px] bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 shadow-[var(--sh-lg)]">
        <div className="flex items-center gap-3 mb-5">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
            style={{
              background: 'var(--accent)',
              boxShadow: '0 4px 14px var(--a-ring)',
            }}
          >
            <LayoutGrid className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight leading-tight">
              Productivity Tools
            </h1>
            <p className="text-xs text-[var(--muted)]">Supabase-synced workspace</p>
          </div>
        </div>

        {!configured && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-[var(--crit)] text-xs leading-snug">
            Supabase environment variables are missing. Set{' '}
            <code className="font-mono-num">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono-num">VITE_SUPABASE_ANON_KEY</code> to sign in.
          </div>
        )}

        {error && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-[var(--crit)] text-xs leading-snug break-words [overflow-wrap:anywhere] max-h-40 overflow-y-auto">
            {error}
          </div>
        )}

        {!sentTo ? (
          <form onSubmit={handleSubmitEmail} className="space-y-4">
            <p className="text-[13px] leading-relaxed text-[var(--muted)]">
              Enter your email to receive a passwordless magic sign-in link and 6-digit
              code. Your expenses, tasks, calendars, and briefs stay automatically synced
              with offline caching.
            </p>

            <div>
              <label
                htmlFor="auth-email"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) onClearError();
                }}
                placeholder="you@example.com"
                disabled={loading || !configured}
                className="w-full h-11 px-3.5 rounded-xl bg-[var(--s2)] border border-[var(--border)] text-[16px] lg:text-[13.5px] text-[var(--text)] placeholder:text-[var(--light)] outline-none focus:bg-[var(--input-bg)] focus:border-[var(--accent)] transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={loading || !configured || !email.trim()}
              className="w-full h-11 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-[13.5px] font-semibold flex items-center justify-center gap-2.5 cursor-pointer transition-colors shadow-[var(--sh)]"
            >
              <Mail className="w-4 h-4" />
              {loading ? 'Sending magic link…' : 'Send Magic Link'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="px-3.5 py-3 rounded-xl bg-[var(--s2)] border border-[var(--border)]">
              <div className="text-xs font-semibold text-[var(--text)] mb-1">
                Check your inbox
              </div>
              <p className="text-xs text-[var(--muted)] leading-relaxed break-words">
                We sent a sign-in link and verification code to{' '}
                <span className="text-[var(--text)] font-medium">{sentTo}</span>. Open the
                link on this device or enter the 6-digit code below.
              </p>
            </div>

            <form onSubmit={handleVerifySubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="auth-otp"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5"
                >
                  6-Digit Verification Code (Recommended for Mobile App)
                </label>
                <div className="flex gap-2 min-w-0">
                  <input
                    id="auth-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={otpCode}
                    onChange={(e) => {
                      setOtpCode(e.target.value.replace(/[^0-9]/g, ''));
                      if (error) onClearError();
                    }}
                    placeholder="123456"
                    disabled={loading}
                    className="flex-1 min-w-0 w-0 h-11 px-3 rounded-xl bg-[var(--s2)] border border-[var(--border)] font-mono-num tracking-[0.22em] text-center text-[16px] text-[var(--text)] placeholder:text-[var(--light)] placeholder:tracking-normal outline-none focus:bg-[var(--input-bg)] focus:border-[var(--accent)] transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={loading || otpCode.trim().length < 6}
                    className="px-4 h-11 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    {loading ? 'Verifying…' : 'Verify'}
                  </button>
                </div>
              </div>
            </form>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => {
                  setSentTo(null);
                  setOtpCode('');
                  onClearError();
                }}
                disabled={loading}
                className="text-xs text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Change email
              </button>
              <button
                type="button"
                onClick={() => void handleResend()}
                disabled={loading || resendCooldown > 0}
                className="text-xs font-medium text-[var(--accent)] hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer"
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend link'}
              </button>
            </div>
          </div>
        )}

        <p className="text-[11px] text-[var(--light)] text-center mt-5">
          Changes auto-sync to Supabase and stay available offline via local cache.
        </p>
      </div>
    </div>
  );
};

interface WorkspaceSetupScreenProps {
  userEmail: string | null;
  busy: boolean;
  error: string | null;
  onRetryClaim: () => void;
  onImportExisting: () => void;
  onStartEmpty: () => void;
  onSignOut: () => void;
}

export const WorkspaceSetupScreen: React.FC<WorkspaceSetupScreenProps> = ({
  userEmail,
  busy,
  error,
  onRetryClaim,
  onImportExisting,
  onStartEmpty,
  onSignOut,
}) => {
  const normalizedEmail = (userEmail || 'your-email@example.com').trim().toLowerCase();

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-4">
      <div className="w-full max-w-[460px] bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 shadow-[var(--sh-lg)]">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
              style={{
                background: 'var(--accent)',
                boxShadow: '0 4px 12px var(--a-ring)',
              }}
            >
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-base font-bold tracking-tight">
                Connect Your Supabase Workspace
              </h1>
              {userEmail && (
                <p className="text-[11.5px] text-[var(--muted)] truncate max-w-[240px]">
                  {userEmail}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            disabled={busy}
            className="text-xs text-[var(--muted)] hover:text-[var(--text)] flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--s2)] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>

        <p className="text-[13px] leading-relaxed text-[var(--muted)] mb-4">
          No active workspace was matched automatically to{' '}
          <span className="text-[var(--text)] font-medium">{normalizedEmail}</span> yet.
        </p>

        {error && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-[var(--crit)] text-xs leading-snug break-words [overflow-wrap:anywhere] max-h-40 overflow-y-auto">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onRetryClaim}
            disabled={busy}
            className="w-full px-4 py-3 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-left cursor-pointer transition-colors flex items-start gap-3 shadow-[var(--sh)]"
          >
            <RefreshCw className={`w-4 h-4 mt-0.5 shrink-0 ${busy ? 'animate-spin' : ''}`} />
            <div>
              <div className="text-[13px] font-semibold">
                Check for Exported Supabase Data Again
              </div>
              <div className="text-[11.5px] opacity-90 mt-0.5">
                Auto-migrate previously exported rows once linked to your email.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onImportExisting}
            disabled={busy}
            className="w-full px-4 py-3 rounded-xl bg-[var(--s2)] hover:bg-[var(--s3)] border border-[var(--border)] disabled:opacity-60 text-[var(--text)] text-left cursor-pointer transition-colors flex items-start gap-3"
          >
            <Cloud className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
            <div>
              <div className="text-[13px] font-semibold">
                Upload Local / Starter Workspace
              </div>
              <div className="text-[11.5px] text-[var(--muted)] mt-0.5">
                Initialize Supabase using your browser cache or starter snapshot.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onStartEmpty}
            disabled={busy}
            className="w-full px-4 py-3 rounded-xl bg-[var(--s2)] hover:bg-[var(--s3)] border border-[var(--border)] disabled:opacity-60 text-[var(--text)] text-left cursor-pointer transition-colors flex items-start gap-3"
          >
            <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-[var(--muted)]" />
            <div>
              <div className="text-[13px] font-semibold">Start with Empty Workspace</div>
              <div className="text-[11.5px] text-[var(--muted)] mt-0.5">
                Begin fresh and add new workstreams or import a JSON backup anytime.
              </div>
            </div>
          </button>
        </div>

        <details className="mt-4 rounded-xl bg-[var(--s2)] border border-[var(--border)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
          <summary className="cursor-pointer font-medium text-[var(--text)] select-none">
            Already exported before removing Firebase?
          </summary>
          <p className="mt-2 leading-relaxed">
            Run the updated schema SQL in your Supabase SQL Editor and link your existing
            row to your email, then click{' '}
            <strong className="text-[var(--text)]">Check for Exported Supabase Data Again</strong>:
          </p>
          <pre className="mt-2 p-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] font-mono-num text-[11px] text-[var(--text)] overflow-x-auto select-all">
{`update public.user_workspaces
set owner_email = '${normalizedEmail}'
where owner_email is null;`}
          </pre>
        </details>
      </div>
    </div>
  );
};
