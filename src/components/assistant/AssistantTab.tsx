import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  ListChecks,
  Loader2,
  Receipt,
  Send,
  Sparkles,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import {
  ASSISTANT_MODEL_OPTIONS,
  type AppliedActionSummary,
  type AssistantMessage,
  type AssistantModelId,
} from '../../types/assistant';
import type { AppTab, MobileTab } from '../../types/tracker';
import { AppSelect } from '../AppSelect';

interface AssistantTabProps {
  messages: AssistantMessage[];
  busy: boolean;
  selectedModel: AssistantModelId;
  onChangeModel: (model: AssistantModelId) => void;
  onSendMessage: (text: string) => Promise<void>;
  onClearChat: () => void;
  onNavigateTab: (appTab: AppTab, mobileTab: MobileTab) => void;
  isActive?: boolean;
}

const STARTER_PROMPTS = [
  'Summarize my spending this month',
  'Log S$12.50 lunch today',
  'Show my open tasks and deadlines',
  "What's on my calendar this week?",
];

function renderInlineFormatted(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`${keyPrefix}-b-${i++}`} className="font-semibold text-[var(--text)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${i++}`}
          className="px-1 py-0.5 rounded bg-[var(--s3)] font-mono-num text-[11.5px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIdx = match.index + token.length;
  }
  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

function FormattedMessageText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed break-words">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        const bulletMatch = line.match(/^([-*•]|\d+\.)\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0 opacity-80" />
              <span className="flex-1 min-w-0">
                {renderInlineFormatted(bulletMatch[2], `ln-${idx}`)}
              </span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatted(rawLine, `ln-${idx}`)}</p>;
      })}
    </div>
  );
}

function ActionTabIcon({ tab }: { tab: AppliedActionSummary['tab'] }) {
  if (tab === 'expense') return <Receipt className="w-3.5 h-3.5 shrink-0" />;
  if (tab === 'calendar') return <CalendarIcon className="w-3.5 h-3.5 shrink-0" />;
  return <ListChecks className="w-3.5 h-3.5 shrink-0" />;
}

