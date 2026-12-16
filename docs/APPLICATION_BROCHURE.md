# SEVA

### *Every year of service, every rupee of pay, rightly recorded.*

**UCB HRMS & Payroll for Kerala Urban Co-operative Banks**

*Seva* means service: the staff's service to the bank, and the service record that decides their pay, leave and promotion.

Application brochure and feature report · Version 0.4.0 · December 2026 · A product of Banihal Technologies

---

## Contents

1. [Overview](#1-overview)
2. [Application highlights](#2-application-highlights)
3. [Customisation: your bank, your rules](#3-customisation-your-bank-your-rules)
4. [Who it serves](#4-who-it-serves)
5. [Core features](#5-core-features)
6. [KSR-based rules and pay scales](#6-ksr-based-rules-and-pay-scales)
7. [Pay calculation rules](#7-pay-calculation-rules)
8. [Leave rules](#8-leave-rules)
9. [Career progression and promotion](#9-career-progression-and-promotion)
10. [Governance, security and privacy](#10-governance-security-and-privacy)
11. [Technology and deployment](#11-technology-and-deployment)
12. [Getting started](#12-getting-started)
13. [What the bank must confirm](#13-what-the-bank-must-confirm)
- [Annexure A: Revised pay scales](#annexure-a-revised-pay-scales)

---

## 1. Overview

UCB HRMS & Payroll brings a bank's establishment, service records, leave, attendance and payroll into one web application. It is designed around the service conditions of Kerala Urban Co-operative Banks and the KSR-style rules they follow.

**The central idea: rules are settings, not program code.** Pay scales, rates, ceilings, leave types and roles are configured for each bank, so a change in a government order or a board decision is usually a settings change.

| Benefit | What it means for the bank |
|---|---|
| One record per employee | Personal, post, pay, leave, loan and service history together |
| Class-wise pay scales | A starting library for Special Grade and Class I to V banks |
| Controlled changes | Prepare and approve steps for money-affecting actions |
| Traceable history | Service Book entries, pay history and audit log |
| Bank isolation | Each bank sees only its own data, behind its own branded sign-in page |

## 2. Application highlights

| | Highlight | What you get |
|---|---|---|
| 📘 | **Digital Service Book** | Career path, leave pattern, promotion history and next eligibility on one screen |
| 💰 | **Rule-driven payroll** | DA, HRA, PF, welfare fund, GSLI, tax and loan recoveries in one monthly run |
| 📊 | **Six bank classes ready** | Starting pay scales for Special Grade and Class I to V |
| ⚙️ | **Built to be customised** | Each bank sets its own rates, leave types, allowances, roles and branding |
| 🔁 | **DA arrears** | Month-by-month calculation and instalment payment |
| 🗓️ | **Leave and attendance** | Balances, approvals, holidays, geofenced check-in and biometric devices |
| 📈 | **Promotion tracking** | 8, 16, 23 and 28 year Peon cycle with eligibility shown |
| 📱 | **Employee self-service** | Web portal and Android/iOS app for payslips, leave and claims |
| 🔒 | **Secure by design** | Bank-wise isolation, role permissions, two-factor sign-in and audit log |
| 📥 | **Easy migration** | Excel import with preview and validation |

## 3. Customisation: your bank, your rules

> ⭐ **No two co-operative banks work exactly alike. SEVA lets each bank set its own rules without changing the software.**

### 3.1 What you can customise

| Area | What can be changed | Who changes it |
|---|---|---|
| **DA rules** | DA percentage, constant-DA Basic limit, leave deduction on or off, paid percentage of each leave type | Bank |
| **DA per employee** | Percentage, fixed amount or both | Bank |
| **HRA, CCA, conveyance** | Percentage or fixed amount, maximum, per-employee opt-out | Bank |
| **Provident Fund** | Rates, Basic or Basic + DA, wage ceilings, EPS split, per-employee applicability | Bank |
| **Welfare fund, GSLI, professional tax** | Amounts, slabs, cut-off date and deduction months | Bank |
| **Allowances and deductions** | The bank's own items, applied by post | Bank |
| **Loans** | Overdraft salary slabs, Festival Advance period, vehicle loan options | Bank |
| **Pay scales** | Scale expressions, stages, revisions and payable days | Bank |
| **Leave** | Leave types, entitlement, carry forward, paid percentage, weekly off, sandwich rule, leave year | Bank |
| **Holidays** | The bank's holiday calendar | Bank |
| **Roles and access** | Custom roles, permissions and branch or department scope | Bank |
| **Approvals** | Leave routing and separation of duties for transfers | Bank |
| **Employee fields** | Which details are mandatory | Bank |
| **Retirement and financial year** | Retirement age, calendar or financial year | Bank |
| **Branding** | Logo, favicon and the bank's own email server | Bank |
| **Web address** | Bank sign-in page on its own domain | Platform administrator |
| **Posts and promotion cycles** | Posts, cadres and promotion years | Platform administrator |
| **Modules** | Turning features on or off for a bank | Platform administrator |

### 3.2 Safeguards on changes

- Once a bank has adopted a published rule catalogue, or uses permission-based access control, payroll setting changes are submitted as proposals for approval.
- A pay stage already used in an employee's record cannot be rewritten; a new pay revision is made instead.
- Customisation is limited to the settings listed here. A rule outside them needs a software change.

## 4. Who it serves

| User | Typical work |
|---|---|
| Platform Super Admin | Onboard banks, manage licences, publish bank-class rule catalogues |
| Organisation Admin | Users, roles, settings, branding, approval options |
| HR Admin / HR Officer | Employees, posts, service records, leave, transfers, promotions |
| Accounts / Payroll Officer | Payroll preparation, deductions, loans, arrears, reports |
| Approving Authority | Approve payroll, promotions, transfers and financial changes |
| Department Head | Department-level views and approvals |
| Employee | Payslips, service book, leave, attendance, claims, privacy requests |

Roles can be tailored per bank, with access limited to the employee, a department, selected branches or the whole organisation.

## 5. Core features

### 5.1 Organisation and workforce
- Head office, branches, departments, positions and an organisation explorer.
- Posts and cadres linked to their pay scales.
- Employee directory and guided onboarding.
- Bulk import from Excel for structure, employees, users, loans and deductions, with preview and validation before anything is saved.
- Employee documents, bank accounts and master information.
- Transfers between branches and posts, with approval.

### 5.2 Service Book
- **Career path:** starting position to current position, with dates.
- **Leave view:** monthly pattern of leave taken, balances, pending requests and upcoming leave.
- **Promotion record:** from and to position, pay change, board resolution and eligibility for the next position.
- Dated service entries, visible to HR and to the employee.

### 5.3 Time, attendance and leave
- Attendance and loss-of-pay entry.
- Web and mobile check-in and check-out, with geofenced branches.
- Biometric device integration by push (ZKTeco, eSSL, Mantra, Hikvision, Matrix and generic devices).
- Holiday calendar, leave applications, approvals and balances.

### 5.4 Payroll
- Monthly payroll: prepare, approve or reject, mark paid.
- Payslips on screen, as PDF and by email.
- Allowances and deductions defined by the bank, applicable by post.
- Loans and recoveries: Festival Advance, Overdraft, Recurring Deposit, LIC, Housing Loan and Vehicle Loan.
- Income-tax (TDS) estimate under the old or new regime.

### 5.5 DA revisions and arrears
- DA revision register that moves from draft to approved, active and closed.
- Arrears worked out month by month on the Basic Pay that applied in each month.
- Payment in one shot or instalments, with a receipt and a Service Book entry.
- Arrears are kept separate from the monthly salary.

### 5.6 Year-end and reports
- Year-end closing on a calendar or financial year, blocking new runs for a closed year.
- Salary and deductions register, loan portfolio and insurance reports, with Excel and CSV export.

### 5.7 Employee self-service and mobile app
- Payslips, leave, calendar, attendance, reimbursement claims, policies, workplace directory and account security.
- Android and iOS app for employees, linked by scanning a short-lived QR code from the web portal. Store release needs app signing and device testing.

### 5.8 Compliance and staff development
- DPDP Act tools: notices and acknowledgements, consent records, data-subject requests, incidents, processors and retention proposals.
- Security awareness training and examination compliance with certificates.
- Policy publication and acknowledgement.
- Government Order register and KSR rule register.

## 6. KSR-based rules and pay scales

### 6.1 Rule registers and catalogue
- **GO Register** records government orders with their numbers, dates and documents.
- **KSR Rules** records clauses by part, chapter and rule number, with effective dates and a *verified* flag.
- **Bank-class rule catalogue:** the platform publishes a numbered revision per bank class, tied to its government order. Published revisions cannot be edited; a later order creates a successor. A bank adopts a revision through a proposal and approval.

The rule registers are the documentary reference. The calculations are driven by the settings and scales described below; recording a clause does not by itself change pay.

### 6.2 Pay scale structure
A scale is written in the usual Kerala form:

`14930-410/2-15750-460/5-18050`

It reads: start at ₹14,930; add ₹410 twice to reach ₹15,750; then add ₹460 five times to reach ₹18,050. The application expands this into individual stages and rejects an expression whose figures do not add up.

The library holds pre-revised and revised scales for six bank classes and for part-time contingent staff. It is a **starting library**: the source annexure gives no government order date, so the bank must verify figures and effective dates.

### 6.3 Revised scales at a glance (₹, minimum to maximum)

| Post | Special Grade | Class I | Class II | Class III | Class IV | Class V |
|---|---|---|---|---|---|---|
| Peon / Watchman | 14,930–38,650 | 13,340–34,250 | 12,980–32,650 | 12,620–31,170 | 12,180–29,750 | 11,900–28,430 |
| Attendar / Driver / Record Keeper | 15,340–40,570 | 14,930–38,650 | 14,110–36,010 | 12,980–33,300 | — | — |
| Junior Clerk / Cashier | 17,590–43,450 | 16,210–43,450 | 15,750–42,490 | 14,520–36,340 | 14,520–35,580 | 14,110–34,820 |
| Senior Clerk / Junior Accountant | 19,580–48,750 | 18,560–46,630 | 18,050–45,570 | 16,210–41,150 | 16,210–41,150 | 15,340–38,720 |
| Senior Accountant / Head Clerk | 24,730–68,810 | 23,450–60,850 | 19,580–51,070 | 18,050–42,870 | 18,050–43,730 | 15,750–41,150 |
| System Administrator | 24,730–68,810 | 23,450–60,850 | 19,580–51,070 | 20,090–48,180 | — | — |
| Branch Manager | 26,650–70,170 | 24,090–67,450 | 22,310–57,070 | 22,310–57,070 | 19,070–45,450 | 19,070–45,450 |
| Assistant General Manager | 27,370–75,850 | 26,650–71,530 | 23,450–60,850 | 22,840–52,880 | — | — |
| General Manager | 31,050–86,450 | 28,810–78,810 | 27,370–75,850 | 24,010–56,820 | 20,090–49,090 | 20,090–49,090 |

Part-time contingent staff (all classes): ₹7,460–24,730. A dash means the source annexure lists no such post for that class.

## 7. Pay calculation rules

Figures shown as *default* are starting values that each bank can change.

### 7.1 Earnings

| Component | Rule |
|---|---|
| Basic Pay | The employee's stage in the pay scale |
| Dearness Allowance | Percentage of Basic, a fixed amount, or both, per employee |
| HRA | Percentage of Basic or a fixed amount, with an optional maximum (default 10%) |
| City Compensatory and Conveyance | Fixed amounts, optional per employee |
| Risk and other allowances | Per employee, plus bank-defined allowances |
| Medical Allowance | Once a year (default ₹4,000, December) |
| Bonus | Once a year (default April): 20% of Basic in a profit year, 8.33% in a loss year |

Money is calculated in paise and rounded to the nearest whole rupee, with 50 paise rounding up.

### 7.2 Statutory and other deductions

| Deduction | Rule |
|---|---|
| Provident Fund | Default 12% employee and 12% employer, on Basic or Basic + DA |
| PF ceilings and pension split | Optional wage ceilings; employer share can be split into EPS and EPF |
| Voluntary PF | Per-employee percentage |
| Welfare Fund | Flat or slab on Basic + DA. Default slab: above ₹10,000, employee ₹300 and employer ₹250; otherwise ₹250 and ₹200 |
| GSLI | Flat amount (default ₹20) for staff who joined before the cut-off (default 1 September 2014), or who opt in |
| Professional Tax | Amount per employee, monthly or half-yearly |
| Income Tax | Monthly share of the estimated annual tax |

The tax figure is an estimate using FY 2025-26 slabs. It does not replace the employee's return and does not model surcharge, marginal relief or old-regime HRA exemption.

### 7.3 DA protection and leave deductions

A bank can set a Basic Pay limit at or below which DA stays constant even when leave or loss of pay reduces Basic. Above it, DA follows the Basic actually paid. The bank can also choose to deduct Basic for approved leave that is not fully paid, using the paid percentage of each leave type. Both are **off until the bank sets them**.

Illustration: Basic ₹16,210, DA 50%, two days deducted.

| Setting | Basic paid | DA paid |
|---|---|---|
| No limit | ₹15,164 | ₹7,582 |
| Limit ₹18,740 | ₹15,164 | ₹8,105 |

### 7.4 Loans, advances and retirement
- Overdraft offer of (Basic + DA) × 15 by default, or by the bank's own salary slabs; repayment over 84 months by default.
- Festival Advance recovered over 10 months by default.
- Retirement date is calculated from date of birth (default age 58).

## 8. Leave rules

The following KSR-style starting set can be loaded and then adjusted.

| Leave type | Entitlement | Carry forward | Pay |
|---|---|---|---|
| Casual Leave | 20 days a year | No, lapses at year end | Full |
| Earned Leave | 30 days a year (2.5 a month) | Yes, up to 300 days | Full |
| Half Pay Leave | 20 days a year, credited monthly | Yes | Half |
| Maternity Leave | 180 days | No | Full |
| Special Casual Leave | As approved | No balance | Full |

- **Holiday and weekly-off counting:** by default Casual Leave and Loss of Pay exclude holidays and weekly offs, while other leave types count them (sandwich rule).
- **Weekly off:** Sunday only, Saturday and Sunday, or second and fourth Saturday with Sunday.
- **Leave year:** calendar (default) or financial.

The paid percentages take effect on salary only when leave deduction is switched on (section 7.3).

## 9. Career progression and promotion

- **Peon promotion cycle:** promotion falls due at 8, 16, 23 and 28 total years of service, counted from the date of joining. The platform administrator can change the years for any post. The application shows each step as promoted, due or upcoming; it does not promote automatically.
- **Eligibility:** each next position shows its required service and qualification, and what is still missing.
- **Approval:** promotions are proposed, approved against a board resolution, then activated.
- **Pay fixation on promotion:** a policy chooses between a notional increment then fixation, direct next higher stage, deferral to the next increment date, or a bank-specific method.

## 10. Governance, security and privacy

- Prepare and approve separation for payroll, financial changes and other controlled actions.
- Configurable leave approval routing and separation of duties for transfers.
- Append-only audit log of sign-ins and administrative actions.
- Role-based permissions checked on the server, with branch and department scoping.
- Bank-wise data isolation and per-bank sign-in pages, with optional custom domain.
- Two-factor authentication, available to every user.
- Passwords stored hashed; MFA and mail secrets encrypted.
- Sign-in rate limiting and a strict browser security policy.
- Per-bank licence with validity dates, user and employee limits, and suspension.

## 11. Technology and deployment

| Layer | Technology |
|---|---|
| Web application | React |
| Server | Node.js with Express |
| Database | MySQL in production |
| Rate limiting store | Redis |
| Mobile app | Expo (Android and iOS) |
| Deployment | Containers (rootless Podman) behind a TLS web server, with a scheduled nightly database backup |

## 12. Getting started

1. The platform administrator creates the bank, chooses its class and issues the licence.
2. The bank's administrator sets up branches, departments, users and roles.
3. Verify pay scales against the government order and correct the effective dates.
4. Set payroll, DA, leave and approval settings.
5. Import employees, balances and loans, and review the validation results.
6. Run a parallel payroll and reconcile it with the current system before going live.

## 13. What the bank must confirm

This application supports the bank's process; it does not certify legal compliance. Before go-live, please confirm:

- Pay scale figures and government order effective dates.
- DA, HRA, PF, welfare fund, GSLI, professional tax and bonus values.
- Which leave types reduce Basic Pay, with legal advice for maternity leave.
- Promotion cycles and eligibility rules under the bank's service rules.
- Income-tax slabs for the current year.
- Yearly increments: these are not yet posted automatically by the application, and stagnation increments are not applied automatically.

---

## Annexure A: Revised pay scales

### Special Grade Urban Banks

| Post | Scale (₹) |
|---|---|
| Peon/Watchman | `14930-410/2-15750-460/5-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650` |
| Attendar/Daffedar/Record Keeper/Driver | `15340-410/1-15750-460/5-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/2-40570` |
| Junior Clerk/Cashier/Typist/Appraiser | `17590-460/1-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450` |
| Senior Clerk/Junior Accountant/Cashier | `19580-510/2-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750` |
| Senior Accountant/Head Clerk | `24730-640/3-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/4-68810` |
| System Administrator | `24730-640/3-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/4-68810` |
| Branch Manager/Inspector of Branches/Chief Accountant/Internal Auditor/Development Officer | `26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/5-70170` |
| Assistant General Manager | `27370-720/4-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/7-72890-1480/2-75850` |
| General Manager | `31050-800/4-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/7-72890-1480/7-83250-1600/2-86450` |

### Class I Urban Banks

| Post | Scale (₹) |
|---|---|
| Peon/Watchman | `13340-360/1-13700-410/5-15750-460/5-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250` |
| Attendar/Daffedar/Record Keeper/Driver | `14930-410/2-15750-460/5-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650` |
| Junior Clerk/Cashier/Typist/Appraiser | `16210-460/4-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450` |
| Senior Clerk/Junior Accountant/Cashier | `18560-510/4-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/3-46630` |
| Senior Accountant/Head Clerk | `23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/5-60850` |
| System Administrator | `23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/5-60850` |
| Branch Manager/Inspector of Branches/Chief Accountant/Internal Auditor/Development Officer | `24090-640/4-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/3-67450` |
| Assistant General Manager | `26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/6-71530` |
| General Manager | `28810-720/2-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/7-72890-1480/4-78810` |

### Class II Urban Banks

| Post | Scale (₹) |
|---|---|
| Peon/Watchman | `12980-360/2-13700-410/5-15750-460/5-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/3-32650` |
| Attendar/Daffedar/Record Keeper/Driver | `14110-410/4-15750-460/5-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/2-36010` |
| Junior Clerk/Cashier/Typist/Appraiser | `15750-460/5-18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/4-42490` |
| Senior Clerk/Junior Accountant/Cashier | `18050-510/5-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/2-45570` |
| Senior Accountant/Head Clerk | `19580-510/2-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/2-51070` |
| System Administrator | `19580-510/2-20600-570/5-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/2-51070` |
| Branch Manager/Inspector of Branches/Chief Accountant/Internal Auditor/Development Officer | `22310-570/2-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/2-57070` |
| Assistant General Manager | `23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/5-60850` |
| General Manager | `27370-720/4-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/7-63370-1360/7-72890-1480/2-75850` |

### Class III Urban Banks

| Post | Scale (₹) |
|---|---|
| Peon/Watchman | `12620-360/3-13700-410/5-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/2-31170` |
| Attendar/Daffedar/Record Keeper/Driver | `12980-360/2-13700-410/5-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300` |
| Junior Clerk/Cashier/Typist/Appraiser | `14520-410/3-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/4-36340` |
| Senior Clerk/Junior Accountant/Cashier | `16210-460/4-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150` |
| Senior Accountant/Head Clerk | `18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/2-42870` |
| System Administrator | `20090-510/1-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/5-45450-910/3-48180` |
| Branch Manager/Inspector of Branches/Chief Accountant/Internal Auditor/Development Officer | `22310-570/2-23450-640/5-26650-720/5-30250-800/5-34250-880/5-38650-960/5-43450-1060/5-48750-1160/5-54550-1260/2-57070` |
| Assistant General Manager | `22840-560/1-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/5-45450-910/5-50000-960/3-52880` |
| General Manager | `24010-610/4-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/5-45450-910/5-50000-960/5-54800-1010/2-56820` |

### Class IV Urban Banks

| Post | Scale (₹) |
|---|---|
| Peon/Watchman | `12180-380/4-13700-410/5-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750` |
| Junior Clerk/Cashier/Typist/Appraiser | `14520-410/3-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/3-35580` |
| Senior Clerk/Junior Accountant/Cashier | `16210-460/4-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150` |
| Senior Accountant/Head Clerk | `18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/3-43730` |
| Branch Manager/Inspector of Branches/Chief Accountant/Internal Auditor/Development Officer | `19070-510/3-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/5-45450` |
| General Manager | `20090-510/1-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/5-45450-910/4-49090` |

### Class V Urban Banks

| Post | Scale (₹) |
|---|---|
| Peon/Watchman | `11900-360/5-13700-410/5-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/3-28430` |
| Junior Clerk/Cashier/Typist/Appraiser | `14110-410/4-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/2-34820` |
| Senior Clerk/Junior Accountant/Cashier | `15340-410/1-15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/2-38720` |
| Senior Accountant/Head Clerk | `15750-460/5-18050-510/5-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150` |
| Branch Manager/Inspector of Branches/Chief Accountant/Internal Auditor/Development Officer | `19070-510/3-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/5-45450` |
| General Manager | `20090-510/1-20600-560/5-23400-610/5-26450-660/5-29750-710/5-33300-760/5-37100-810/5-41150-860/5-45450-910/4-49090` |

### Part-time contingent staff

`7460-180/3-8000-210/5-9050-260/5-10350-310/5-11900-360/5-13700-410/5-15750-460/5-18050-510/5-20600-570/5-23450-640/2-24730`

---

*Scales are transcribed from the Kerala UCB pay scale annexure held in the application and are subject to verification against the governing order.*
