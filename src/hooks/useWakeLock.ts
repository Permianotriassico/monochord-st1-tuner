import { useEffect, useState } from 'react';

export interface WakeLockState {
  supported: boolean;
  active: boolean;
  failed: boolean;
}

function wakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

/**
 * Keeps the screen awake while `enabled` is true. The sentinel is released
 * when the page is hidden and re-acquired when it becomes visible again.
 */
export function useWakeLock(enabled: boolean): WakeLockState {
  const [supported] = useState<boolean>(() => wakeLockSupported());
  const [active, setActive] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let cancelled = false;
    let sentinel: WakeLockSentinel | null = null;

    const release = () => {
      const current = sentinel;
      sentinel = null;
      if (!current) return;
      try {
        void current.release().catch(() => undefined);
      } catch {
        /* already released */
      }
    };

    const request = async () => {
      if (cancelled || !enabled || !wakeLockSupported()) return;
      if (document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled || !enabled) {
          void lock.release().catch(() => undefined);
          return;
        }
        sentinel = lock;
        setActive(true);
        setFailed(false);
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null;
          if (!cancelled) setActive(false);
        });
      } catch {
        if (!cancelled) {
          setActive(false);
          setFailed(true);
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        release();
        if (!cancelled) setActive(false);
      } else if (document.visibilityState === 'visible' && enabled) {
        setFailed(false);
        void request();
      }
    };

    if (enabled) {
      setFailed(false);
      void request();
      document.addEventListener('visibilitychange', onVisibilityChange);
    } else {
      release();
      setActive(false);
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      release();
    };
  }, [enabled]);

  return { supported, active, failed };
}
