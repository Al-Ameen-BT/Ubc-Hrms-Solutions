# UCB-HRMS — Figma-First Mobile Redesign & Developer Handoff Kit

This directory contains the **Design-First** Figma production assets for the **UCB-HRMS Modern Fintech** mobile redesign (Android + iOS, preserving all existing React Native HRMS functionality).

## Generated Figma-Ready Assets
1. **`docs/design/fintech-tokens.tokens.json`** — Primitive & semantic W3C/Tokens Studio variables (`brand.primary.900` `#102B49`, `brand.primary.500` `#246BCE`, `brand.secondary.500` `#42B7AE`, `surface.canvas` `#F3F6FB`, `space-1`..`space-12`, component sizing).
2. **`docs/design/figma/01-brand-and-tokens.svg`** — Page `01 Brand Identity` & `02 Design Tokens` (new UCB-HRMS logo/app-icon concepts, color swatches, spacing & typography scale).
3. **`docs/design/figma/02-ui-components.svg`** — Page `03 UI Components` (Buttons, Inputs, Cards, Tabs, Status Badges, Checkboxes, Switches, Dialogs & Bottom Sheets with all required states).
4. **`docs/design/figma/03-screens-auth-and-home.svg`** — Pages `04 Authentication` & `05 Employee Dashboard` (`AUTH / 01 / Splash` .. `AUTH / 05 / Biometric Lock`, `HOME / 01 / Dashboard`).
5. **`docs/design/figma/04-screens-hrms-and-services.svg`** — Pages `06 HRMS Services` & `07 Secondary Screens` (`HRMS / 01 / Payslips` .. `ACCOUNT / 01 / Profile & Security`).

## How to Import Into Your Figma Workspace
1. Create a new Figma Design file named **`UCB-HRMS — Product Design System`** with pages `00` through `10`.
2. Drag and drop each SVG from `docs/design/figma/` onto its corresponding Figma page — Figma converts every named `<g id="...">` frame, card, input, button, and text node into editable Figma layers.
3. Import `docs/design/fintech-tokens.tokens.json` via **Tokens Studio for Figma** to bind semantic variables across components and frames.
4. Wire the 11 prototype journeys (First launch, Existing user, New login, QR pairing, Attendance, Check-out, Leave, Payslip, Claims, Privacy, Security) on page `08 Interactive Prototype`.
