import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConsolePlatformId } from '../emulator/platforms';
import { buildCoverFallbackChain } from '../emulator/runtimeMode';

interface UnifiedCoverArtProps {
  src: string | null | undefined;
  title: string;
  subtitle: string;
  platform?: ConsolePlatformId | 'other';
  className?: string;
}

function resolveVisualPlatform(
  platform: ConsolePlatformId | 'other' | undefined,
  subtitle: string
): ConsolePlatformId | 'other' {
  if (platform && platform !== 'other') return platform;
  const s = (subtitle || '').toLowerCase();
  if (
    /\.(md|bin|gen|smd)(\s|$)/i.test(s) ||
    s.includes('mega drive') ||
    s.includes('genesis') ||
    s.includes('sega md')
  ) {
    return 'md';
  }
  if (
    /\.(sfc|smc|fig|swc)(\s|$)/i.test(s) ||
    s.includes('snes') ||
    s.includes('super nintendo') ||
    s.includes('super famicom')
  ) {
    return 'snes';
  }
  if (/\.(nes|unf|fds|fc)(\s|$)/i.test(s) || s.includes('nes') || s.includes('денди') || s.includes('famicom')) {
    return 'nes';
  }
  if (/\.(sms|gg)(\s|$)/i.test(s) || s.includes('sms') || s.includes('master system')) {
    return 'sms';
  }
  if (/\.gba(\s|$)/i.test(s) || s.includes('gba') || s.includes('advance')) {
    return 'gba';
  }
  if (/\.gbc(\s|$)/i.test(s) || s.includes('gbc') || s.includes('color')) {
    return 'gbc';
  }
  if (/\.gb(\s|$)/i.test(s) || s.includes('game boy')) {
    return 'gb';
  }
  return platform || 'nes';
}

interface CoverFallbackTheme {
  gradient: string;
  glow: string;
  accentBar: string;
  accentText: string;
  stroke: string;
  systemTag: string;
}

function getFallbackTheme(platform: ConsolePlatformId | 'other'): CoverFallbackTheme {
  switch (platform) {
    case 'md':
      return {
        gradient: 'from-[#0D2149] via-[#0E1730] to-[#060912]',
        glow: 'rgba(59, 130, 246, 0.38)',
        accentBar: 'bg-gradient-to-r from-[#3B82F6] to-[#93C5FD]',
        accentText: 'text-[#93C5FD]',
        stroke: '#60A5FA',
        systemTag: 'MEGA DRIVE',
      };
    case 'snes':
      return {
        gradient: 'from-[#2A1748] via-[#19152E] to-[#070711]',
        glow: 'rgba(139, 92, 246, 0.36)',
        accentBar: 'bg-gradient-to-r from-[#8B5CF6] to-[#C4B5FD]',
        accentText: 'text-[#C4B5FD]',
        stroke: '#A78BFA',
        systemTag: 'SNES',
      };
    case 'nes':
      return {
        gradient: 'from-[#3B1322] via-[#1E1320] to-[#08070F]',
        glow: 'rgba(244, 63, 94, 0.38)',
        accentBar: 'bg-gradient-to-r from-[#F43F5E] to-[#FDA4AF]',
        accentText: 'text-[#FDA4AF]',
        stroke: '#FB7185',
        systemTag: 'NES / DENDY',
      };
    case 'sms':
      return {
        gradient: 'from-[#162B4E] via-[#141C30] to-[#060912]',
        glow: 'rgba(56, 189, 248, 0.35)',
        accentBar: 'bg-gradient-to-r from-[#38BDF8] to-[#F43F5E]',
        accentText: 'text-[#BAE6FD]',
        stroke: '#7DD3FC',
        systemTag: 'MASTER SYSTEM',
      };
    case 'gba':
      return {
        gradient: 'from-[#1F2359] via-[#141733] to-[#060812]',
        glow: 'rgba(99, 102, 241, 0.40)',
        accentBar: 'bg-gradient-to-r from-[#6366F1] to-[#A5B4FC]',
        accentText: 'text-[#C7D2FE]',
        stroke: '#818CF8',
        systemTag: 'GBA',
      };
    case 'gbc':
      return {
        gradient: 'from-[#0E383B] via-[#101F25] to-[#060B0F]',
        glow: 'rgba(45, 212, 191, 0.36)',
        accentBar: 'bg-gradient-to-r from-[#14B8A6] to-[#99F6E4]',
        accentText: 'text-[#99F6E4]',
        stroke: '#5EEAD4',
        systemTag: 'GB COLOR',
      };
    default:
      return {
        gradient: 'from-[#12362B] via-[#101F1D] to-[#060B0B]',
        glow: 'rgba(52, 211, 153, 0.34)',
        accentBar: 'bg-gradient-to-r from-[#10B981] to-[#A7F3D0]',
        accentText: 'text-[#A7F3D0]',
        stroke: '#6EE7B7',
        systemTag: 'GAME BOY',
      };
  }
}