export const AssistantTab: React.FC<AssistantTabProps> = ({
  messages,
  busy,
  selectedModel,
  onChangeModel,
  onSendMessage,
  onClearChat,
  onNavigateTab,
  isActive = true,
}) => {
  const [draft, setDraft] = useState('');
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevActiveRef = useRef(isActive);

  useEffect(() => {
    const justActivated = isActive && !prevActiveRef.current;
    prevActiveRef.current = isActive;
    if (!isActive || (messages.length === 0 && !busy)) return;
    const el = messagesContainerRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: justActivated ? 'auto' : 'smooth',
    });
  }, [messages.length, busy, isActive]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    await onSendMessage(text);
  };

  const handlePromptClick = async (prompt: string) => {
    if (busy) return;
    await onSendMessage(prompt);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const selectedModelOption =
    ASSISTANT_MODEL_OPTIONS.find((opt) => opt.id === selectedModel) ||
    ASSISTANT_MODEL_OPTIONS[0];

  return (
    <div className="w-full max-w-[820px] mx-auto h-full lg:h-auto flex flex-col min-h-0">
      {/* Locked Chat Pillbox */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-[var(--sh)] flex flex-col flex-1 min-h-0 lg:flex-none lg:h-[calc(100vh-120px)] lg:min-h-[520px] lg:max-h-[760px] overflow-hidden overscroll-none">
        {messages.length > 0 && (
          <div className="px-3 py-1.5 border-b border-[var(--border)] flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={onClearChat}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold text-[var(--muted)] hover:text-[var(--crit)] hover:bg-[var(--s2)] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="sm:hidden">Clear</span>
              <span className="hidden sm:inline">Clear chat</span>
            </button>
          </div>
        )}

        {/* Message / Empty State Area */}
        <div
          ref={messagesContainerRef}
          className={`flex-1 min-h-0 px-3 py-3 lg:p-5 ${
            messages.length === 0
              ? 'overflow-y-auto overscroll-y-contain flex flex-col'
              : 'overflow-y-auto overscroll-y-contain space-y-4'
          }`}
        >
          {messages.length === 0 ? (
            <div className="my-auto flex flex-col items-center justify-center text-center py-1">
              <div
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl flex items-center justify-center text-white mb-2 sm:mb-2.5 shrink-0"
                style={{
                  background: 'var(--accent)',
                  boxShadow: '0 4px 14px var(--a-ring)',
                }}
              >
                <Sparkles className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
              </div>
              <h2 className="font-display text-[15px] lg:text-[16px] font-bold text-[var(--text)] mb-2.5 sm:mb-3.5">
                Ask or update anything
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2 w-full max-w-lg">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handlePromptClick(prompt)}
                    disabled={busy}
                    className="text-left px-3 py-2 sm:py-2.5 rounded-xl bg-[var(--s2)] hover:bg-[var(--s3)] border border-[var(--border)] hover:border-[var(--bh)] text-[12px] sm:text-[12.5px] font-medium text-[var(--text)] leading-snug transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] lg:max-w-[82%] rounded-2xl px-3.5 py-2.5 ${
                      isUser
                        ? 'bg-[var(--accent)] text-white rounded-br-md'
                        : msg.isError
                          ? 'bg-[var(--tag-crit-bg)] border border-[var(--tag-crit-bd)] text-[var(--crit)] rounded-bl-md'
                          : 'bg-[var(--s2)] border border-[var(--border)] text-[var(--text)] rounded-bl-md'
                    }`}
                  >
                    {isUser ? (
                      <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>
                    ) : msg.isError ? (
                      <div className="flex items-start gap-2 text-[12.5px] leading-relaxed">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{msg.text}</span>
                      </div>
                    ) : (
                      <FormattedMessageText text={msg.text} />
                    )}
                  </div>

                  {/* Applied action badges */}
                  {!isUser && msg.appliedActions && msg.appliedActions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 max-w-[90%] lg:max-w-[82%]">
                      {msg.appliedActions.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => onNavigateTab(act.targetAppTab, act.targetMobileTab)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--done-dim)] border border-[var(--done)]/25 text-[11.5px] font-semibold text-[var(--done)] hover:brightness-105 cursor-pointer transition-all text-left"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <ActionTabIcon tab={act.tab} />
                          <span className="truncate max-w-[230px]">{act.label}</span>
                          <ArrowRight className="w-3 h-3 shrink-0 opacity-75" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Skipped notices */}
                  {!isUser && msg.skippedActions && msg.skippedActions.length > 0 && (
                    <div className="mt-1.5 space-y-1 max-w-[90%] lg:max-w-[82%]">
                      {msg.skippedActions.map((note, i) => (
                        <p key={i} className="text-[11px] text-[var(--muted)] px-1">
                          Note: {note}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {busy && (
            <div className="flex items-start">
              <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md px-3.5 py-2.5 bg-[var(--s2)] border border-[var(--border)] text-[12.5px] text-[var(--muted)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                Thinking…
              </div>
            </div>
          )}
        </div>

        {/* Composer with integrated model selector */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          data-no-swipe
          className="border-t border-[var(--border)] bg-[var(--s2)]/60 px-2.5 pt-2 pb-2.5 lg:px-3 lg:pt-2 lg:pb-3 flex flex-col gap-1.5 shrink-0 overscroll-none"
        >
          <div className="flex items-center px-1">
            <AppSelect
              ariaLabel="Powered by AI model"
              value={selectedModel}
              disabled={busy}
              onChange={(next) => onChangeModel(next as AssistantModelId)}
              options={ASSISTANT_MODEL_OPTIONS.map((opt) => ({
                value: opt.id,
                label: opt.label,
                hint: opt.hint,
              }))}
              variant="inline"
              align="left"
              menuMinWidth={248}
              className="max-w-full"
              renderTrigger={({ open }) => (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors max-w-full ${
                    open
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="truncate">
                    Powered by{' '}
                    <span
                      className={`font-semibold ${
                        open ? 'text-[var(--accent)]' : 'text-[var(--text)]'
                      }`}
                    >
                      {selectedModelOption.label}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 opacity-75 transition-transform duration-150 ${
                      open ? 'rotate-180 text-[var(--accent)]' : ''
                    }`}
                    aria-hidden="true"
                  />
                </span>
              )}
            />
          </div>
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              data-no-swipe
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(120, e.target.scrollHeight)}px`;
              }}
              onKeyDown={handleKeyDown}
              disabled={busy}
              placeholder="Ask about your data or request a change…"
              className="assistant-composer-textarea flex-1 resize-none rounded-xl bg-[var(--input-bg)] border border-[var(--border)] focus:border-[var(--accent)] outline-none px-2.5 sm:px-3 py-2 text-[13px] text-[var(--text)] placeholder:text-[var(--light)] leading-snug max-h-[120px] overscroll-y-contain disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              aria-label="Send message"
              className="w-10 h-10 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
