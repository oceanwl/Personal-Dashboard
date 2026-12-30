import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface AppSelectOption {
  value: string;
  label: string;
  hint?: string;
  dotColor?: string;
  group?: string;
  disabled?: boolean;
}

export type AppSelectVariant = 'field' | 'field-sm' | 'compact' | 'inline';

interface AppSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: AppSelectOption[];
  ariaLabel?: string;
  disabled?: boolean;
  variant?: AppSelectVariant;
  align?: 'left' | 'right' | 'center';
  menuMinWidth?: number;
  className?: string;
  menuClassName?: string;
  placeholder?: string;
  renderTrigger?: (ctx: { open: boolean; selected?: AppSelectOption }) => React.ReactNode;
}

interface MenuCoords {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
  flipUp: boolean;
}

export const AppSelect: React.FC<AppSelectProps> = ({
  value,
  onChange,
  options,
  ariaLabel,
  disabled = false,
  variant = 'field',
  align = 'left',
  menuMinWidth,
  className = '',
  menuClassName = '',
  placeholder = 'Select…',
  renderTrigger,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const listboxId = useId();

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value]
  );
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const groupedSections = useMemo(() => {
    const sections: { group?: string; items: { option: AppSelectOption; index: number }[] }[] = [];
    options.forEach((option, index) => {
      const last = sections[sections.length - 1];
      if (!last || last.group !== option.group) {
        sections.push({ group: option.group, items: [{ option, index }] });
      } else {
        last.items.push({ option, index });
      }
    });
    return sections;
  }, [options]);

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;

    const minW = Math.max(menuMinWidth ?? 0, variant === 'inline' ? 176 : rect.width);
    const measuredW = menuRef.current?.scrollWidth ?? 0;
    const width = Math.min(vw - margin * 2, Math.max(minW, measuredW));

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const desiredMax = 280;
    const measuredH = menuRef.current?.scrollHeight ?? Math.min(desiredMax, options.length * 36 + 16);
    const flipUp = spaceBelow < Math.min(desiredMax, measuredH, 220) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(desiredMax, flipUp ? spaceAbove : spaceBelow));

    let left = rect.left;
    if (align === 'right') {
      left = rect.right - width;
    } else if (align === 'center') {
      left = rect.left + rect.width / 2 - width / 2;
    }
    left = Math.max(margin, Math.min(left, vw - width - margin));

    if (flipUp) {
      setCoords({
        left,
        bottom: vh - rect.top + gap,
        width,
        maxHeight,
        flipUp: true,
      });
    } else {
      setCoords({
        left,
        top: rect.bottom + gap,
        width,
        maxHeight,
        flipUp: false,
      });
    }
  }, [align, menuMinWidth, options.length, variant]);

  const scrollOptionIntoView = useCallback((idx: number) => {
    const menu = menuRef.current;
    const optEl = optionRefs.current.get(idx);
    if (!menu || !optEl) return;
    const optTop = optEl.offsetTop;
    const optBottom = optTop + optEl.offsetHeight;
    const viewTop = menu.scrollTop;
    const viewBottom = viewTop + menu.clientHeight;
    const pad = 6;
    if (optTop - pad < viewTop) {
      menu.scrollTop = Math.max(0, optTop - pad);
    } else if (optBottom + pad > viewBottom) {
      menu.scrollTop = Math.max(0, optBottom + pad - menu.clientHeight);
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    computePosition();
    // Re-run once after portal renders so width/height reflect real content
    const raf = requestAnimationFrame(() => {
      computePosition();
      const targetIdx = selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled);
      if (targetIdx >= 0) {
        scrollOptionIntoView(targetIdx);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [open, computePosition, selectedIndex, options, scrollOptionIntoView]);

  const highlightedIndexRef = useRef<number>(-1);
  highlightedIndexRef.current = highlightedIndex;

  useEffect(() => {
    if (open) {
      setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled));
    }
  }, [open, selectedIndex, options]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => {
          if (options.length === 0) return -1;
          for (let step = 1; step <= options.length; step++) {
            const next = (prev + step + options.length) % options.length;
            if (!options[next].disabled) {
              scrollOptionIntoView(next);
              return next;
            }
          }
          return prev;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => {
          if (options.length === 0) return -1;
          const start = prev < 0 ? options.length : prev;
          for (let step = 1; step <= options.length; step++) {
            const next = (start - step + options.length) % options.length;
            if (!options[next].disabled) {
              scrollOptionIntoView(next);
              return next;
            }
          }
          return prev;
        });
      } else if (e.key === 'Home') {
        e.preventDefault();
        const first = options.findIndex((o) => !o.disabled);
        if (first >= 0) {
          setHighlightedIndex(first);
          scrollOptionIntoView(first);
        }
      } else if (e.key === 'End') {
        e.preventDefault();
        for (let i = options.length - 1; i >= 0; i--) {
          if (!options[i].disabled) {
            setHighlightedIndex(i);
            scrollOptionIntoView(i);
            break;
          }
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        const idx = highlightedIndexRef.current;
        if (idx >= 0 && options[idx] && !options[idx].disabled) {
          onChange(options[idx].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    };

    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const onResize = () => {
      computePosition();
    };

    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('touchstart', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);

    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('touchstart', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, options, onChange, computePosition, scrollOptionIntoView]);

  const handleSelect = (opt: AppSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const defaultTriggerClasses =
    variant === 'field'
      ? `w-full h-10 px-3 rounded-[10px] border bg-[var(--input-bg)] text-[13px] font-medium text-[var(--text)] inline-flex items-center justify-between gap-2 text-left outline-none transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
          open
            ? 'border-[var(--accent)] ring-2 ring-[var(--a-dim)]'
            : 'border-[var(--border)] hover:border-[var(--bh)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--a-dim)]'
        }`
      : variant === 'field-sm'
        ? `w-full h-9 px-2.5 rounded-lg border bg-[var(--input-bg)] text-xs font-medium text-[var(--text)] inline-flex items-center justify-between gap-2 text-left outline-none transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
            open
              ? 'border-[var(--accent)] ring-2 ring-[var(--a-dim)]'
              : 'border-[var(--border)] hover:border-[var(--bh)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--a-dim)]'
          }`
        : variant === 'compact'
          ? `h-[30px] px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center justify-between gap-1.5 text-left outline-none transition-all cursor-pointer whitespace-nowrap disabled:opacity-55 disabled:cursor-not-allowed ${
              open
                ? 'bg-[var(--surface)] border-[var(--accent)] text-[var(--accent)] ring-2 ring-[var(--a-dim)]'
                : 'bg-[var(--s2)] border-[var(--border)] text-[var(--text)] hover:border-[var(--bh)] hover:bg-[var(--surface)] focus:border-[var(--accent)]'
            }`
          : `inline-flex items-center gap-1 text-left outline-none transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed rounded-md focus-visible:ring-2 focus-visible:ring-[var(--a-dim)] ${
              open ? 'text-[var(--accent)]' : ''
            }`;

  const chevronSize = variant === 'compact' || variant === 'inline' || variant === 'field-sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-no-swipe
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={
          renderTrigger
            ? `outline-none focus-visible:ring-2 focus-visible:ring-[var(--a-dim)] rounded-lg disabled:opacity-55 disabled:cursor-not-allowed ${className}`
            : `${defaultTriggerClasses} ${className}`
        }
      >
        {renderTrigger ? (
          renderTrigger({ open, selected })
        ) : (
          <>
            <span className="inline-flex items-center gap-2 min-w-0 flex-1">
              {selected?.dotColor && (
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: selected.dotColor }}
                />
              )}
              <span className={`truncate ${selected ? '' : 'text-[var(--light)]'}`}>
                {selected ? selected.label : placeholder}
              </span>
            </span>
            <ChevronDown
              className={`${chevronSize} shrink-0 transition-transform duration-150 ${
                open ? 'rotate-180 text-[var(--accent)]' : 'text-[var(--muted)]'
              }`}
              aria-hidden="true"
            />
          </>
        )}
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            data-no-swipe
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              left: coords.left,
              top: coords.top,
              bottom: coords.bottom,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 260,
            }}
            className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-lg)] py-1.5 overflow-y-auto overscroll-contain ${menuClassName}`}
          >
            {groupedSections.map((section, sIdx) => (
              <div key={`${section.group || 'default'}-${sIdx}`}>
                {section.group && (
                  <>
                    {sIdx > 0 && <div className="my-1.5 border-t border-[var(--border)]" />}
                    <div className="px-3.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--light)]">
                      {section.group}
                    </div>
                  </>
                )}
                {section.items.map(({ option, index }) => {
                  const isSelected = option.value === value;
                  const isHighlighted = index === highlightedIndex;
                  return (
                    <button
                      key={option.value}
                      ref={(el) => {
                        if (el) optionRefs.current.set(index, el);
                        else optionRefs.current.delete(index);
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={option.disabled}
                      onMouseEnter={() => {
                        if (!option.disabled) setHighlightedIndex(index);
                      }}
                      onClick={() => handleSelect(option)}
                      className={`mx-1.5 w-[calc(100%-12px)] px-2.5 py-2 rounded-lg text-left flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-[var(--a-dim)] text-[var(--accent)] font-semibold'
                          : isHighlighted
                            ? 'bg-[var(--s2)] text-[var(--text)] font-medium'
                            : 'text-[var(--text)] hover:bg-[var(--s2)] font-medium'
                      }`}
                    >
                      {option.dotColor && (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: option.dotColor }}
                        />
                      )}
                      <span className="min-w-0 flex-1 flex flex-col">
                        <span className="text-[12.5px] leading-snug truncate">
                          {option.label}
                        </span>
                        {option.hint && (
                          <span
                            className={`text-[10.5px] font-normal leading-tight truncate mt-0.5 ${
                              isSelected ? 'text-[var(--accent)]/80' : 'text-[var(--muted)]'
                            }`}
                          >
                            {option.hint}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};
