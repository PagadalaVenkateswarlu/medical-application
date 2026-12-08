import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { assertProductionBuildPolicy } from './production-build-policy.mjs'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const environment = { ...loadEnv('production', projectRoot, ''), ...process.env }
assertProductionBuildPolicy(environment)

const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const result = spawnSync(process.execPath, [viteCli, 'build', ...process.argv.slice(2)], {
  cwd: projectRoot,
  env: process.env,
  stdio: 'inherit',
})

if (result.error) throw result.error
process.exitCode = result.status ?? 1
