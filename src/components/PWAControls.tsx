import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Share, Smartphone, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const checkOfflineReady = async () => {
      try {
        if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
          setOfflineReady(false);
          return;
        }
        if (typeof caches === 'undefined') {
          setOfflineReady(true);
          return;
        }
        const keys = await caches.keys();
        const hasPrecache = keys.some((k) => k.startsWith('workbox-precache'));
        if (hasPrecache && !import.meta.env.DEV) {
          setOfflineReady(true);
          return;
        }
        if (keys.includes('retrobox-app-shell-v1')) {
          const c = await caches.open('retrobox-app-shell-v1');
          const items = await c.keys();
          if (items.length > 5) {
            setOfflineReady(true);
            return;
          }
        }
        setOfflineReady(hasPrecache);
      } catch {
        setOfflineReady(false);
      }
    };

    void checkOfflineReady();

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const handleSwUpdate = () => {
      void checkOfflineReady();
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('retrobox:sw-warmed', handleSwUpdate);
    navigator.serviceWorker?.addEventListener('controllerchange', handleSwUpdate);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('retrobox:sw-warmed', handleSwUpdate);
      navigator.serviceWorker?.removeEventListener('controllerchange', handleSwUpdate);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isInIframe,
    offlineReady,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

interface PWAInstallButtonProps {
  compact?: boolean;
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false, onInstalled }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const btnCls = compact ? 'gb-ctrl-md' : 'gb-ctrl-lg';

  if (isInIframe) {
    const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';
    const handleCopy = () => {
      if (typeof navigator === 'undefined' || !navigator.clipboard) return;
      void navigator.clipboard
        .writeText(standaloneUrl)
        .then(() => {
          setCopiedUrl(true);
          window.setTimeout(() => setCopiedUrl(false), 2200);
        })
        .catch(() => {});
    };

    return (
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={standaloneUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`${btnCls} bg-white text-[#070A12] hover:bg-white/90 font-bold`}
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          <span>Открыть вне песочницы</span>
        </a>
        <button
          type="button"
          onClick={handleCopy}
          className={`${btnCls} bg-white/[0.08] hover:bg-white/[0.16] text-white`}
        >
          {copiedUrl ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedUrl ? 'Ссылка скопирована' : 'Копировать ссылку'}</span>
        </button>
      </div>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install().then((ok) => {
            if (ok) onInstalled?.();
          });
        }}
        className={`${btnCls} bg-white text-[#070A12] hover:bg-white/90 font-bold`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Установить приложение</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`${btnCls} bg-white text-[#070A12] hover:bg-white/90 font-bold`}
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Установить на iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#03050A]/80 backdrop-blur-xl p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-3xl ps5-glass-strong shadow-2xl p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-display font-bold text-white">
                  Установка на iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="ps5-icon-circle w-8 h-8"
                  aria-label="Закрыть инструкцию"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2 text-xs text-white/75 leading-relaxed">
                <p>
                  1. Нажмите кнопку{' '}
                  <span className="inline-flex items-center gap-1 font-semibold text-white">
                    <Share className="w-3.5 h-3.5" /> Поделиться
                  </span>{' '}
                  в панели Safari.
                </p>
                <p>
                  2. Прокрутите список вниз и выберите <strong>«На экран Домой»</strong>.
                </p>
                <p className="text-white/55">
                  После установки кэшированные игры, сохранения и ядра будут запускаться без интернета.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="ps5-btn-primary w-full h-10 text-xs"
              >
                Понятно
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 md:bottom-5 left-4 z-40 flex items-center gap-2 rounded-full ps5-glass-strong px-4 py-2 text-[11px] font-semibold text-white shadow-xl pointer-events-none"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
      <span>Автономный режим · Работа из кэша</span>
    </div>
  );
};
