/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** '1' when the build has google-services.json, so Android can use Firebase (vite.config.ts). */
  readonly VITE_PUSH_ANDROID?: string;
}
