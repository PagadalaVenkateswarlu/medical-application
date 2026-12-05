import { importLibrary, setOptions } from '@googlemaps/js-api-loader'

const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim()
export const googleMapsMapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID?.trim()

let librariesPromise
let loaderOptionsConfigured = false

export function loadGoogleMapsLibraries() {
  if (!apiKey || !googleMapsMapId) {
    return Promise.reject(new Error('Google Maps search is not configured. Use current location or search by city/locality.'))
  }

  if (!librariesPromise) {
    if (!loaderOptionsConfigured) {
      setOptions({ key: apiKey, v: 'weekly' })
      loaderOptionsConfigured = true
    }
    librariesPromise = Promise.all([
      importLibrary('maps'),
      importLibrary('places'),
      importLibrary('marker'),
    ]).then(([maps, places, markers]) => ({
      Map: maps.Map,
      InfoWindow: maps.InfoWindow,
      LatLngBounds: maps.LatLngBounds,
      PlaceAutocompleteElement: places.PlaceAutocompleteElement,
      AdvancedMarkerElement: markers.AdvancedMarkerElement,
    })).catch((error) => {
      librariesPromise = undefined
      throw new Error(`Google Maps could not be loaded: ${error.message}`)
    })
  }

  return librariesPromise
}
