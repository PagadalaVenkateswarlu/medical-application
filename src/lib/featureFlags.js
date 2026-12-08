import { publicApiRequest } from './api'

export async function loadFeatureSettings() {
  const result = await publicApiRequest('/api/features')
  if (
    !result
    || typeof result.features !== 'object'
    || result.features === null
    || typeof result.synthetic_test_mode !== 'boolean'
    || Object.values(result.features).some((enabled) => typeof enabled !== 'boolean')
  ) {
    throw new Error('Feature settings returned an invalid response. Please refresh and try again.')
  }
  return {
    features: result.features,
    syntheticTestMode: result.synthetic_test_mode,
  }
}

export async function loadFeatureFlags() {
  const settings = await loadFeatureSettings()
  return settings.features
}
