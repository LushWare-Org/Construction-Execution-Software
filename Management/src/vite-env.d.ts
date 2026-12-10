/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional. Empty in development: Vite proxies /api to the gateway. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
