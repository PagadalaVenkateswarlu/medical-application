import { getDevAuthRole } from './devAuth'

export function isLocalDemoBuild() {
  return import.meta.env.VITE_LOCAL_DEMO_DATA === 'true'
    && (import.meta.env.DEV || import.meta.env.VITE_DEMO_BUILD === 'true')
}

export function isLocalDemoMode() {
  const role = getDevAuthRole()
  return isLocalDemoBuild()
    && import.meta.env.VITE_DEV_AUTH_BYPASS === 'true'
    && ['owner', 'staff', 'customer', 'platform_admin'].includes(role)
}
