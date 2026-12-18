# NEXVYRA ClaimWise AI — Insurance Claims Operations

ClaimWise runs the claims journey for a general insurer, from first notice of loss to settlement:

- guided first notice of loss (FNOL) for customers and staff;
- document extraction with confidence scores, source quotes and human correction;
- a coverage checklist that compares the claim with the policy schedule (it never makes the coverage decision);
- rule-based, explainable review flags with a referral score;
- case workflow with SLA clocks, evidence requests and reserves;
- decisions with a rules-calculated settlement, compliance review of declines;
- payments with four-eyes approval, authority limits and reconciliation;
- customer communications, a mobile-first customer portal, reporting and a full audit and access history.

Five AI assistants take notes, read documents, summarise, explain flags and answer customers. **People make every decision**: no assistant approves, declines, prices or settles a claim, or concludes that a claim is fraudulent.

The app ships with a complete workspace for **Halden Mutual Insurance**, a Leeds-based motor, home and travel insurer: 62 customers, 89 policies, 63 claims, 139 documents, review flags, decisions, payments, messages and twelve months of performance history. The insurer, its customers and every person and record in it are fictional. No payment, email, SMS or core policy systems are connected.

## Quick start

```bash
npm install
npm run build
npm start            # http://localhost:3200
```

`npm run dev` starts a dev server on the same port.

### Environment

| Variable | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | No | Turns on live AI (Claude Opus 5.5). Without it, the assistants answer through the built-in **rules engine**, which uses the same contracts and output guards, so the app works anywhere. |
| `AI_RATE_LIMIT` | No | AI requests per visitor per 10 minutes (default 30). |

For local use, copy `.env.example` to `.env.local`. On Vercel, add the key as a **Sensitive** environment variable. Only the server route `/api/ai` reads it; it is never sent to the browser.

## Accounts

The sign-in page lists the accounts; one click signs you in. You can also type an account's email with the password `ClaimWise2026`. Inside the app, the account menu (top right) switches roles.

Every action checks permissions in the store, so hidden buttons are not the only safeguard. Blocked attempts are written to the audit log.

| Account | Role | Payment authority | Lands on |
|---|---|---|---|
| Marcus Bell | Administrator (head of claims operations) | — | Command centre |
| Rebecca Stone | Claims manager | £25,000 | Command centre |
| Daniel Okoro | Claims handler, motor | £1,500 | My claims |
| Hannah Lewis, Chloe Adams | Claims handlers, home and travel | £1,500 | My claims |
| Graham Shaw | Policy servicing officer | — | Policies |
| Aisha Khan | Customer service adviser | — | Customers |
| Eleanor Price | Compliance reviewer | — | Review queue |
| Laura Bennett, Tom Fletcher, Ravi Mehta | Customers | — | Customer portal (`/portal`) |

Staff emails follow `first.last@haldenmutual.co.uk`.

## The workspace clock

Each workspace opens at **09:15 today** and then runs in real time. SLA clocks (acknowledge, first contact, decision, payment), evidence due dates and reminders are measured against it; evidence requests pause the decision clock. **Restore starting data** (Settings) resets everything. Each browser holds its own workspace.

## Guided tour

The **Guided tour** button (bottom right) signs in as the right person and opens the right screen for each step. Steps tick off as they are done.

**Claim to settlement** (the main scenario)
1. Laura reports a rear-end collision with the First Notice Assistant.
2. She uploads the repair invoice and the signed incident report.
3. Daniel runs extraction: the total reads `£3,4B6.00` at 48% confidence. He corrects it against the page.
4. Invoice INV-20931 was also used on a closed claim; Daniel reviews the duplicate-invoice flag.
5. Photos are missing; he requests them and the decision clock pauses.
6. Laura uploads the photos.
7. Daniel records the decision and drafts the payment; it is over his authority, so it goes to a manager.
8. Rebecca approves and releases the payment.
9. Laura asks the Customer Status Assistant what's happening.
10. Rebecca reviews the SLA analytics.

**Exceptions & safeguards**
- An approval blocked by the authority limit.
- A storm decline that goes to compliance, and Eleanor's review of it.
- Overdue evidence for a recently bereaved customer.
- Closing a referral after inspection.
- A customer asking about someone else's claim.
- A permission boundary for customer service.

**Manager report**: command centre, KPI export, payment reconciliation, AI oversight and the audit and access history.

## What's included

| Area | Screens |
|---|---|
| Customer | Landing page, portal: claims, policies, make a claim, upload evidence, status assistant, messages, withdraw |
| Claims | Command centre, claims list, new claim (staff FNOL), case workspace (overview, documents, flags, decision & payment, messages, timeline), review queue |
| Money | Payments: approvals, release, reconciliation, export |
| Customers | Customers, customer record, policies with cover sections, named drivers, notes |
| Oversight | Reports, AI assistants (contracts, run log, evaluation), audit & access, settings |

### KPIs

| KPI | Definition |
|---|---|
| First notice time | Median minutes from opening the claim form or assistant to submitting, last 30 days |
| Document correction rate | Share of extracted fields a person corrected, documents reviewed in the last 30 days |
| Average case age | Mean days open across open claims |
| Evidence turnaround | Mean days from evidence request to receipt, last 90 days |
| SLA compliance | Share of milestones due in the last 30 days that were met on time |
| Human override rate | Share of AI outputs a person changed or rejected, last 30 days |

Each KPI shows last month's value and a 12-month trend. Reports explains how each is calculated and exports to CSV.

## AI assistants

| Assistant | Used by | What it does | Never |
|---|---|---|---|
| First Notice Assistant | Customers, handlers, customer service | Takes the account in plain words, drafts the claim, lists the evidence needed | Promises cover or a payment; accepts future dates or invented amounts |
| Document Extraction Agent | Handlers | Reads catalogued fields, each with the exact quote and a confidence | Trusts a value it can't quote; skips review of handwriting or bad formats |
| Case Summary Agent | Handlers, managers | Summarises the file and points to the next step from an allowed list | Advises accept or decline; invents figures; uses fraud wording |
| Anomaly Review Assistant | Handlers, managers, compliance | Explains the rule-based flags and what to check | Concludes fraud; invents flags; advises an outcome |
| Customer Status Assistant | Customers | Answers about the customer's own claims in customer-safe language | Discusses other customers' claims; reveals flags, reserves or notes; promises payment |

Complaints, bereavement, financial difficulty, injuries and danger are handed to a person. Each run is logged with its trace, guard result, cost and what a person did with it.

## Tests

```bash
npm test             # workflow tests + assistant evaluation (131 cases)
npm run test:e2e     # Playwright on a production build (port 3200, Edge)
```

- `tests/workflow.test.ts`: the main scenario, exception paths, the referral hold and reset.
- `tests/agents.eval.test.ts`: at least 25 cases per assistant, including unsafe model answers fed through the guards. Results go to [docs/EVALUATION.md](docs/EVALUATION.md) and the AI assistants page.
- `tests/e2e/smoke.spec.ts`: every page for each role (no console errors, no internal wording) and the full claim-to-settlement journey through the interface.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Limits

- One workspace per browser, kept in local storage; there is no shared database.
- Uploaded photos and PDFs are stored for a person to look at; only the documents supplied with each claim type carry a text layer for extraction.
- Messages are recorded, not sent.
