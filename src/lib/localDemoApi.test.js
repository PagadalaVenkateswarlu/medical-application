import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { handleLocalDemoRequest } from './localDemoApi.js'

function createMemoryStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

function createMemoryIndexedDB() {
  const stores = new Map()
  return {
    open() {
      const database = {
        objectStoreNames: { contains: (name) => stores.has(name) },
        createObjectStore: (name) => stores.set(name, new Map()),
        close() {},
        transaction(name) {
          const transaction = { oncomplete: null, onerror: null }
          const store = stores.get(name)
          transaction.objectStore = () => ({
            put(value, key) {
              store.set(key, value)
              queueMicrotask(() => transaction.oncomplete?.())
            },
            get(key) {
              const request = { result: undefined, onsuccess: null, onerror: null }
              queueMicrotask(() => {
                request.result = store.get(key)
                request.onsuccess?.()
              })
              return request
            },
            delete(key) {
              store.delete(key)
              queueMicrotask(() => transaction.oncomplete?.())
            },
            clear() {
              store.clear()
              queueMicrotask(() => transaction.oncomplete?.())
            },
          })
          return transaction
        },
      }
      const request = { result: database, onupgradeneeded: null, onsuccess: null, onerror: null }
      queueMicrotask(() => {
        request.onupgradeneeded?.()
        request.onsuccess?.()
      })
      return request
    },
  }
}

beforeEach(() => {
  globalThis.window = {
    location: { origin: 'http://localhost' },
    localStorage: createMemoryStorage(),
    indexedDB: undefined,
  }
})

afterEach(() => {
  delete globalThis.window
})

test('exposes enabled synthetic features without contacting providers', async () => {
  const response = await handleLocalDemoRequest('/api/features', { role: null })

  assert.equal(response.offline_demo, true)
  assert.equal(response.synthetic_test_mode, true)
  assert.equal(response.features.medicine_cabinet, true)
  assert.equal(response.features.medication_reminders, true)
  assert.equal(response.mock_providers, true)
})

test('persists customer orders for the owner and labels all delivery as simulated', async () => {
  const response = await handleLocalDemoRequest('/api/public/orders', {
    method: 'POST',
    role: 'customer',
    body: {
      store_id: 'demo-pharmacy-1',
      customer_name: 'DEMO Customer',
      customer_phone: '0000000000',
      delivery_address: 'Synthetic test address',
      privacy_notice_accepted: true,
      items: [{ medicine_id: 1, quantity: 2 }],
    },
  })
  const ownerOrders = await handleLocalDemoRequest('/api/orders', { role: 'owner' })
  const customerOrders = await handleLocalDemoRequest('/api/customer/orders', { role: 'customer' })

  assert.equal(ownerOrders.length, 1)
  assert.equal(customerOrders[0].id, ownerOrders[0].id)
  assert.equal(ownerOrders[0].mock_delivery_events.find((event) => event.channel === 'sms').status, 'simulated')
  assert.match(response.notification_status, /were not sent/)
})

test('requires photo consent and returns explicitly simulated OCR text', async () => {
  await assert.rejects(
    handleLocalDemoRequest('/api/medicine-cabinet/ocr', { method: 'POST', role: 'customer', body: {} }),
    /consent/,
  )

  await handleLocalDemoRequest('/api/customer/consents', {
    method: 'PUT',
    role: 'customer',
    body: { purpose: 'medicine_cabinet_photo', granted: true },
  })
  const response = await handleLocalDemoRequest('/api/medicine-cabinet/ocr', {
    method: 'POST',
    role: 'customer',
    body: { image_data: 'not processed' },
  })

  assert.equal(response.mock_only, true)
  assert.equal(response.provider, 'local_demo_simulation')
  assert.match(response.text, /image was not processed/)
})

