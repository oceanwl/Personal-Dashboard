import React from 'react';
import { Cloud, Database, LayoutGrid, LogOut, Sparkles } from 'lucide-react';

interface SignInScreenProps {
  onSignIn: () => void;
  loading: boolean;
  error: string | null;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({
  onSignIn,
  loading,
  error,
}) => {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-4">
      <div className="w-full max-w-[400px] bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 shadow-[var(--sh-lg)]">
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
              Personal Dashboard
            </h1>
            <p className="text-xs text-[var(--muted)]">Cloud-synced workspace</p>
          </div>
        </div>

        <p className="text-[13px] leading-relaxed text-[var(--muted)] mb-6">
          Sign in with Google to automatically save and sync your workstreams, tasks,
          reminders, calendars, and meeting briefs in real time across the web app and
          installed PWA.
        </p>

        {error && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-[var(--crit)] text-xs leading-snug break-words [overflow-wrap:anywhere] max-h-40 overflow-y-auto">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={onSignIn}
          disabled={loading}
          className="w-full h-11 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-[13.5px] font-semibold flex items-center justify-center gap-2.5 cursor-pointer transition-colors shadow-[var(--sh)]"
        >
          <Cloud className="w-4 h-4" />
          {loading ? 'Signing in…' : 'Continue with Google'}
        </button>

        <p className="text-[11px] text-[var(--light)] text-center mt-4">
          Changes save automatically and stay synced offline via built-in cache.
        </p>
      </div>
    </div>
  );
};

interface WorkspaceSetupScreenProps {
  userEmail: string | null;
  busy: boolean;
  error: string | null;
  onImportExisting: () => void;
  onStartEmpty: () => void;
  onSignOut: () => void;
}

export const WorkspaceSetupScreen: React.FC<WorkspaceSetupScreenProps> = ({
  userEmail,
  busy,
  error,
  onImportExisting,
  onStartEmpty,
  onSignOut,
}) => {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-4">
      <div className="w-full max-w-[440px] bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 shadow-[var(--sh-lg)]">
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
                Set Up Cloud Workspace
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

        <p className="text-[13px] leading-relaxed text-[var(--muted)] mb-5">
          Your cloud account is ready. Choose how to initialize your synced workspace:
        </p>

        {error && (
          <div className="mb-4 px-3 py-2.5 rounded-lg bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-[var(--crit)] text-xs leading-snug break-words [overflow-wrap:anywhere] max-h-40 overflow-y-auto">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onImportExisting}
            disabled={busy}
            className="w-full px-4 py-3 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-left cursor-pointer transition-colors flex items-start gap-3 shadow-[var(--sh)]"
          >
            <Cloud className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <div className="text-[13px] font-semibold">
                {busy ? 'Uploading workspace…' : 'Import Existing Data to Cloud'}
              </div>
              <div className="text-[11.5px] opacity-85 mt-0.5">
                Migrate your existing workstreams, tasks, calendar feeds, and briefs once.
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
      </div>
    </div>
  );
};
