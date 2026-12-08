import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const command = process.argv[2]

if (!['dev', 'build'].includes(command)) {
  throw new Error('Choose either the dev or build demo command.')
}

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
const args = command === 'dev'
  ? ['--mode', 'demo', '--host', '0.0.0.0', '--port', '5174', ...process.argv.slice(3)]
  : ['build', '--mode', 'demo', ...process.argv.slice(3)]
const result = spawnSync(process.execPath, [viteCli, ...args], {
  cwd: projectRoot,
  env: demoEnvironment,
  stdio: 'inherit',
})

if (result.error) throw result.error
process.exitCode = result.status ?? 1
