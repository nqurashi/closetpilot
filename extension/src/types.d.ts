// Build-time constants injected by esbuild (scripts/lib/build.mjs).
declare const __CP_WORKER_ORIGIN__: string;
/** Pacing time scale. Always 1 in release builds (the build refuses anything else when it zips); tests only. */
declare const __CP_PACE_SCALE__: number;
/** Test builds only: base URL of the client's local mock API for AI and 2Captcha calls. Always '' in release. */
declare const __CP_API_BASE__: string;
