export function getAuthContinueUrl(path) {
  const configuredOrigin = import.meta.env.VITE_PUBLIC_WEB_ORIGIN || window.location.origin
  const origin = new URL(configuredOrigin).origin
  const url = new URL(path, origin)

  if (url.origin !== origin) {
    throw new Error('Authentication links must return to the configured website.')
  }

  return url.toString()
}
