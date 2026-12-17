// Dev: '/api' is proxied to the local backend by vite.config.ts.
// Production: set VITE_API_URL to the backend's public URL (no trailing slash).
export const API_URL: string = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '')
