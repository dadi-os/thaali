/// <reference types="vite/client" />

declare const __THAALI_APP_VERSION__: string;

interface Window {
  /** The recovery panel of index.html, which lives outside React so a failed app can still be recovered from. */
  __dadiRecovery?: { show: (reason?: string) => void };
}
