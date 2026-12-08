import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const capacitorCli = fileURLToPath(new URL('../node_modules/@capacitor/cli/bin/capacitor', import.meta.url))

const demoEnvironment = {
  ...process.env,
  VITE_DEMO_BUILD: 'true',
  VITE_LOCAL_DEMO_DATA: 'true',
  VITE_DEV_AUTH_BYPASS: 'true',
  VITE_API_BASE_URL: '',
  VITE_PUBLIC_WEB_ORIGIN: '',
  VITE_IDENTITY_PLATFORM_API_KEY: '',
  VITE_IDENTITY_PLATFORM_AUTH_DOMAIN: '',
  VITE_IDENTITY_PLATFORM_PROJECT_ID: '',
  VITE_IDENTITY_PLATFORM_APP_ID: '',
  VITE_GOOGLE_MAPS_API_KEY: '',
  VITE_GOOGLE_MAPS_MAP_ID: '',
}

execFileSync(process.execPath, [viteCli, 'build', '--mode', 'demo'], {
  cwd: projectRoot,
  env: demoEnvironment,
  stdio: 'inherit',
})
execFileSync(process.execPath, [capacitorCli, 'sync'], {
  cwd: projectRoot,
  env: demoEnvironment,
  stdio: 'inherit',
})
