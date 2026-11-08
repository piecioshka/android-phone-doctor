/// <reference types="vite/client" />

/** Short id of the commit the app was built from, set at build time. */
declare const __APP_COMMIT__: string;
/** Unix time in seconds of that commit, or 0 when it is unknown. */
declare const __APP_COMMIT_TIMESTAMP__: number;
