import { identityPlatformAuth } from './identityPlatform'
import { getDevAuthRole, getDevAuthToken } from './devAuth'
import { isLocalDemoBuild } from './localDemoMode'
import { handleLocalDemoRequest } from './localDemoApi'

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')

export async function apiRequest(path, {
  method = 'GET',
  body,
  authenticated = true,
  responseType = 'json',
  signal,
} = {}) {
  const user = identityPlatformAuth?.currentUser
  const devToken = getDevAuthToken()
  if (authenticated && !user && !devToken) throw new Error('Your session expired. Sign in again before continuing.')

  if (isLocalDemoBuild()) {
    return handleLocalDemoRequest(path, { method, body, role: getDevAuthRole(), responseType })
  }

  const token = devToken || (user ? await user.getIdToken() : null)
  const rawBody = typeof Blob !== 'undefined' && body instanceof Blob
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined
        ? {}
        : { 'Content-Type': rawBody ? body.type : 'application/json' }),
    },
    ...(body === undefined ? {} : { body: rawBody ? body : JSON.stringify(body) }),
    signal,
  })

  if (response.status === 204) return null
  const contentType = response.headers.get('content-type') || ''
  if (responseType === 'blob') {
    if (!response.ok) {
      const result = contentType.includes('application/json') ? await response.json() : null
      const detail = typeof result?.detail === 'string' ? result.detail : `Request failed (${response.status}).`
      throw new Error(detail)
    }
    return response.blob()
  }
  const result = contentType.includes('application/json') ? await response.json() : null
  if (!response.ok) {
    if (!result && [502, 503, 504].includes(response.status)) {
      throw new Error(`The store API is unavailable (HTTP ${response.status}). The website could not reach the backend service. Ask your administrator to check the API deployment, pods, and logs, then retry.`)
    }
    const detail = typeof result?.detail === 'string' ? result.detail : `Request failed (${response.status}).`
    throw new Error(detail)
  }
  if (!result) throw new Error('The server returned an invalid response.')
  return result
}

export function publicApiRequest(path, options = {}) {
  return apiRequest(path, { ...options, authenticated: false })
}
