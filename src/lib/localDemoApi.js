import {
  localDemoFeatures,
  localDemoMedicineCabinet,
  localDemoMedicalReports,
  localDemoPrivacy,
  localDemoPrescriptionScans,
  localDemoPublicCatalog,
  localDemoStorefrontSettings,
  localDemoWorkspace,
} from './localDemoData.js'

const storageKey = 'medicine-application-local-demo-v2'
const photoDatabase = 'medicine-application-local-demo-photos'
const photoStore = 'photos'
const medicineImageStore = 'medicine-images'
const maximumPhotoBytes = 5 * 1024 * 1024

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function createInitialState() {
  const state = {
    workspace: clone(localDemoWorkspace),
    privacy: clone(localDemoPrivacy),
    settings: clone(localDemoStorefrontSettings),
    features: clone(localDemoFeatures),
    cabinet: clone(localDemoMedicineCabinet),
    consents: [
      { purpose: 'medicine_cabinet', granted: true, notice_version: 'demo-v1' },
      { purpose: 'medicine_cabinet_photo', granted: false, notice_version: 'demo-v1' },
      { purpose: 'medication_reminders', granted: false, notice_version: 'demo-v1' },
      { purpose: 'ai_chat', granted: false, notice_version: 'demo-v1' },
      { purpose: 'prescription_scan', granted: false, notice_version: 'demo-v1' },
      { purpose: 'medical_reports', granted: false, notice_version: 'demo-v1' },
      { purpose: 'interaction_checker', granted: false, notice_version: 'demo-v1' },
    ],
    orders: [],
    reminders: [],
    refills: [],
    reports: clone(localDemoMedicalReports),
    prescriptionScans: clone(localDemoPrescriptionScans),
    chats: [],
    verification: null,
    recalls: [
      {
        id: 'DEMO-RECALL-001',
        country_code: 'IN',
        medicine_name: 'DEMO ONLY - Sample recall item',
        batch_number: 'DEMO-BATCH-01',
        recall_reason: 'Synthetic record for interface testing only.',
        source_url: 'https://example.invalid/demo-source',
        is_active: true,
        created_at: '2026-12-07T10:00:00+05:30',
      },
    ],
    recallAudit: [],
    clinicApplications: [],
    clinicAudit: [],
    invitations: [],
    nextId: 100,
  }
  const sampleCabinetItem = state.cabinet[0]
  if (sampleCabinetItem) {
    const date = new Date()
    date.setDate(date.getDate() + 20)
    sampleCabinetItem.expiry_date = date.toISOString().slice(0, 10)
    sampleCabinetItem.expiry_month = `${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`
    sampleCabinetItem.status = 'Expiring soon'
    sampleCabinetItem.expiry_reminder = { window_days: 30, days_remaining: 20 }
    sampleCabinetItem.photo_available = false
    sampleCabinetItem.mock_only = true
  }
  return state
}

function readState() {
  const raw = window.localStorage.getItem(storageKey)
  if (!raw) {
    const state = createInitialState()
    writeState(state)
    return state
  }
  let state
  try {
    state = JSON.parse(raw)
  } catch {
    throw new Error('Local demo data is invalid. Use Reset mock data to start a fresh test.')
  }
  if (!state || typeof state !== 'object' || !Array.isArray(state.orders) || !Array.isArray(state.cabinet)) {
    throw new Error('Local demo data has an unsupported format. Use Reset mock data to start a fresh test.')
  }
  return state
}

function writeState(state) {
  window.localStorage.setItem(storageKey, JSON.stringify(state))
}

function nextId(state) {
  state.nextId += 1
  return state.nextId
}

function listCatalog(state, query = '') {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const stores = clone(localDemoPublicCatalog).map((store) => ({
    ...store,
    medicines: store.medicines.map((medicine) => ({
      ...medicine,
      image_available: Boolean(medicine.image_available),
    })),
  }))
  const ownerStore = stores.find((store) => store.id === 'demo-pharmacy-1')
  if (ownerStore) {
    ownerStore.medicines = (state.workspace.data.medicines || [])
      .filter((medicine) => medicine.public_listed)
      .map((medicine) => ({
        id: medicine.id,
        name: medicine.name,
        generic: medicine.generic || '',
        brand: medicine.brand || '',
        company: medicine.company || '',
        category: medicine.category || 'Other',
        price: Number(medicine.price || 0).toFixed(2),
        available: Number(medicine.stock || 0) > 0,
        prescription_required: Boolean(medicine.prescription_required),
        ai_assisted: false,
        image_available: Boolean(medicine.image_available),
        image_url: null,
        label_information: medicine.label_information || null,
      }))
  }
  return stores.map((store) => ({
    ...store,
    medicines: store.medicines.filter((medicine) => !normalizedQuery
      || `${medicine.name} ${medicine.generic} ${medicine.brand}`.toLocaleLowerCase().includes(normalizedQuery)),
  })).filter((store) => !normalizedQuery || store.medicines.length > 0)
}

function requireDemoConsent(state, purpose) {
  if (!state.consents.some((item) => item.purpose === purpose && item.granted)) {
    throw new Error(`Grant ${purpose} consent in the mock demo before continuing.`)
  }
}

function photoRequestDatabase() {
  if (!window.indexedDB) throw new Error('This browser does not support local mock photo storage.')
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(photoDatabase, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(photoStore)) request.result.createObjectStore(photoStore)
      if (!request.result.objectStoreNames.contains(medicineImageStore)) {
        request.result.createObjectStore(medicineImageStore)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Could not open local mock photo storage.'))
  })
}

