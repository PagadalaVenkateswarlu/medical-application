const localOnlyFlags = [
  'VITE_DEV_AUTH_BYPASS',
  'VITE_DEMO_BUILD',
  'VITE_LOCAL_DEMO_DATA',
]
const enabledValues = new Set(['1', 'true', 'yes', 'on'])

export function assertProductionBuildPolicy(environment) {
  const enabledFlag = localOnlyFlags.find((flag) =>
    enabledValues.has(String(environment[flag] || '').trim().toLocaleLowerCase()))
  if (enabledFlag) {
    throw new Error(`${enabledFlag} must not be enabled in a production build.`)
  }
}
