import pkg from "../package.json" with { type: "json" };

/** Single source of truth for the app version: server/package.json (kept in sync with the root package.json at release time). */
export const APP_VERSION: string = pkg.version;
