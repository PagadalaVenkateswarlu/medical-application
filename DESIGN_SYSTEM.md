# Design System and Prototype

Status: Approved by product owner, 2026-12-07.

The existing application already uses a calm green/off-white pharmacy palette.
This proposal aligns future customer, care, and operations screens around a
teal-led extension without replacing existing screens in this phase. Branding,
copy, and assets remain original.

## Design tokens

| Token | Value | Use |
|---|---|---|
| Brand primary | `#0F766E` | Primary actions, active navigation, links |
| Brand dark | `#115E59` | Hover/pressed states and high-emphasis text |
| Page background | `#F7F8F6` | Main canvas |
| Surface | `#FFFFFF` | Cards, fields, dialogs |
| Primary text | `#1F2D2A` | Headings and body copy |
| Secondary text | `#4B5D57` | Supporting copy |
| Border | `#C9D6D0` | Card and form boundaries |
| Success | `#17663A` | Verified/completed states with text/icon |
| Warning | `#854D0E` | Review/expiring states with text/icon |
| Error | `#A12622` | Blocked/failed states with text/icon |
| Information | `#1D4ED8` | Neutral informational state |
| Spacing | 4, 8, 12, 16, 24, 32, 40, 48 px | 4-point spacing scale |
| Radius | 8, 12, 16 px | Fields, cards, and large panels |
| Type scale | 12, 14, 16, 20, 24, 32 px | Caption through page title |
| Body font | `Inter, "Noto Sans", "Noto Sans Telugu", system-ui, sans-serif` | Use local/system fonts; no remote font request in prototype |

These are starting tokens, not a contrast certification. Verify foreground and
background combinations against WCAG 2.2 AA in implementation; never rely on
color alone for medicine status, Rx/OTC state, or safety outcomes.

## Component contract

- **Buttons and icon buttons:** minimum 48 by 48 CSS pixels; clear focus,
  disabled, loading, and destructive states; accessible name for icon-only
  actions.
- **Fields and OTP input:** visible persistent labels, clear validation text,
  keyboard and screen-reader grouping, paste support, and no secret in logs.
- **Search and product card:** state selected service area; show exact
  catalogue source and strength; never imply an unverified substitute.
- **Rx/OTC and safety status:** text plus icon/shape; unknown classification is
  not visually styled as safe.
- **Bill summary:** item totals, MRP comparison, fees/taxes, savings, and final
  amount have explicit labels; mock totals are not payable.
- **Order timeline:** status text, time, source, and next action; no fabricated
  live tracking or ETA.
- **Doctor card and slot picker:** label demo providers/availability as mock
  until verified provider data and booking integrations exist.
- **Consent row:** separate purpose, plain-language use, unchecked by default,
  with a concise withdrawal path.
- **AI label:** visible `AI-assisted` disclosure, source citation, confidence
  or handoff state, and “why this is shown” explanation.
- **Bottom sheet, toast, skeleton, empty, error, offline, and
  not-serviceable states:** keyboard-operable, announced where appropriate,
  and provide a safe retry or exit path.

## Accessibility and responsive behavior

- Target WCAG 2.2 AA; verify text contrast at 4.5:1 for normal text and 3:1 for
  large text and controls.
- Support keyboard-only navigation, visible focus, semantic headings/regions,
  screen-reader labels, zoom/reflow, and non-color state cues.
- Respect `prefers-reduced-motion` and `prefers-color-scheme`; keep dark-mode
  colors independently contrast-tested.
- Keep core flows usable at 320 CSS px, with large touch targets and no
  horizontal scrolling except labelled tab/navigation strips.
- Use loading, empty, error, offline, and not-serviceable states on every
  network-backed screen. Avoid fake success when a provider is unavailable.

## Clickable prototype

The standalone [Phase 0 prototype](public/phase0-prototype.html) presents these
10 original, responsive concepts:

1. Phone sign-in and purpose consent.
2. Customer home and location choice.
3. Catalogue and nearby discovery.
4. Product detail and safety status.
5. Prescription upload and pharmacist-review state.
6. One-page cart/checkout summary.
7. Order status timeline.
8. Consult booking.
9. Lab booking and health-record timeline.
10. Pharmacy operations and pharmacist queue.

All data is synthetic and clearly marked `MOCK`. Navigation is local only.
There is no API call, OTP delivery, file upload, prescription submission,
booking, pharmacist approval, payment, or real order creation. This prototype
is a design artifact, not a production feature or medical source.
