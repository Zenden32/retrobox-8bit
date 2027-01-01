import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface PS5SelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface PS5SelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: PS5SelectOption[];
  onChange: (value: string) => void;
  size?: 'md' | 'lg';
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  align?: 'left' | 'right';
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  openUp: boolean;
}

export const PS5Select: React.FC<PS5SelectProps> = ({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  size = 'lg',
  disabled = false,
  className = '',
  placeholder = 'Выберите…',
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value)
    )
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const keyboardNavRef = useRef(false);
  const wasOpenRef = useRef(false);

  const selected = options.find((o) => o.value === value);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const gap = 8;
    const margin = 10;
    const spaceBelow = vh - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    const openUp = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(320, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, Math.min(260, vw - margin * 2));

    let left = align === 'right' ? rect.right - width : rect.left;
    if (left + width > vw - margin) left = vw - margin - width;
    if (left < margin) left = margin;

    setCoords({
      top: openUp ? undefined : rect.bottom + gap,
      bottom: openUp ? vh - rect.top + gap : undefined,
      left,
      width,
      maxHeight,
      openUp,
    });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    updatePosition();
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const idx = options.findIndex((o) => o.value === value);
      setActiveIdx(idx >= 0 ? idx : 0);
      keyboardNavRef.current = false;
    }
  }, [open, updatePosition, value, options]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => updatePosition();
    const onScroll = (e: Event) => {
      // Never reposition or re-render when scrolling inside the dropdown list itself
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      updatePosition();
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        keyboardNavRef.current = true;
        setActiveIdx((prev) => (prev + 1) % Math.max(1, options.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        keyboardNavRef.current = true;
        setActiveIdx((prev) => (prev - 1 + Math.max(1, options.length)) % Math.max(1, options.length));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const opt = options[activeIdx];
        if (opt) {
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [activeIdx, onChange, open, options, updatePosition]);

  useEffect(() => {
    if (!open || !keyboardNavRef.current) return;
    keyboardNavRef.current = false;
    const activeEl = menuRef.current?.querySelector(`[data-idx="${activeIdx}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open]);

  const heightCls = size === 'md' ? 'h-9 px-3.5 text-xs' : 'h-11 px-4 text-xs sm:text-[13px]';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`inline-flex items-center justify-between gap-2.5 rounded-full border backdrop-blur-xl font-medium text-white transition-all duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${heightCls} ${
          open
            ? 'bg-white/[0.16] border-white/55 shadow-[0_0_24px_rgba(255,255,255,0.12)]'
            : 'bg-white/[0.08] border-white/[0.14] hover:bg-white/[0.14] hover:border-white/30'
        } ${className}`}
      >
        <span className="truncate text-left">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          className={`w-4 h-4 text-white/70 shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-white' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 100,
            }}
            className="overflow-y-auto rounded-2xl p-1.5 bg-[#0C1222]/92 backdrop-blur-2xl border border-white/[0.16] shadow-[0_24px_64px_rgba(0,0,0,0.75),0_0_1px_rgba(255,255,255,0.3)] ps5-pop-in"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === activeIdx;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  data-idx={idx}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-left text-xs sm:text-[13px] transition-colors duration-100 cursor-pointer ${
                    isSelected
                      ? 'bg-white text-[#070A12] font-bold shadow-[0_4px_14px_rgba(255,255,255,0.18)]'
                      : isHighlighted
                        ? 'bg-white/[0.12] text-white font-medium'
                        : 'text-white/82 hover:bg-white/[0.10] hover:text-white font-medium'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{opt.label}</div>
                    {opt.hint && (
                      <div
                        className={`text-[11px] truncate mt-0.5 ${
                          isSelected ? 'text-[#070A12]/65' : 'text-white/50'
                        }`}
                      >
                        {opt.hint}
                      </div>
                    )}
                  </div>
                  {isSelected && <Check className="w-4 h-4 shrink-0 stroke-[2.5]" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};