test('stores mock product photos locally and exposes them only for listed products', async () => {
  window.indexedDB = createMemoryIndexedDB()
  const photo = new Blob(['synthetic product photo'], { type: 'image/png' })
  await handleLocalDemoRequest('/api/medicines/1/image', {
    method: 'PUT',
    role: 'owner',
    body: photo,
  })

  const catalog = await handleLocalDemoRequest('/api/public/catalog', {
    method: 'POST',
    body: { query: 'Paracetamol' },
  })
  assert.equal(catalog[0].medicines[0].image_available, true)
  const storedPhoto = await handleLocalDemoRequest('/api/medicines/1/image', {
    role: null,
    responseType: 'blob',
  })
  assert.equal(storedPhoto.size, photo.size)

  await assert.rejects(
    handleLocalDemoRequest('/api/medicines/1/image', {
      method: 'PUT',
      role: 'staff',
      body: photo,
    }),
    /Only the mock store owner/,
  )
  await assert.rejects(
    handleLocalDemoRequest('/api/medicines/1/image', {
      method: 'PUT',
      role: 'owner',
      body: new Blob(['not an image'], { type: 'text/plain' }),
    }),
    /Choose a JPEG, PNG, or WebP/,
  )
  await handleLocalDemoRequest('/api/medicines/1/image', {
    method: 'DELETE',
    role: 'owner',
  })
  const afterRemoval = await handleLocalDemoRequest('/api/public/catalog', {
    method: 'POST',
    body: { query: 'Paracetamol' },
  })
  assert.equal(afterRemoval[0].medicines[0].image_available, false)

  await handleLocalDemoRequest('/api/medicines/1/image', {
    method: 'PUT',
    role: 'owner',
    body: photo,
  })
  await handleLocalDemoRequest('/api/medicines/1', {
    method: 'PUT',
    role: 'owner',
    body: { public_listed: false },
  })
  await assert.rejects(
    handleLocalDemoRequest('/api/medicines/1/image', { role: null, responseType: 'blob' }),
    /not publicly listed/,
  )
})

test('reset removes locally stored product photos', async () => {
  window.indexedDB = createMemoryIndexedDB()
  await handleLocalDemoRequest('/api/medicines/1/image', {
    method: 'PUT',
    role: 'owner',
    body: new Blob(['synthetic product photo'], { type: 'image/png' }),
  })
  await handleLocalDemoRequest('/api/demo/reset', { method: 'POST', body: {} })

  await assert.rejects(
    handleLocalDemoRequest('/api/medicines/1/image', { role: null, responseType: 'blob' }),
    /No mock product photo is saved/,
  )
})

test('reset clears persisted mock records', async () => {
  await handleLocalDemoRequest('/api/public/orders', {
    method: 'POST',
    role: 'customer',
    body: {
      store_id: 'demo-pharmacy-1',
      privacy_notice_accepted: true,
      items: [{ medicine_id: 1, quantity: 1 }],
    },
  })
  await handleLocalDemoRequest('/api/demo/reset', { method: 'POST', body: {} })

  assert.deepEqual(await handleLocalDemoRequest('/api/orders', { role: 'owner' }), [])
})

test('requires reminder consent and persists local reminder status', async () => {
  await assert.rejects(
    handleLocalDemoRequest('/api/customer/reminders', {
      method: 'POST',
      role: 'customer',
      body: { medicine_name: 'DEMO medicine' },
    }),
    /consent/,
  )

  await handleLocalDemoRequest('/api/customer/consents', {
    method: 'PUT',
    role: 'customer',
    body: { purpose: 'medication_reminders', granted: true },
  })
  const reminder = await handleLocalDemoRequest('/api/customer/reminders', {
    method: 'POST',
    role: 'customer',
    body: { medicine_name: 'DEMO medicine', reminder_time: '09:00' },
  })
  const updated = await handleLocalDemoRequest(`/api/customer/reminders/${reminder.id}/taken`, {
    method: 'POST',
    role: 'customer',
    body: { taken: true },
  })

  assert.equal(updated.taken, true)
  assert.equal(updated.mock_only, true)
})

