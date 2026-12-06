import { publicApiRequest } from './api'

export async function loadFeatureFlags() {
  const result = await publicApiRequest('/api/features')
  if (
    !result
    || typeof result.features !== 'object'
    || result.features === null
    || Object.values(result.features).some((enabled) => typeof enabled !== 'boolean')
  ) {
    throw new Error('Feature settings returned an invalid response. Please refresh and try again.')
  }
  return result.features
}