async function writePhoto(itemId, file) {
  if (!(file instanceof Blob) || file.size < 1 || file.size > maximumPhotoBytes) {
    throw new Error('Mock pack photos must be non-empty and no larger than 5 MB.')
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP mock pack photo.')
  }
  const database = await photoRequestDatabase()
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(photoStore, 'readwrite')
    transaction.objectStore(photoStore).put(file, String(itemId))
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(new Error('Could not save this mock photo locally.'))
  })
  database.close()
}

async function readPhoto(itemId) {
  const database = await photoRequestDatabase()
  const result = await new Promise((resolve, reject) => {
    const request = database.transaction(photoStore, 'readonly').objectStore(photoStore).get(String(itemId))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Could not read this mock photo locally.'))
  })
  database.close()
  if (!(result instanceof Blob)) throw new Error('No mock photo is saved for this cabinet item.')
  return result
}

async function deletePhoto(itemId) {
  const database = await photoRequestDatabase()
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(photoStore, 'readwrite')
    transaction.objectStore(photoStore).delete(String(itemId))
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(new Error('Could not delete this mock photo.'))
  })
  database.close()
}

async function clearPhotos() {
  if (!window.indexedDB) return
  const database = await photoRequestDatabase()
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(photoStore, 'readwrite')
    transaction.objectStore(photoStore).clear()
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(new Error('Could not reset local mock photos.'))
  })
  database.close()
}

async function writeMedicineImage(medicineId, file) {
  if (!(file instanceof Blob) || file.size < 1 || file.size > maximumPhotoBytes) {
    throw new Error('Mock product photos must be non-empty and no larger than 5 MB.')
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP mock product photo.')
  }
  const database = await photoRequestDatabase()
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(medicineImageStore, 'readwrite')
    transaction.objectStore(medicineImageStore).put(file, String(medicineId))
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(new Error('Could not save this mock product photo locally.'))
  })
  database.close()
}

async function readMedicineImage(medicineId) {
  const database = await photoRequestDatabase()
  const result = await new Promise((resolve, reject) => {
    const request = database.transaction(medicineImageStore, 'readonly')
      .objectStore(medicineImageStore)
      .get(String(medicineId))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Could not read this mock product photo locally.'))
  })
  database.close()
  if (!(result instanceof Blob)) throw new Error('No mock product photo is saved for this medicine.')
  return result
}

async function deleteMedicineImage(medicineId) {
  const database = await photoRequestDatabase()
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(medicineImageStore, 'readwrite')
    transaction.objectStore(medicineImageStore).delete(String(medicineId))
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(new Error('Could not delete this mock product photo.'))
  })
  database.close()
}

async function clearMedicineImages() {
  if (!window.indexedDB) return
  const database = await photoRequestDatabase()
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(medicineImageStore, 'readwrite')
    transaction.objectStore(medicineImageStore).clear()
    transaction.oncomplete = resolve
    transaction.onerror = () => reject(new Error('Could not reset local mock product photos.'))
  })
  database.close()
}

function createOrder(state, body, kind = 'order') {
  if (!body || body.privacy_notice_accepted !== true) {
    throw new Error('Accept the synthetic demo privacy notice before submitting a request.')
  }
  const store = localDemoPublicCatalog.find((item) => item.id === body.store_id)
  if (!store) throw new Error('Choose a pharmacy from the local demo catalog.')
  if (kind === 'order' && (!Array.isArray(body.items) || body.items.length === 0)) {
    throw new Error('Add at least one listed demo medicine before submitting a request.')
  }
  if (kind === 'sourcing' && !String(body.medicine_name || '').trim()) {
    throw new Error('Enter the synthetic medicine name for this sourcing request.')
  }
  const sourcingQuantity = kind === 'sourcing' ? Number(body.quantity) : null
  if (kind === 'sourcing' && (!Number.isInteger(sourcingQuantity) || sourcingQuantity < 1 || sourcingQuantity > 100)) {
    throw new Error('Enter a sourcing quantity from 1 to 100.')
  }
  const items = (body.items || []).map((item) => {
    const quantity = Number(item.quantity)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
      throw new Error('Enter a quantity from 1 to 100 for each demo medicine.')
    }
    const medicine = store.medicines.find((entry) => entry.id === Number(item.medicine_id))
    if (!medicine) throw new Error('The selected demo medicine is no longer listed.')
    return { medicine_id: medicine.id, name: medicine.name, quantity, unit_price: Number(medicine.price) }
  })
  const orderId = nextId(state)
  const createdAt = new Date().toISOString()
  const order = {
    id: orderId,
    customer_name: body.customer_name || 'DEMO Customer',
    customer_phone: body.customer_phone || '0000000000',
    delivery_address: body.delivery_address || 'Synthetic demo address',
    customer_uid: 'local-demo-customer',
    store_id: store.id,
    store_name: store.name,
    region: store.region,
    items,
    sourcing_medicine_name: kind === 'sourcing' ? body.medicine_name : null,
    sourcing_quantity: sourcingQuantity,
    status: 'requested',
    created_at: createdAt,
    bill: null,
    mock_only: true,
    mock_delivery_events: [
      { channel: 'in_app', status: 'simulated', detail: 'Mock request recorded in this browser only.' },
      { channel: 'sms', status: 'simulated', detail: 'No SMS was sent.' },
      { channel: 'push', status: 'simulated', detail: 'No remote or device push was sent.' },
    ],
  }
  state.orders.unshift(order)
  state.workspace.data.online_orders = clone(state.orders)
  state.workspace.data.notifications.unshift({
    id: `DEMO-ORDER-${orderId}`,
    kind: 'order',
    title: `DEMO: New request #${orderId}`,
    detail: 'Synthetic order only. SMS and push delivery were simulated and not sent.',
    page: 'Online orders',
    time: 'DEMO · now',
    read: false,
    _demo_fixture: 'local',
  })
  return order
}

