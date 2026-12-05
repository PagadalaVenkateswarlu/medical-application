const roleKey = 'medicine-dev-auth-role'
const allowedRoles = new Set(['owner', 'staff', 'customer'])

export const devAuthEnabled = import.meta.env.DEV
  && import.meta.env.VITE_DEV_AUTH_BYPASS === 'true'

export function getDevAuthRole() {
  if (!devAuthEnabled || typeof window === 'undefined') return null
  const role = window.sessionStorage.getItem(roleKey)
  return allowedRoles.has(role) ? role : null
}

export function getDevAuthUser() {
  const role = getDevAuthRole()
  if (!role) return null

  return {
    uid: role === 'customer' ? 'local-dev-customer' : 'local-dev-store-owner',
    email: role === 'owner' ? 'dev-owner@local.test' : role === 'staff' ? 'dev-sales-staff@local.test' : 'dev-customer@local.test',
    displayName: role === 'customer' ? 'Riya Sharma' : undefined,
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
  return null
}

export function startDevAuthSession(role) {
  if (!devAuthEnabled) {
    throw new Error('Development sign-in is disabled. Enable it only in the local Vite development server.')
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
