// Dev: '/api' is proxied to the local backend by vite.config.ts.
// Production: set VITE_API_URL to the backend's public URL (no trailing slash).
export const API_URL: string = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '')

// Stale-while-revalidate store for GETs; cleared by any write.
const responseCache = new Map<string, unknown>()

export const apiRequest = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`${API_URL}${path}`, init)
  if (init?.method && init.method !== 'GET') responseCache.clear()
  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const body = await response.json()
      if (body && typeof body.detail === 'string') {
        message = body.detail
      }
    } catch {
      message = `Request failed (${response.status})`
    }
    throw new Error(message)
  }
  if (response.status === 204) {
    return undefined as T
  }
  return (await response.json()) as T
}

export const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const jsonPost = (body: unknown): RequestInit => jsonRequest('POST', body)

// Stale-while-revalidate store for GETs: revisiting a period paints instantly
// from memory while a fresh copy is fetched in the background.

export const peekCache = <T,>(path: string): T | undefined => responseCache.get(path) as T | undefined

export const cachedRequest = async <T,>(path: string): Promise<T> => {
  const data = await apiRequest<T>(path)
  responseCache.set(path, data)
  return data
}
