import { useEffect, useState } from 'react'
import { publicApiRequest } from './lib/api'
import { isLocalDemoBuild } from './lib/localDemoMode'

export default function MedicineProductImage({
  medicineId,
  name,
  imageUrl,
  imageAvailable = false,
  variant = '',
  showCaption = false,
}) {
  const [localImage, setLocalImage] = useState(null)
  const [failedImageUrl, setFailedImageUrl] = useState('')
  const mockImage = isLocalDemoBuild() && imageAvailable && !imageUrl

  useEffect(() => {
    let active = true
    let objectUrl = ''
    if (!mockImage) return undefined

    publicApiRequest(`/api/medicines/${medicineId}/image`, { responseType: 'blob' })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob)
        if (active) setLocalImage({ medicineId, url: objectUrl, failed: false })
        else URL.revokeObjectURL(objectUrl)
      })
      .catch(() => {
        if (active) setLocalImage({ medicineId, url: '', failed: true })
      })

    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [medicineId, mockImage])

  const currentLocalImage = mockImage && localImage?.medicineId === medicineId ? localImage : null
  const src = imageUrl || currentLocalImage?.url || ''
  const loadFailed = Boolean(currentLocalImage?.failed || (src && failedImageUrl === src))
  const className = `medicine-product-photo${variant ? ` medicine-product-photo-${variant}` : ''}${loadFailed ? ' medicine-product-photo-failed' : ''}`

  return <div className={className}>
    <div className="medicine-product-photo-frame">
      {src && !loadFailed
        ? <img
          src={src}
          alt={`${name} product pack photo supplied by the pharmacy`}
          loading="lazy"
          onError={() => setFailedImageUrl(src)}
        />
        : <span className="medicine-product-photo-placeholder" aria-hidden="true" />}
    </div>
    {showCaption && <span className="medicine-product-photo-caption">
      {src && !loadFailed ? 'Photo supplied by pharmacy' : 'No product photo'}
    </span>}
  </div>
}
