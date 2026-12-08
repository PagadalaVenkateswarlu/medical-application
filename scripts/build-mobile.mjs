import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { assertProductionBuildPolicy } from './production-build-policy.mjs'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const env = { ...loadEnv('production', projectRoot, ''), ...process.env }
assertProductionBuildPolicy(env)

function requireHttpsOrigin(name, value) {
  if (!value) {
    throw new Error(`${name} must be set before building the mobile app.`)
  }

  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${name} must be a valid HTTPS origin.`)
  }

  if (
    url.protocol !== 'https:'
    || url.username
    || url.password
    || url.pathname !== '/'
    || url.search
    || url.hash
    || /^(__REQUIRED_|YOUR_)/i.test(url.hostname)
  ) {
    throw new Error(`${name} must be an HTTPS origin without a path, query, or fragment.`)
  }
}

requireHttpsOrigin('VITE_API_BASE_URL', env.VITE_API_BASE_URL)
requireHttpsOrigin('VITE_PUBLIC_WEB_ORIGIN', env.VITE_PUBLIC_WEB_ORIGIN)

const identityPlatformSettings = [
  env.VITE_IDENTITY_PLATFORM_API_KEY || env.VITE_FIREBASE_API_KEY,
  env.VITE_IDENTITY_PLATFORM_AUTH_DOMAIN || env.VITE_FIREBASE_AUTH_DOMAIN,
  env.VITE_IDENTITY_PLATFORM_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID,
  env.VITE_IDENTITY_PLATFORM_APP_ID || env.VITE_FIREBASE_APP_ID,
]

if (identityPlatformSettings.some((value) => !value || /^(YOUR_|__REQUIRED_)/i.test(value))) {
  throw new Error('All four VITE_IDENTITY_PLATFORM_* settings must be configured for a mobile build.')
}

if (
  !env.VITE_GOOGLE_MAPS_API_KEY
  || /^(__REQUIRED_|YOUR_)/i.test(env.VITE_GOOGLE_MAPS_API_KEY)
  || !env.VITE_GOOGLE_MAPS_MAP_ID
  || /^(__REQUIRED_|YOUR_)/i.test(env.VITE_GOOGLE_MAPS_MAP_ID)
) {
  throw new Error('Configure a restricted VITE_GOOGLE_MAPS_API_KEY and VITE_GOOGLE_MAPS_MAP_ID for a mobile build.')
}

const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const capacitorCli = fileURLToPath(new URL('../node_modules/@capacitor/cli/bin/capacitor', import.meta.url))

execFileSync(process.execPath, [viteCli, 'build'], { cwd: projectRoot, stdio: 'inherit' })
execFileSync(process.execPath, [capacitorCli, 'sync'], { cwd: projectRoot, stdio: 'inherit' })
