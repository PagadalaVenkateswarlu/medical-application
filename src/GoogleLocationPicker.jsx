import { useEffect, useRef, useState } from 'react'
import { googleMapsMapId, loadGoogleMapsLibraries } from './lib/googleMaps'

const defaultMapCenter = { lat: 20.5937, lng: 78.9629 }

function locationPosition(location) {
  return { lat: location.latitude, lng: location.longitude }
}

function pharmacyInfo(store) {
  const medicines = store.medicines.slice(0, 4).map((medicine) => (
    `${medicine.name} · ${medicine.available ? 'Available' : 'Out of stock'} · ₹${medicine.price}`
  ))
  const distance = store.distance_km == null ? '' : ` · ${store.distance_km} km away`
  const content = document.createElement('div')
  content.className = 'storefront-map-info'
  content.textContent = [store.name + distance, ...medicines].join('\n')
  return content
}

export default function GoogleLocationPicker({ selectedLocation, stores, onLocationSelect }) {
  const mapElement = useRef(null)
  const autocompleteElement = useRef(null)
  const selectedMarker = useRef(null)
  const pharmacyMarkers = useRef([])
  const onLocationSelectRef = useRef(onLocationSelect)
  const [mapInstance, setMapInstance] = useState(null)
  const [infoWindow, setInfoWindow] = useState(null)
  const [mapsLibraries, setMapsLibraries] = useState(null)
  const [disposeMap, setDisposeMap] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    onLocationSelectRef.current = onLocationSelect
  }, [onLocationSelect])

  useEffect(() => {
    const lifecycle = { cancelled: false }

    async function initializeMap() {
      try {
        const libraries = await loadGoogleMapsLibraries()
        if (lifecycle.cancelled || !mapElement.current || !autocompleteElement.current) return

        const { Map, InfoWindow, PlaceAutocompleteElement, AdvancedMarkerElement } = libraries
        const googleMap = new Map(mapElement.current, {
          center: defaultMapCenter,
          zoom: 5,
          mapId: googleMapsMapId,
          clickableIcons: false,
          streetViewControl: false,
          fullscreenControl: false,
          mapTypeControl: false,
        })
        const windowInfo = new InfoWindow()
        const locationMarker = new AdvancedMarkerElement({
          map: null,
          title: 'Selected pharmacy search location',
        })
        selectedMarker.current = locationMarker

        const mapClickListener = googleMap.addListener('click', (event) => {
          if (!event.latLng) return
          const latitude = event.latLng.lat()
          const longitude = event.latLng.lng()
          locationMarker.map = googleMap
          locationMarker.position = event.latLng
          onLocationSelectRef.current({
            latitude,
            longitude,
            label: `Map pin · ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
          })
        })

        const autocomplete = new PlaceAutocompleteElement()
        autocomplete.includedRegionCodes = ['in']
        autocomplete.placeholder = 'Search an address, area, or landmark'
        autocomplete.style.display = 'block'
        autocomplete.style.width = '100%'
        const placeSelectListener = async ({ placePrediction }) => {
          try {
            const place = placePrediction.toPlace()
            await place.fetchFields({
              fields: ['formattedAddress', 'location', 'displayName'],
            })
            if (!place.location) throw new Error('Google Maps did not return a location for this place.')

            const position = {
              latitude: place.location.lat(),
              longitude: place.location.lng(),
            }
            const displayName = typeof place.displayName === 'string'
              ? place.displayName
              : place.displayName?.text
            const label = place.formattedAddress || displayName || 'Selected place'
            googleMap.panTo(locationPosition(position))
            googleMap.setZoom(14)
            locationMarker.map = googleMap
            locationMarker.position = locationPosition(position)
            onLocationSelectRef.current({ ...position, label })
            setError('')
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Could not select that place.')
          }
        }
        autocomplete.addEventListener('gmp-select', placeSelectListener)
        autocompleteElement.current.replaceChildren(autocomplete)

        setMapsLibraries(libraries)
        setMapInstance(googleMap)
        setInfoWindow(windowInfo)
        setDisposeMap(() => () => {
          mapClickListener.remove()
          autocomplete.removeEventListener('gmp-select', placeSelectListener)
          windowInfo.close()
          locationMarker.map = null
          pharmacyMarkers.current.forEach((marker) => { marker.map = null })
          pharmacyMarkers.current = []
        })
      } catch (cause) {
        if (!lifecycle.cancelled) {
          setError(cause instanceof Error ? cause.message : 'Google Maps could not be loaded.')
        }
      } finally {
        if (!lifecycle.cancelled) setLoading(false)
      }
    }

    void initializeMap()
    return () => {
      lifecycle.cancelled = true
    }
  }, [])

  useEffect(() => {
    const googleMap = mapInstance
    const marker = selectedMarker.current
    if (!googleMap || !marker) return
    if (!selectedLocation) {
      marker.map = null
      return
    }

    const position = locationPosition(selectedLocation)
    googleMap.panTo(position)
    if (googleMap.getZoom() < 12) googleMap.setZoom(14)
    marker.map = googleMap
    marker.position = position
  }, [mapInstance, selectedLocation])

  useEffect(() => {
    const googleMap = mapInstance
    if (!googleMap || !mapsLibraries || !infoWindow) return

    infoWindow.close()
    pharmacyMarkers.current.forEach((marker) => { marker.map = null })
    pharmacyMarkers.current = stores
      .filter((store) => Number.isFinite(store.latitude) && Number.isFinite(store.longitude))
      .map((store) => {
        const marker = new mapsLibraries.AdvancedMarkerElement({
          map: googleMap,
          position: { lat: store.latitude, lng: store.longitude },
          title: store.name,
          gmpClickable: true,
        })
        marker.addEventListener('gmp-click', () => {
          infoWindow.setContent(pharmacyInfo(store))
          infoWindow.open({ anchor: marker, map: googleMap })
        })
        return marker
      })

    if (pharmacyMarkers.current.length) {
      const bounds = new mapsLibraries.LatLngBounds()
      pharmacyMarkers.current.forEach((marker) => bounds.extend(marker.position))
      if (selectedLocation) bounds.extend(locationPosition(selectedLocation))
      googleMap.fitBounds(bounds, 48)
    }
  }, [infoWindow, mapInstance, mapsLibraries, selectedLocation, stores])

  useEffect(() => {
    return () => disposeMap?.()
  }, [disposeMap])

  return <div className="storefront-map-picker">
    <div className="storefront-map-autocomplete" ref={autocompleteElement} />
    {loading && <p className="storefront-map-status" role="status">Loading Google Maps…</p>}
    {error && <p className="storefront-map-status error" role="alert">{error}</p>}
    <div className="storefront-map-canvas" ref={mapElement} aria-label="Select a location and view nearby pharmacies" />
    <p className="storefront-map-status">
      Search for a place or tap the map to set your location. Pharmacy pins show listed availability and prices.
    </p>
    {!loading && !error && stores.length > 0 && !stores.some((store) => Number.isFinite(store.latitude) && Number.isFinite(store.longitude)) && (
      <p className="storefront-map-status">These pharmacies have not shared map coordinates; use the list below.</p>
    )}
  </div>
}