const ConsoleEmblem: React.FC<{ platform: ConsolePlatformId | 'other'; color: string }> = ({
  platform,
  color,
}) => {
  if (platform === 'gb' || platform === 'gbc' || platform === 'gba') {
    // Sleek minimal handheld cartridge icon
    return (
      <svg
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className="w-8 h-8 opacity-90 shrink-0"
      >
        <rect x="10" y="7" width="28" height="34" rx="4" stroke={color} strokeWidth="2.2" />
        <rect x="15" y="13" width="18" height="14" rx="2" fill={color} fillOpacity="0.18" stroke={color} strokeWidth="1.6" />
        <path d="M16 34h16" stroke={color} strokeWidth="2" strokeLinecap="round" opacity="0.6" />
        <path d="M29 7v4M33 7v4" stroke={color} strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
      </svg>
    );
  }
  if (platform === 'md' || platform === 'sms') {
    // Classic rounded 16-bit cartridge silhouette
    return (
      <svg
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
        className="w-8 h-8 opacity-90 shrink-0"
      >
        <path
          d="M8 15c0-3.3 2.7-6 6-6h20c3.3 0 6 2.7 6 6v21c0 2.2-1.8 4-4 4H12c-2.2 0-4-1.8-4-4V15Z"
          stroke={color}
          strokeWidth="2.2"
        />
        <rect x="13" y="14" width="22" height="15" rx="2" fill={color} fillOpacity="0.18" stroke={color} strokeWidth="1.6" />
        <path d="M15 35h18" stroke={color} strokeWidth="2" strokeLinecap="round" opacity="0.55" />
      </svg>
    );
  }
  // Classic NES / Dendy / SNES cartridge with ribbed grip
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="w-8 h-8 opacity-90 shrink-0"
    >
      <rect x="9" y="8" width="30" height="32" rx="3.5" stroke={color} strokeWidth="2.2" />
      <rect x="14" y="13" width="20" height="16" rx="1.8" fill={color} fillOpacity="0.18" stroke={color} strokeWidth="1.6" />
      <path d="M12 34h24" stroke={color} strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
      <path d="M12 37h24" stroke={color} strokeWidth="1.8" strokeLinecap="round" opacity="0.3" />
    </svg>
  );
};

const COVER_ATTEMPT_TIMEOUT_MS = 6000;
const COVER_MAX_RETRIES = 2;

export const UnifiedCoverArt: React.FC<UnifiedCoverArtProps> = ({
  src,
  title,
  subtitle,
  platform,
  className = 'relative z-10 w-full h-full object-contain',
}) => {
  const candidates = useMemo(() => {
    const trimmed = (src || '').trim();
    if (!trimmed) return [];
    return buildCoverFallbackChain(trimmed);
  }, [src]);

  const [attemptIdx, setAttemptIdx] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const mainImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setAttemptIdx(0);
    setRetryTick(0);
    setFailed(false);
    setLoaded(false);
  }, [src]);

  const activeSrc = failed ? null : candidates[attemptIdx] || null;

  const advanceAttempt = useCallback(() => {
    if (attemptIdx + 1 < candidates.length) {
      setAttemptIdx(attemptIdx + 1);
      return;
    }
    if (retryTick < COVER_MAX_RETRIES) {
      setRetryTick((tick) => tick + 1);
      return;
    }
    setFailed(true);
  }, [attemptIdx, candidates.length, retryTick]);

  useEffect(() => {
    if (!activeSrc || loaded || failed) return;
    const img = mainImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
      return;
    }
    const timer = window.setTimeout(() => {
      advanceAttempt();
    }, COVER_ATTEMPT_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [activeSrc, attemptIdx, retryTick, loaded, failed, advanceAttempt]);

  if (!activeSrc) {
    const visualPlatform = resolveVisualPlatform(platform, subtitle);
    const theme = getFallbackTheme(visualPlatform);
    const cleanDisplayTitle = (title || subtitle || 'Игра')
      .replace(/\.[a-z0-9]{1,5}$/i, '')
      .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
      .replace(/[_.]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return (
      <div
        className={`w-full h-full bg-gradient-to-br ${theme.gradient} flex flex-col justify-between p-3 sm:p-4 select-none relative overflow-hidden`}
      >
        {/* Soft colored radial light behind emblem */}
        <div
          aria-hidden="true"
          className="absolute -top-6 -right-6 w-28 h-28 rounded-full blur-2xl pointer-events-none"
          style={{ background: theme.glow }}
        />
        {/* Crisp diagonal glass sheen */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.04] to-white/[0.12] pointer-events-none"
        />
        {/* Subtle inset keyline */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/[0.10] pointer-events-none"
        />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <ConsoleEmblem platform={visualPlatform} color={theme.stroke} />
          <div className={`h-1 w-7 rounded-full ${theme.accentBar} opacity-90`} />
        </div>

        <div className="relative z-10 my-auto py-1.5 min-w-0">
          <div className="font-display text-[13px] sm:text-sm font-extrabold text-white leading-[1.2] line-clamp-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
            {cleanDisplayTitle || title}
          </div>
        </div>

        <div
          className={`relative z-10 font-mono text-[9px] sm:text-[10px] font-bold tracking-[0.14em] uppercase ${theme.accentText} truncate`}
        >
          {theme.systemTag}
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-[#05070D] flex items-center justify-center overflow-hidden">
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-white/[0.07] via-white/[0.02] to-transparent animate-pulse"
        />
      )}
      <img
        key={`blur-${activeSrc}-${retryTick}`}
        src={activeSrc}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className={`absolute inset-0 w-full h-full object-cover scale-110 blur-md pointer-events-none select-none transition-opacity duration-300 ${
          loaded ? 'opacity-25' : 'opacity-0'
        }`}
      />
      <img
        key={`main-${activeSrc}-${retryTick}`}
        ref={mainImgRef}
        src={activeSrc}
        alt={`Обложка ${title}`}
        referrerPolicy="no-referrer"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={advanceAttempt}
        className={`${className} transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  );
};