test('allows bodyless local deletes but rejects unsupported mock routes', async () => {
  const response = await handleLocalDemoRequest('/api/customer/prescription-scans/DEMO-SCAN-1', {
    method: 'DELETE',
    role: 'customer',
  })

  assert.equal(response.deleted, true)
  await assert.rejects(
    handleLocalDemoRequest('/api/unsupported-demo-route', { role: 'customer' }),
    /not implemented in the local mock demo/,
  )
})

test('requires a valid mock bill before confirmation and returns the customer bill shape', async () => {
  const created = await handleLocalDemoRequest('/api/public/orders', {
    method: 'POST',
    role: 'customer',
    body: {
      store_id: 'demo-pharmacy-1',
      privacy_notice_accepted: true,
      items: [{ medicine_id: 1, quantity: 2 }],
    },
  })
  const orderId = created.order_id
  await handleLocalDemoRequest(`/api/orders/${orderId}`, {
    method: 'PATCH',
    role: 'owner',
    body: { status: 'reviewing' },
  })

  await assert.rejects(
    handleLocalDemoRequest(`/api/orders/${orderId}`, {
      method: 'PATCH',
      role: 'owner',
      body: { status: 'confirmed' },
    }),
    /matching final bill lines/,
  )

  const updated = await handleLocalDemoRequest(`/api/orders/${orderId}`, {
    method: 'PATCH',
    role: 'owner',
    body: {
      status: 'confirmed',
      bill_lines: [{ name: 'DEMO ONLY - Paracetamol 500 mg', quantity: 2, unit_price: '3.25' }],
      delivery_fee: '10',
      tax_amount: '0',
      payment_details: 'Demo instruction only',
    },
  })

  assert.equal(updated.bill.total, '16.50')
  assert.equal(updated.bill.items[0].amount, '6.50')
  assert.match(updated.bill.payment_note, /Mock only/)
})

test('stores staff invitations and permission changes locally without sending email', async () => {
  const invitation = await handleLocalDemoRequest('/api/team/invitations', {
    method: 'POST',
    role: 'owner',
    body: { email: 'demo-staff@local.test', permissions: ['inventory'] },
  })

  assert.equal(invitation.mock_only, true)
  assert.equal(invitation.status, 'pending')
  assert.deepEqual(await handleLocalDemoRequest('/api/team/invitations', { role: 'owner' }), [invitation])

  const permissions = await handleLocalDemoRequest(`/api/team/invitations/${invitation.id}/permissions`, {
    method: 'PUT',
    role: 'owner',
    body: { permissions: ['inventory', 'sales'] },
  })
  assert.deepEqual(permissions.permissions, ['inventory', 'sales'])

  await handleLocalDemoRequest(`/api/team/invitations/${invitation.id}`, {
    method: 'DELETE',
    role: 'owner',
  })
  assert.deepEqual(await handleLocalDemoRequest('/api/team/invitations', { role: 'owner' }), [])
})

test('keeps clinic verification submissions and review audit local and explicitly mocked', async () => {
  const submitted = await handleLocalDemoRequest('/api/storefront/verification', {
    method: 'POST',
    role: 'owner',
    body: { legal_name: 'DEMO clinic', registration_number: 'DEMO-REG-1' },
  })
  const application = submitted.application
  assert.equal(application.is_mock, true)
  assert.equal(application.status, 'submitted')

  const review = await handleLocalDemoRequest(`/api/admin/clinic-verifications/${application.store_id}`, {
    method: 'PUT',
    role: 'platform_admin',
    body: { status: 'approved', review_note: 'Synthetic interface test only.' },
  })
  const audit = await handleLocalDemoRequest('/api/admin/clinic-verification-audit?limit=100', {
    role: 'platform_admin',
  })

  assert.equal(review.application.status, 'mock_approved')
  assert.equal(audit.items.length, 1)
  assert.equal(audit.items[0].action, 'mock_approved')
})
