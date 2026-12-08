const roleKey = 'medicine-dev-auth-role'
const allowedRoles = new Set(['owner', 'staff', 'customer', 'platform_admin'])

export const devAuthEnabled = (import.meta.env.DEV
  && import.meta.env.VITE_DEV_AUTH_BYPASS === 'true')
  || (import.meta.env.VITE_DEMO_BUILD === 'true'
    && import.meta.env.VITE_LOCAL_DEMO_DATA === 'true')

export function getDevAuthRole() {
  if (!devAuthEnabled || typeof window === 'undefined') return null
  const role = window.sessionStorage.getItem(roleKey)
  return allowedRoles.has(role) ? role : null
}

export function getDevAuthUser() {
  const role = getDevAuthRole()
  if (!role) return null

  return {
    uid: role === 'customer' ? 'local-dev-customer' : role === 'platform_admin' ? 'local-dev-platform-admin' : 'local-dev-store-owner',
    email: role === 'owner' ? 'dev-owner@local.test' : role === 'staff' ? 'dev-sales-staff@local.test' : role === 'platform_admin' ? 'dev-platform-admin@local.test' : 'dev-customer@local.test',
    displayName: role === 'customer' ? 'Venkat' : role === 'platform_admin' ? 'Local development platform admin' : undefined,
    emailVerified: true,
    devAuth: true,
    devRole: role,
  }
}

export function getDevAuthToken() {
  const role = getDevAuthRole()
  if (role === 'owner') return 'local-dev-owner-session'
  if (role === 'staff') return 'local-dev-staff-session'
  if (role === 'customer') return 'local-dev-customer-session'
  if (role === 'platform_admin') return 'local-dev-platform-admin-session'
  return null
}

export function startDevAuthSession(role) {
  if (!devAuthEnabled) {
    throw new Error('Synthetic sign-in is disabled outside the explicitly configured local demo.')
  }
  if (!allowedRoles.has(role)) throw new Error('Choose a supported local development role.')
  window.sessionStorage.setItem(roleKey, role)
}

export function clearDevAuthSession() {
  if (typeof window !== 'undefined') window.sessionStorage.removeItem(roleKey)
}

export function isDevAuthUser(user) {
  return user?.devAuth === true
}
