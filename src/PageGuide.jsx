import { useState } from 'react'

const workspaceTopics = {
  Overview: [
    { title: 'Review store activity', answer: 'Use the summary cards to open the related inventory, sales, orders, or reports section.', keywords: 'dashboard cards metrics' },
    { title: 'Check stock that needs attention', answer: 'Open the stock reminder or choose Out of stock from the navigation to review quantities.', keywords: 'low stock restock' },
  ],
  Inventory: [
    { title: 'Find a medicine', answer: 'Search by medicine name, then use category and sort controls to narrow the inventory list.', keywords: 'search filter category' },
    { title: 'Update medicine information', answer: 'Use the inventory actions to add or edit records. Only publish label information after pharmacist verification against the exact manufacturer insert.', keywords: 'edit medicine label details' },
  ],
  'Out of stock': [
    { title: 'Review medicines to restock', answer: 'This section filters inventory with no stock. Open Inventory to search, sort, or update a medicine record.', keywords: 'restock zero stock' },
  ],
  Sales: [
    { title: 'Record a sale', answer: 'Choose New sale, select current inventory, enter the transaction details, and save to update stock.', keywords: 'transaction customer' },
    { title: 'Staff visibility', answer: 'Sales staff can record permitted sales but cannot view owner-only financial history or customer details.', keywords: 'permissions privacy' },
  ],
  Bills: [
    { title: 'Review or print a bill', answer: 'Use the bill lists and their actions to review saved sales and purchase records.', keywords: 'print receipt invoice' },
    { title: 'Payments', answer: 'Payment instructions are entered manually. The platform does not collect or reconcile payments.', keywords: 'payment upi' },
  ],
  Purchases: [
    { title: 'Record received stock', answer: 'Choose Record a received purchase and enter the items and supplier details to update saved stock.', keywords: 'supplier stock received' },
  ],
  Calendar: [
    { title: 'Browse dated activity', answer: 'Use the calendar controls to move between dates and review saved store activity.', keywords: 'month date appointments' },
  ],
  'Online orders': [
    { title: 'Review a customer request', answer: 'Open a request to check its details and update its status after the pharmacy has reviewed it.', keywords: 'customer order status' },
    { title: 'What an order request means', answer: 'A request does not reserve stock, confirm delivery, or collect payment. Confirm availability and any prescription requirements directly.', keywords: 'stock payment delivery prescription' },
  ],
  'Customer chat': [
    { title: 'Reply to a customer', answer: 'Select a conversation and reply about store information or listed availability. Do not provide diagnosis or treatment advice.', keywords: 'message availability response' },
  ],
  Notifications: [
    { title: 'Open a notification', answer: 'Select a notification to view its details. Use the notification controls to mark items as read.', keywords: 'alerts unread details' },
  ],
  'Customer history': [
    { title: 'Review saved customer records', answer: 'Only access information needed for the store workflow. Medicine-linked identity and contact details are sensitive; do not add diagnoses or unrelated health notes.', keywords: 'privacy contact medicines history' },
  ],
  'Team access': [
    { title: 'Grant staff access', answer: 'Invite a staff member and select only the sections needed for their role. Owners retain access to owner-only store data.', keywords: 'staff permissions invite role' },
  ],
  'New medicines': [
    { title: 'Track incoming medicine notes', answer: 'Use the entry form to record the medicine, date, and receiving details for the store.', keywords: 'date received requested' },
  ],
  Reports: [
    { title: 'Change the report period', answer: 'Use the date-range controls to view 7 days, 1 month, or 12 months. Select chart cards or legend entries to filter the displayed series.', keywords: 'filter range chart sales purchases' },
  ],
  'AI insights': [
    { title: 'Understand store insights', answer: 'Insights summarize operational inventory and sales patterns. They are not medical recommendations and do not determine treatment.', keywords: 'recommendation analytics medicine' },
  ],
  Connections: [
    { title: 'Understand supplier links', answer: 'Supplier links open public searches. They do not verify a supplier, guarantee stock or price, or place an order.', keywords: 'supplier distributor integration' },
  ],
  'Privacy & data': [
    { title: 'Review data controls', answer: 'Review the configured retention and privacy contact settings before handling customer data. Account deletion and statutory retention may require an operations process.', keywords: 'retention export deletion contact' },
  ],
}

const customerTopics = [
  { title: 'Choose a search location', answer: 'Select device location, choose a map point, or enter a city or locality. Coordinates are used for that search and are not saved to your account.', keywords: 'location map area city nearby' },
  { title: 'Check pharmacy listings', answer: 'Search the selected area to see participating pharmacies and reported availability. Confirm current stock and price directly with the pharmacy.', keywords: 'pharmacy store medicine stock price' },
  { title: 'Send a request', answer: 'Sign in, choose one pharmacy, and submit the requested items. A request is not an accepted order and does not arrange payment or delivery.', keywords: 'order request sign in cart' },
  { title: 'Understand order status', answer: 'Open a status button for request details. The pharmacy must confirm availability and review any prescription requirement.', keywords: 'reviewing status details prescription' },
  { title: 'Chat with a pharmacy', answer: 'Use chat for store information or listed availability. Do not enter symptoms, diagnoses, or personal health records.', keywords: 'chat message contact' },
  { title: 'Use optional AI matching', answer: 'AI matching is opt-in and limited to matching a search with public catalog entries or fixed store-support replies. It does not recommend medicines or provide medical advice.', keywords: 'AI privacy matching medicine' },
]

const ignoredSearchTerms = new Set(['a', 'an', 'and', 'can', 'do', 'for', 'how', 'i', 'in', 'is', 'me', 'my', 'of', 'on', 'the', 'to', 'what', 'where', 'with'])

export default function PageGuideDialog({ page, audience = 'workspace', onClose }) {
  const [query, setQuery] = useState('')
  const topics = audience === 'customer'
    ? customerTopics
    : workspaceTopics[page] || [{ title: 'Using this page', answer: 'Use the visible page controls to review the records available to your role. For access questions, contact your store owner.' }]
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter((term) => term && !ignoredSearchTerms.has(term))
  const results = topics.filter((topic) => {
    const searchableText = `${topic.title} ${topic.answer} ${topic.keywords || ''}`.toLocaleLowerCase()
    return !terms.length || terms.some((term) => searchableText.includes(term))
  })

  return <div className="page-guide-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }} onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}>
    <section className="page-guide-dialog" role="dialog" aria-modal="true" aria-labelledby="page-guide-title" aria-describedby="page-guide-description">
      <header className="page-guide-heading">
        <div><span className="page-guide-eyebrow">LOCAL PAGE GUIDE</span><h2 id="page-guide-title">{page}</h2></div>
        <button type="button" className="page-guide-close" onClick={onClose} aria-label="Close page guide">×</button>
      </header>
      <p id="page-guide-description">Search built-in guidance for this page. Your question and page data stay in this browser; this guide does not contact an AI service and does not provide medical advice.</p>
      <label className="page-guide-search">Search page guidance<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} maxLength="120" placeholder="Try status, stock, or permissions" autoFocus /></label>
      <div className="page-guide-results" aria-live="polite">
        {results.map((topic) => <article className="page-guide-topic" key={topic.title}><h3>{topic.title}</h3><p>{topic.answer}</p></article>)}
        {!results.length && <p className="page-guide-empty">No matching built-in guidance. Try a related page term or contact your store owner.</p>}
      </div>
      <p className="page-guide-note">This local guide searches only the instructions shown here; it does not read customer, order, inventory, or account records.</p>
    </section>
  </div>
}
