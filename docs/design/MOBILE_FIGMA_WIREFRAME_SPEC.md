# UCB-HRMS Mobile App — Figma Wireframe Design Kit

## Generated Design Files
- **Figma-Importable Vector Wireframes:** `docs/design/mobile-wireframes.svg` (17 artboards at `390×844` iPhone viewport, `3274×2992` canvas)
- **Design Tokens (W3C / Tokens Studio):** `docs/design/mobile-tokens.tokens.json`

## How to Open in Figma
1. Open **Figma** (Desktop or Web) and create or open a Design File.
2. Drag and drop `docs/design/mobile-wireframes.svg` directly onto the Figma canvas (or use **File → Place image...**).
3. Figma automatically converts every `<g id="...">` screen (`01_Splash_Loading` through `17_Profile_Security`), `TopHeader`, `BottomTabBar`, card, input, button, and text node into **editable Figma frames, vector layers, and text layers**.
4. *(Optional)* Import `docs/design/mobile-tokens.tokens.json` via the **Tokens Studio for Figma** plugin to bind color, spacing, radius, and typography variables.

## Screen Inventory (17 Screens)

### Row 1 — QR-Only Onboarding & Authentication
1. `01_Splash_Loading` — App launch & secure session restore (`App.tsx`)
2. `02_Privacy_Onboarding` — DPDP Terms, Privacy Notice & Age affirmation (`PrivacyOnboarding.tsx`)
3. `03_Auth_QR_Instructions` — 3-step QR-only device linking instructions (`Auth.tsx`)
4. `04_Auth_QR_Scanner_Verify` — Camera QR scanner & 6-character portal approval code (`Auth.tsx`)
5. `05_Biometric_Lock` — Biometric / device PIN unlock gate (`App.tsx` `LockScreen`)

### Row 2 — Primary Bottom-Tab Screens (`Pay · Leave · [Home] · Time · More`)
6. `06_Payslips` — Monthly salary passbook cards + Share Payslip PDF (`Services.tsx`)
7. `07_Leave` — Leave balances, Leave Type chips, request form & history (`Services.tsx`)
8. `08_Home_Dashboard` — Centered highlighted Home tab; warm dynamic greeting with rotating kind messages, Check In / Check Out with kind confirmation modal, Leave Balances & Latest Payslip (`Home.tsx`)
9. `09_Time` — Month switcher, today's check-in/out & monthly time log (`Services.tsx`)
10. `10_More_Menu` — Directory linking to secondary employee services (`Services.tsx`)

### Row 3 — Secondary Services & Profile
11. `11_Notifications` — Leadership notices & read/unread state (`Services.tsx`)
12. `12_Policies` — Bank policy reader & acknowledgement checkbox (`Services.tsx`)
13. `13_Calendar` — Monthly calendar grid with Holiday (`H`), Leave (`L`), and Attendance (`●`) markers (`Services.tsx`)
14. `14_Workplace` — Head Office leadership & department directory (`Services.tsx`)
15. `15_Claims` — Reimbursement claim form, receipt upload & status history (`Services.tsx`)
16. `16_Privacy_DPDP` — DPDP consent records & data rights request form (`Services.tsx`)
17. `17_Profile_Security` — Employee details, Biometric App Lock toggle, Change Password & Sign out (`Services.tsx`)