async function responseFor(method, url, body, state, role) {
  const path = url.pathname
  const query = url.searchParams
  if (path === '/api/demo/reset' && method === 'POST') return { reset: true }
  if (path === '/api/features' && method === 'GET') return { features: clone(state.features), synthetic_test_mode: true, offline_demo: true, mock_providers: true }
  if (path === '/api/public/catalog' && method === 'POST') return listCatalog(state, body?.query || '')
  if (path === '/api/public/catalog/nearby' && method === 'POST') return listCatalog(state, body?.query || '')
  if (path === '/api/public/catalog/suggestions' && method === 'POST') {
    const queryText = typeof body?.query === 'string' ? body.query.trim() : ''
    const suggestions = [...new Set(listCatalog(state).flatMap((store) => store.medicines.map((item) => item.name)))]
      .filter((name) => !queryText || name.toLocaleLowerCase().includes(queryText.toLocaleLowerCase()))
      .slice(0, 8)
    return { suggestions, correction: null, offline_demo: true }
  }
  if (path === '/api/workspace' && method === 'GET' && ['owner', 'staff'].includes(role)) return clone(state.workspace)
  if (path === '/api/privacy' && method === 'GET' && role === 'owner') return clone(state.privacy)
  if (path === '/api/privacy' && method === 'PUT' && role === 'owner') {
    state.privacy.settings = { ...state.privacy.settings, ...clone(body) }
    return { saved: true, offline_demo: true }
  }
  if (path === '/api/privacy/export' && method === 'GET' && role === 'owner') return { ...clone(state.workspace), privacy: clone(state.privacy), exported_at: new Date().toISOString(), mock_only: true }
  if (path === '/api/privacy/customer-export' && method === 'POST' && role === 'owner') {
    const name = String(body.name || '').trim().toLocaleLowerCase()
    const phone = String(body.phone || '').trim()
    return clone(state.workspace.data.sales.filter((item) =>
      (!name || String(item.customer || '').toLocaleLowerCase().includes(name))
      && (!phone || String(item.phone || '').includes(phone))))
  }
  if (path === '/api/privacy/customer-erasure' && method === 'POST' && role === 'owner') {
    const name = String(body.name || '').trim().toLocaleLowerCase()
    const phone = String(body.phone || '').trim()
    let recordsAnonymized = 0
    state.workspace.data.sales = state.workspace.data.sales.map((item) => {
      const matches = (!name || String(item.customer || '').toLocaleLowerCase().includes(name))
        && (!phone || String(item.phone || '').includes(phone))
      if (!matches || (!item.customer && !item.phone)) return item
      recordsAnonymized += 1
      return { ...item, customer: null, phone: null }
    })
    return { records_anonymized: recordsAnonymized, mock_only: true }
  }
  const collectionMatch = path.match(/^\/api\/workspace\/([a-z_]+)$/)
  if (collectionMatch && method === 'PUT' && role === 'owner') {
    const collection = collectionMatch[1]
    if (!['medicines', 'sales', 'purchases', 'notes', 'notifications', 'online_orders'].includes(collection) || !Array.isArray(body?.payload)) {
      throw new Error('This workspace collection is not available in the local mock.')
    }
    state.workspace.data[collection] = clone(body.payload)
    if (collection === 'online_orders') state.orders = clone(body.payload)
    return { saved: true, offline_demo: true }
  }
  if (path === '/api/medicines' && method === 'POST' && role === 'owner') {
    const medicine = { ...clone(body), id: nextId(state), mock_only: true }
    state.workspace.data.medicines.unshift(medicine)
    return clone(medicine)
  }
  const medicineImageMatch = path.match(/^\/api\/medicines\/(\d+)\/image$/)
  if (medicineImageMatch) {
    const medicineId = Number(medicineImageMatch[1])
    const medicine = (state.workspace.data.medicines || []).find((item) => item.id === medicineId)
    if (!medicine) throw new Error('The mock inventory item was not found.')
    if (method === 'PUT') {
      if (role !== 'owner') throw new Error('Only the mock store owner can upload product photos.')
      if (!medicine.public_listed) throw new Error('List this medicine before adding its product photo.')
      await writeMedicineImage(medicineId, body)
      medicine.image_available = true
      return clone(medicine)
    }
    if (method === 'GET') {
      if (!medicine.public_listed) throw new Error('This mock product photo is not publicly listed.')
      return readMedicineImage(medicineId)
    }
    if (method === 'DELETE') {
      if (role !== 'owner') throw new Error('Only the mock store owner can remove product photos.')
      await deleteMedicineImage(medicineId)
      medicine.image_available = false
      return clone(medicine)
    }
  }
  const medicineMatch = path.match(/^\/api\/medicines\/(\d+)$/)
  if (medicineMatch && role === 'owner') {
    const medicineId = Number(medicineMatch[1])
    const index = state.workspace.data.medicines.findIndex((item) => item.id === medicineId)
    if (index < 0) throw new Error('The mock inventory item was not found.')
    if (method === 'PUT') {
      const current = state.workspace.data.medicines[index]
      if (role !== 'owner' && (
        Boolean(body.public_listed) !== Boolean(current.public_listed)
        || Boolean(body.prescription_required) !== Boolean(current.prescription_required)
      )) {
        throw new Error('Only the mock store owner can change public listings or prescription requirements.')
      }
      state.workspace.data.medicines[index] = { ...current, ...clone(body) }
      if (!state.workspace.data.medicines[index].public_listed && current.image_available) {
        await deleteMedicineImage(medicineId)
        state.workspace.data.medicines[index].image_available = false
      }
      return clone(state.workspace.data.medicines[index])
    }
    if (method === 'DELETE') {
      if (role !== 'owner') throw new Error('Only the mock store owner can remove medicines.')
      if (state.workspace.data.medicines[index].image_available) await deleteMedicineImage(medicineId)
      state.workspace.data.medicines.splice(index, 1)
      return { deleted: true, offline_demo: true }
    }
  }
  if (path === '/api/transactions' && method === 'POST' && ['owner', 'staff'].includes(role)) {
    const medicine = state.workspace.data.medicines.find((item) => item.id === Number(body.medicineId))
    if (!medicine) throw new Error('The mock inventory item was not found.')
    const quantity = Number(body.quantity)
    const unitPrice = Number(body.unitPrice)
    const transaction = {
      id: nextId(state),
      reference: `DEMO-${String(body.type).toUpperCase()}-${nextId(state)}`,
      medicineId: medicine.id,
      medicine: medicine.name,
      company: medicine.company || 'DEMO Supplier',
      quantity,
      unitPrice,
      amount: quantity * unitPrice,
      date: new Date().toLocaleString('en-IN'),
      createdAt: new Date().toISOString(),
      payment: 'Mock transaction · no payment collected',
      status: 'Completed',
      mock_only: true,
    }
    const collection = body.type === 'purchase' ? 'purchases' : 'sales'
    state.workspace.data[collection].unshift(transaction)
    medicine.stock = Math.max(0, Number(medicine.stock) + (body.type === 'purchase' ? quantity : -quantity))
    if (body.type === 'sale') medicine.sales = Number(medicine.sales || 0) + quantity
    return { transaction: clone(transaction), medicine: clone(medicine) }
  }
  if (path === '/api/storefront/settings' && method === 'GET' && role === 'owner') return clone(state.settings)
  if (path === '/api/storefront/settings' && method === 'PUT' && role === 'owner') {
    state.settings = { ...state.settings, ...clone(body) }
    return clone(state.settings)
  }
  if (path === '/api/customer/consents' && method === 'GET' && role === 'customer') return clone(state.consents)
  if (path === '/api/customer/consents' && method === 'PUT' && role === 'customer') {
    const existing = state.consents.find((item) => item.purpose === body?.purpose)
    if (existing) Object.assign(existing, clone(body))
    else state.consents.push(clone(body))
    if (body.purpose === 'medicine_cabinet' && body.granted === false) {
      state.cabinet = []
      state.consents = state.consents.map((item) => item.purpose === 'medicine_cabinet_photo' ? { ...item, granted: false } : item)
      await clearPhotos()
    }
    if (body.purpose === 'medicine_cabinet_photo' && body.granted === false) {
      state.cabinet = state.cabinet.map((item) => ({ ...item, photo_available: false }))
      await clearPhotos()
    }
    return { purpose: body.purpose, granted: body.granted, offline_demo: true }
  }
  if (path === '/api/medicine-cabinet/capabilities' && method === 'GET' && role === 'customer') {
    const photoConsent = state.consents.some((item) => item.purpose === 'medicine_cabinet_photo' && item.granted)
    return {
      photo_storage_available: true,
      photo_consent_granted: photoConsent,
      photo_mode: 'local_mock',
      ocr_available: true,
      ocr_mode: 'mock_text',
      expiry_notifications: 'in_app_when_cabinet_is_opened',
      order_notifications: 'mock_simulated',
      sms_available: false,
      push_available: false,
      sms_mode: 'simulated_only',
      push_mode: 'simulated_only',
      offline_demo: true,
    }
  }
  if (path === '/api/medicine-cabinet' && method === 'GET' && role === 'customer') {
    requireDemoConsent(state, 'medicine_cabinet')
    return clone(state.cabinet)
  }
  if (path === '/api/medicine-cabinet' && method === 'POST' && role === 'customer') {
    requireDemoConsent(state, 'medicine_cabinet')
    const id = nextId(state)
    const expiry = new Date(`${body.expiry_date}T23:59:59`)
    const daysRemaining = Math.ceil((expiry.getTime() - Date.now()) / 86_400_000)
    const status = daysRemaining < 0 ? 'Expired' : daysRemaining <= 30 ? 'Expiring soon' : 'OK'
    const item = {
      ...clone(body),
      id,
      expiry_month: body.expiry_date.slice(5, 7) + '/' + body.expiry_date.slice(0, 4),
      status,
      expiry_reminder: daysRemaining >= 0 && daysRemaining <= 30 ? { window_days: 30, days_remaining: daysRemaining } : null,
      photo_available: false,
      safety_check: {
        can_list: false,
        blocking_reasons: [],
        notices: [{ code: 'mock_data', message: 'Synthetic demo record; not a safety assessment.' }],
        disclaimer: "Always follow your doctor's advice before use.",
      },
      mock_only: true,
    }
    state.cabinet.push(item)
    return clone(item)
  }
  const cabinetItemMatch = path.match(/^\/api\/medicine-cabinet\/(\d+)(?:\/(photo))?$/)
  if (cabinetItemMatch && role === 'customer') {
    const itemId = Number(cabinetItemMatch[1])
    const item = state.cabinet.find((entry) => entry.id === itemId)
    if (!item) throw new Error('The mock cabinet item was not found.')
    if (cabinetItemMatch[2] === 'photo') {
      requireDemoConsent(state, 'medicine_cabinet_photo')
      if (method === 'PUT') {
        await writePhoto(itemId, body)
        item.photo_available = true
        return { photo_available: true, offline_demo: true }
      }
      if (method === 'GET') return readPhoto(itemId)
      if (method === 'DELETE') {
        await deletePhoto(itemId)
        item.photo_available = false
        return { deleted: true, offline_demo: true }
      }
    }
    if (method === 'DELETE') {
      state.cabinet = state.cabinet.filter((entry) => entry.id !== itemId)
      await deletePhoto(itemId)
      return { deleted: true, offline_demo: true }
    }
  }
  if (path === '/api/medicine-cabinet/ocr' && method === 'POST' && role === 'customer') {
    requireDemoConsent(state, 'medicine_cabinet_photo')
    return {
      text: 'MOCK OCR SIMULATION — sample label text; the selected image was not processed. Enter and verify medicine details manually.',
      provider: 'local_demo_simulation',
      mock_only: true,
    }
  }
  if (path === '/api/public/orders' && method === 'POST' && role === 'customer') {
    const order = createOrder(state, body)
    return { order_id: order.id, message: `DEMO request #${order.id} recorded locally.`, notification_status: 'mock only; SMS and push were not sent' }
  }
  if (path === '/api/public/sourcing-requests' && method === 'POST' && role === 'customer') {
    const order = createOrder(state, { ...body, privacy_notice_accepted: body?.privacy_notice_accepted ?? body?.privacy_notice }, 'sourcing')
    return { request_id: order.id, message: `DEMO sourcing request #${order.id} recorded locally.`, notification_status: 'mock only; SMS and push were not sent' }
  }
  if (path === '/api/customer/orders' && method === 'GET' && role === 'customer') return clone(state.orders)
  if (path === '/api/customer/activate' && method === 'POST' && role === 'customer') return { active: true, mock_only: true }
  if (path === '/api/orders' && method === 'GET' && ['owner', 'staff'].includes(role)) return clone(state.orders)
  const orderMatch = path.match(/^\/api\/orders\/(\d+)$/)
  if (orderMatch && method === 'PATCH' && role === 'owner') {
    const order = state.orders.find((item) => item.id === Number(orderMatch[1]))
    if (!order) throw new Error('The mock request was not found.')
    const allowedTransitions = {
      requested: ['reviewing', 'declined'],
      reviewing: ['confirmed', 'declined'],
      confirmed: ['completed', 'declined'],
      declined: [],
      completed: [],
    }
    if (!allowedTransitions[order.status]?.includes(body.status)) {
      throw new Error('This mock request status transition is not allowed.')
    }
    if (body.status === 'confirmed') {
      const expectedLines = order.sourcing_medicine_name
        ? [{ name: order.sourcing_medicine_name, quantity: order.sourcing_quantity }]
        : order.items.map((item) => ({ name: item.name, quantity: item.quantity }))
      if (!Array.isArray(body.bill_lines) || body.bill_lines.length !== expectedLines.length
        || body.bill_lines.some((line, index) => line.name !== expectedLines[index].name
          || Number(line.quantity) !== Number(expectedLines[index].quantity))
        || !String(body.payment_details || '').trim()) {
        throw new Error('Add matching final bill lines and payment instructions before confirming the mock request.')
      }
      const lines = body.bill_lines.map((line) => {
        const unitPrice = Number(line.unit_price)
        const quantity = Number(line.quantity)
        if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(quantity) || quantity <= 0) {
          throw new Error('Enter valid non-negative mock bill prices and quantities.')
        }
        return {
          name: line.name,
          quantity,
          unit_price: unitPrice.toFixed(2),
          amount: (unitPrice * quantity).toFixed(2),
        }
      })
      const subtotal = lines.reduce((sum, line) => sum + Number(line.amount), 0)
      const deliveryFee = Number(body.delivery_fee || 0)
      const taxAmount = Number(body.tax_amount || 0)
      if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || !Number.isFinite(taxAmount) || taxAmount < 0) {
        throw new Error('Enter valid non-negative mock delivery and tax amounts.')
      }
      const total = subtotal + deliveryFee + taxAmount
      if (total <= 0) throw new Error('The mock bill total must be greater than zero.')
      order.bill = {
        issued_at: new Date().toISOString(),
        store: {
          name: state.settings.store_name,
          address: state.settings.store_address || '',
          region: state.settings.region || '',
          postal_code: state.settings.postal_code || '',
          phone: state.settings.contact_phone || '',
          email: state.settings.contact_email || '',
        },
        items: lines,
        subtotal: subtotal.toFixed(2),
        delivery_fee: deliveryFee.toFixed(2),
        tax_amount: taxAmount.toFixed(2),
        total: total.toFixed(2),
        payment_details: String(body.payment_details).trim(),
        payment_note: 'Mock only. No online payment was collected.',
      }
    }
    order.status = body.status
    state.workspace.data.online_orders = clone(state.orders)
    return { ...clone(order), notification_status: 'mock only; no message sent' }
  }
  const orderSupplementMatch = path.match(/^\/api\/orders\/(\d+)\/(screenshot|prescription|prescription-audit)$/)
  if (orderSupplementMatch && method === 'GET' && ['owner', 'staff'].includes(role)) {
    const order = state.orders.find((item) => item.id === Number(orderSupplementMatch[1]))
    if (!order) throw new Error('The mock request was not found.')
    if (orderSupplementMatch[2] === 'prescription-audit') return []
    return orderSupplementMatch[2] === 'screenshot'
      ? { screenshot_data: null, mock_only: true }
      : { image_data: null, mock_only: true }
  }
  const prescriptionItemsMatch = path.match(/^\/api\/orders\/(\d+)\/prescription-items$/)
  if (prescriptionItemsMatch && method === 'PUT' && role === 'owner') {
    const order = state.orders.find((item) => item.id === Number(prescriptionItemsMatch[1]))
    if (!order) throw new Error('The mock prescription request was not found.')
    order.items = clone(body.items || [])
    return { updated: true, mock_only: true }
  }
  if (path === '/api/customer/reminders' && method === 'GET' && role === 'customer') return { reminders: clone(state.reminders) }
  if (path === '/api/customer/refills' && method === 'GET' && role === 'customer') return { refills: clone(state.refills) }
  if (path === '/api/customer/reminders' && method === 'POST' && role === 'customer') {
    requireDemoConsent(state, 'medication_reminders')
    const reminder = { id: nextId(state), ...clone(body), created_at: new Date().toISOString(), taken: false, mock_only: true }
    state.reminders.unshift(reminder)
    return clone(reminder)
  }
  const reminderTakenMatch = path.match(/^\/api\/customer\/reminders\/(\d+)\/taken$/)
  if (reminderTakenMatch && method === 'POST' && role === 'customer') {
    const reminder = state.reminders.find((item) => item.id === Number(reminderTakenMatch[1]))
    if (!reminder) throw new Error('The mock reminder was not found.')
    reminder.taken = body.taken === true
    reminder.last_taken_at = new Date().toISOString()
    return clone(reminder)
  }
  if (path === '/api/medical-reports' && method === 'GET' && role === 'customer') return clone(state.reports)
  if (path === '/api/medical-reports/capture' && method === 'POST' && role === 'customer') {
    requireDemoConsent(state, 'medical_reports')
    return {
      report_id: 'DEMO-REPORT-PREVIEW',
      mock_only: true,
      report_type: 'Synthetic sample',
      report_date: new Date().toISOString().slice(0, 10),
      lab_name: 'DEMO laboratory',
      patient_name: 'DEMO patient',
      sections: [{ name: 'Synthetic panel', tests: [{ name: 'Sample field', value: 'Fixture only', unit: '', reference_range: 'Not a clinical range', confidence: 1 }] }],
    }
  }
  if (path === '/api/medical-reports/confirm' && method === 'POST' && role === 'customer') {
    requireDemoConsent(state, 'medical_reports')
    const id = `DEMO-REPORT-${nextId(state)}`
    const report = clone(body)
    delete report.file_data
    state.reports.unshift({ id, report_id: id, ...report, mock_only: true, saved_at: new Date().toISOString(), status: 'Mock only' })
    return { report_id: id, mock_only: true }
  }
  if (path === '/api/symptom-check/config' && method === 'GET') {
    return {
      questions: [
        { id: 'demo-1', prompt: 'Mock question 1 of 5', options: ['Option A', 'Option B'] },
        { id: 'demo-2', prompt: 'Mock question 2 of 5', options: ['Option A', 'Option B'] },
        { id: 'demo-3', prompt: 'Mock question 3 of 5', options: ['Option A', 'Option B'] },
        { id: 'demo-4', prompt: 'Mock question 4 of 5', options: ['Option A', 'Option B'] },
        { id: 'demo-5', prompt: 'Mock question 5 of 5', options: ['Option A', 'Option B'] },
      ],
      mock_only: true,
    }
  }
  if (path === '/api/symptom-check' && method === 'POST') {
    return { outcome: 'mock_only', reply: 'This demo does not assess symptoms or provide medical advice. Contact a licensed healthcare professional.', emergency_stop: false, mock_only: true }
  }
  if (path === '/api/interaction-check' && method === 'POST') {
    requireDemoConsent(state, 'interaction_checker')
    return {
      status: 'unavailable',
      message: 'No interaction database is connected in this mock demo. Ask a pharmacist.',
      pairs: [{ left: 'DEMO item A', right: 'DEMO item B', status: 'not assessed', message: 'Mock result only; no interaction assessment was performed.' }],
      mock_only: true,
    }
  }
  if (path === '/api/customer/ai-history' && method === 'GET' && role === 'customer') return []
  if (path === '/api/ai/scan-prescription' && method === 'POST' && role === 'customer') {
    requireDemoConsent(state, 'prescription_scan')
    const scan = {
      scan_id: `DEMO-SCAN-${nextId(state)}`,
      order_id: 0,
      store_id: body.store_id,
      status: 'pending_review',
      extracted_medicines: [],
      stock_flags: [],
      allergy_flags: [],
      mock_only: true,
      image_stored: false,
      created_at: new Date().toISOString(),
    }
    state.prescriptionScans.unshift(scan)
    return clone(scan)
  }
  const customerScanMatch = path.match(/^\/api\/customer\/prescription-scans\/([^/]+)$/)
  if (customerScanMatch && method === 'DELETE' && role === 'customer') {
    state.prescriptionScans = state.prescriptionScans.filter((item) => item.scan_id !== decodeURIComponent(customerScanMatch[1]))
    return { deleted: true, mock_only: true }
  }
  if (path === '/api/ai/chat' && method === 'POST' && role === 'customer') {
    requireDemoConsent(state, 'ai_chat')
    return { reply: 'Mock mode: search the exact listed product and confirm details with the pharmacy. This is not medical advice.', why: 'No AI provider was contacted.', products: [], emergency_stop: false, mock_only: true }
  }
  if (path === '/api/customer/chat' && method === 'POST' && role === 'customer') {
    const threadId = body.thread_id || `DEMO-THREAD-${nextId(state)}`
    const sent = { id: `DEMO-MESSAGE-${nextId(state)}`, thread_id: threadId, store_id: body.store_id, sender: 'customer', body: body.body, created_at: new Date().toISOString() }
    const reply = { id: `DEMO-MESSAGE-${nextId(state)}`, thread_id: threadId, store_id: body.store_id, sender: 'store', body: 'DEMO reply: the pharmacy will confirm current details. This is synthetic and not a real message.', created_at: new Date().toISOString() }
    state.chats.push(sent, reply)
    return { ...sent, thread_id: threadId, bot_message: reply, mock_only: true }
  }
  if (path === '/api/customer/chat' && method === 'GET' && role === 'customer') {
    const storeId = query.get('store_id')
    return clone(state.chats.filter((item) => item.store_id === storeId))
  }
  const storeChatReplyMatch = path.match(/^\/api\/storefront\/chat\/([^/]+)$/)
  if (storeChatReplyMatch && method === 'POST' && role === 'owner') {
    const threadId = decodeURIComponent(storeChatReplyMatch[1])
    const reply = { id: `DEMO-MESSAGE-${nextId(state)}`, thread_id: threadId, sender: 'store', body: body.body, created_at: new Date().toISOString(), mock_only: true }
    state.chats.push(reply)
    return { sent: true, mock_only: true }
  }
  if (path === '/api/storefront/chat' && method === 'GET' && role === 'owner') {
    const messages = clone(state.chats)
    return messages.length ? [{ thread_id: messages[0].thread_id, customer_email: 'demo-customer@local.test', customer_name: 'DEMO Customer', messages }] : []
  }
  if (path === '/api/agent/runs' && method === 'POST') return { run_id: `DEMO-RUN-${nextId(state)}`, status: 'mock_complete', steps: [], mock_only: true }
  if (path === '/api/agent/workflows' && method === 'GET') return { workflows: [], mock_only: true }
  if (path === '/api/agent/workflows' && method === 'POST') return { workflow_id: `DEMO-WORKFLOW-${nextId(state)}`, status: 'awaiting_approval', actions: [], mock_only: true }
  const workflowApprovalMatch = path.match(/^\/api\/agent\/workflows\/([^/]+)\/approve$/)
  if (workflowApprovalMatch && method === 'POST') return { workflow_id: workflowApprovalMatch[1], status: 'mock_approved', actions: [], mock_only: true }
  if (path === '/api/prescription-reviews' && method === 'GET' && role === 'owner') return clone(state.prescriptionScans)
  const prescriptionReviewMatch = path.match(/^\/api\/prescription-reviews\/([^/]+)$/)
  if (prescriptionReviewMatch && method === 'PATCH' && role === 'owner') {
    const scan = state.prescriptionScans.find((item) => item.scan_id === decodeURIComponent(prescriptionReviewMatch[1]))
    if (!scan) throw new Error('The mock prescription scan was not found.')
    scan.status = `mock_${body.decision}`
    scan.review_note = 'Mock review action only; no prescription was assessed.'
    return clone(scan)
  }
  if (path === '/api/admin/recalls' && method === 'GET' && role === 'platform_admin') return { items: clone(state.recalls), limit: Number(query.get('limit')) || 100, mock_only: true }
  if (path === '/api/admin/recall-audit' && method === 'GET' && role === 'platform_admin') return { items: clone(state.recallAudit), limit: Number(query.get('limit')) || 100, mock_only: true }
  if (path === '/api/admin/recalls' && method === 'POST' && role === 'platform_admin') {
    const item = { id: `DEMO-RECALL-${nextId(state)}`, ...clone(body), is_active: true, created_at: new Date().toISOString(), mock_only: true }
    state.recalls.unshift(item)
    state.recallAudit.unshift({ id: `DEMO-AUDIT-${nextId(state)}`, action: 'mock_recall_created', recall_id: item.id, medicine_name: item.medicine_name, actor_uid: 'local-demo-platform-admin', created_at: new Date().toISOString() })
    return clone(item)
  }
  const recallStatusMatch = path.match(/^\/api\/admin\/recalls\/([^/]+)\/status$/)
  if (recallStatusMatch && method === 'PATCH' && role === 'platform_admin') {
    const recall = state.recalls.find((item) => item.id === decodeURIComponent(recallStatusMatch[1]))
    if (!recall) throw new Error('The mock recall record was not found.')
    if (typeof body.is_active !== 'boolean') throw new Error('Choose whether the mock recall is active.')
    recall.is_active = body.is_active === true
    state.recallAudit.unshift({ id: `DEMO-AUDIT-${nextId(state)}`, action: recall.is_active ? 'mock_recall_activated' : 'mock_recall_deactivated', recall_id: recall.id, medicine_name: recall.medicine_name, actor_uid: 'local-demo-platform-admin', created_at: new Date().toISOString() })
    return clone(recall)
  }
  if (path === '/api/storefront/verification' && method === 'GET' && role === 'owner') return { application: clone(state.verification), is_mock: true, offline_demo: true }
  if (path === '/api/storefront/verification' && method === 'POST' && role === 'owner') {
    const submittedAt = new Date().toISOString()
    state.verification = { ...clone(body), store_id: 'local-demo-store', status: 'submitted', mock_document_ref: `DEMO-DOCUMENT-${nextId(state)}`, created_at: submittedAt, submitted_at: submittedAt, is_mock: true }
    state.clinicApplications = [clone(state.verification), ...state.clinicApplications.filter((item) => item.store_id !== 'local-demo-store')]
    return { application: clone(state.verification), is_mock: true }
  }
  if (path === '/api/admin/clinic-verifications' && method === 'GET' && role === 'platform_admin') {
    const status = query.get('status')
    const items = state.clinicApplications.filter((item) => status === 'all' || !status || item.status === status || item.status === `mock_${status}`)
    return { items: clone(items), limit: Number(query.get('limit')) || 100, is_mock: true }
  }
  if (path === '/api/admin/clinic-verification-audit' && method === 'GET' && role === 'platform_admin') return { items: clone(state.clinicAudit), limit: Number(query.get('limit')) || 100, is_mock: true }
  const clinicReviewMatch = path.match(/^\/api\/admin\/clinic-verifications\/([^/]+)$/)
  if (clinicReviewMatch && method === 'PUT' && role === 'platform_admin') {
    const application = state.clinicApplications.find((item) => item.store_id === decodeURIComponent(clinicReviewMatch[1]))
    if (!application) throw new Error('The mock clinic application was not found.')
    if (!['approved', 'rejected'].includes(body.status)) throw new Error('Choose approved or rejected for the mock review.')
    application.status = `mock_${body.status}`
    application.review_note = body.review_note || null
    state.clinicAudit.unshift({ id: `DEMO-CLINIC-AUDIT-${nextId(state)}`, action: application.status, store_id: application.store_id, actor_uid: 'local-demo-platform-admin', created_at: new Date().toISOString() })
    return { application: clone(application), is_mock: true }
  }
  if (path === '/api/team/invitations' && method === 'GET' && role === 'owner') return clone(state.invitations)
  if (path === '/api/team/invitations' && method === 'POST' && role === 'owner') {
    const email = String(body?.email || '').trim().toLocaleLowerCase()
    const permissions = body?.permissions ?? []
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid mock staff email address.')
    if (!Array.isArray(permissions)
      || permissions.some((permission) => !['inventory', 'sales'].includes(permission))
      || new Set(permissions).size !== permissions.length) {
      throw new Error('Choose valid, unique mock staff permissions.')
    }
    const invitation = {
      id: `DEMO-INVITE-${nextId(state)}`,
      email,
      permissions: clone(permissions),
      status: 'pending',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      mock_only: true,
    }
    state.invitations.unshift(invitation)
    return clone(invitation)
  }
  const permissionsMatch = path.match(/^\/api\/team\/invitations\/([^/]+)\/permissions$/)
  if (permissionsMatch && method === 'PUT' && role === 'owner') {
    const invitation = state.invitations.find((item) => item.id === decodeURIComponent(permissionsMatch[1]))
    if (!invitation) throw new Error('The mock staff invitation was not found.')
    const permissions = body?.permissions
    if (!Array.isArray(permissions)
      || permissions.some((permission) => !['inventory', 'sales'].includes(permission))
      || new Set(permissions).size !== permissions.length) {
      throw new Error('Choose valid, unique mock staff permissions.')
    }
    invitation.permissions = clone(permissions)
    return { permissions: clone(invitation.permissions), mock_only: true }
  }
  const invitationMatch = path.match(/^\/api\/team\/invitations\/([^/]+)$/)
  if (invitationMatch && method === 'DELETE' && role === 'owner') {
    const invitationId = decodeURIComponent(invitationMatch[1])
    if (!state.invitations.some((item) => item.id === invitationId)) {
      throw new Error('The mock staff invitation was not found.')
    }
    state.invitations = state.invitations.filter((item) => item.id !== invitationId)
    return { deleted: true, mock_only: true }
  }
  const staffMatch = path.match(/^\/api\/team\/staff\/([^/]+)$/)
  if (staffMatch && method === 'DELETE' && role === 'owner') {
    const acceptedBy = decodeURIComponent(staffMatch[1])
    if (!state.invitations.some((item) => item.accepted_by === acceptedBy)) {
      throw new Error('The mock staff account was not found.')
    }
    state.invitations = state.invitations.filter((item) => item.accepted_by !== acceptedBy)
    return { deleted: true, mock_only: true }
  }
  throw new Error(`This endpoint is not implemented in the local mock demo: ${method} ${path}`)
}

export async function handleLocalDemoRequest(path, { method = 'GET', body, role, responseType = 'json' } = {}) {
  if (['POST', 'PUT', 'PATCH'].includes(method) && !(typeof Blob !== 'undefined' && body instanceof Blob) && !body) {
    throw new Error('Local mock request is missing its body.')
  }
  const url = new URL(path, window.location.origin)
  if (url.pathname === '/api/demo/reset' && method === 'POST') {
    window.localStorage.removeItem(storageKey)
    await clearPhotos()
    await clearMedicineImages()
    return { reset: true }
  }
  const state = readState()
  const result = await responseFor(method, url, body, state, role)
  if (method !== 'GET') writeState(state)
  if (responseType === 'blob') {
    if (!(result instanceof Blob)) throw new Error('The local mock did not return an image blob.')
    return result
  }
  return result === undefined ? null : clone(result)
}
