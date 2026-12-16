import { registerSW } from 'virtual:pwa-register';

const READY_EVENT = 'st1:offline-ready';
let offlineReady = false;
let started = false;

function markOfflineReady(): void {
  if (offlineReady) return;
  offlineReady = true;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(READY_EVENT));
  }
}

export function wasOfflineReady(): boolean {
  return offlineReady;
}

/**
 * Registers the auto-updating service worker in production builds. In dev the
 * module is a no-op from vite-plugin-pwa. Also resolves the "offline ready"
 * flag once the active service worker controls the page.
 */
export function registerServiceWorker(): void {
  if (started || typeof window === 'undefined') return;
  started = true;

  // Service workers only exist in secure HTTP(S) contexts. A standalone HTML
  // opened from file:// or a content:// document keeps working without them.
  const protocol = typeof location !== 'undefined' ? location.protocol : '';
  if (protocol !== 'http:' && protocol !== 'https:') return;
  // The single-file build has no sw.js / manifest next to it, so don't try.
  if ((window as Window & { __ST1_SINGLE_FILE__?: boolean }).__ST1_SINGLE_FILE__) return;

  try {
    registerSW({
      immediate: true,
      onOfflineReady() {
        markOfflineReady();
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        // If a worker was already active (repeat visit), report readiness.
        if (registration.active) markOfflineReady();
        void navigator.serviceWorker?.ready.then(() => {
          if (registration.active || navigator.serviceWorker.controller) markOfflineReady();
        });
      },
    });
  } catch (error) {
    // PWA support is an enhancement — never let registration break the app.
    console.warn('[ST-1] Service worker registration skipped.', error);
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then(() => {
        markOfflineReady();
      })
      .catch(() => undefined);
  }
}

export { READY_EVENT };
