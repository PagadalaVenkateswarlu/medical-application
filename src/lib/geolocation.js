import { Capacitor } from '@capacitor/core'
import { Geolocation } from '@capacitor/geolocation'

export function getCurrentPosition(options) {
  if (Capacitor.isNativePlatform()) {
    return Geolocation.getCurrentPosition(options)
  }

  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Location access is not supported by this browser.'))
      return
    }

    navigator.geolocation.getCurrentPosition(resolve, reject, options)
  })
}
