/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ENABLE_UI_FALLBACKS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
