# Architecture

```
Browser (one workspace per browser)                   Server (Vercel)
┌───────────────────────────────────────────────┐    ┌──────────────────────────────┐
│ Next.js App Router pages                      │    │ POST /api/ai                 │
│  /             customer landing page          │    │  • zod body validation       │
│  /signin       account picker                 │    │  • per-IP rate limit         │
│  /portal       customer portal (mobile-first) │    │  • Claude Opus 5.5 via SDK   │
│  /console/*    claims console (RBAC nav       │    │    structured output (zod)   │
│                + route guard)                 │    │    server-side fallbacks     │
│                                               │    │  • rules-engine fallback     │
│ Store actions = the API layer                 │    │ GET /api/ai → {live, model}  │
│  • authorize(permission) on every call        │    └──────────────────────────────┘
│  • deterministic rules (src/lib/rules.ts)     │               ▲
│  • audit event per change, blocked attempt    │               │ question + permitted
│    and record view                            │───────────────┘ sources + rule-computed
│  • workspace clock; tick() sends reminders    │                 context
│  • persisted to localStorage (zustand)        │
│                                               │
│ AI client: builds per-assistant context,      │
│  records run + trace, enforces contract       │
└───────────────────────────────────────────────┘
```

## Layers

| File | Responsibility |
|---|---|
| `src/lib/types.ts` | Domain model. Every record has an id, workspace id and timestamps. |
| `src/lib/rbac.ts` | Roles, permissions and where each role lands. |
| `src/lib/catalog.ts` | Claim types and the evidence each needs, cover sections, extraction field catalogue, flag rules, message templates. |
| `src/lib/rules.ts` | Coverage checklist, flag detection and referral score, SLA milestones, settlement, approval blocks, decision blockers, next steps, FNOL parsing, routing. |
| `src/lib/docs.ts` | Document facsimiles and their OCR text layer (misreads included), the rules extractor. |
| `src/lib/store.ts` | Every action: permission check → business rules → change → timeline event → audit entry. |
| `src/lib/metrics.ts` | The six KPIs, SLA by milestone, ageing, workload, exceptions, flag trends. |
| `src/lib/seed.ts` | The starting workspace, anchored to today. |
| `src/lib/ai/*` | Assistant contracts, request builder, rules-engine answerer and output guards. |

## Blueprint scenario → implementation

| Step | Where |
|---|---|
| Customer submits a claim | `ClaimIntake` (portal and staff) → `submitClaim`: policy and date checks, duplicate check, routing, complexity, acknowledgement |
| Intake creates the checklist | Evidence checklist from the claim type; the assistant lists it and what's still missing |
| Documents parsed, handler corrects | `uploadDocuments` → `runAgent("extract")` → `saveExtraction` → per-field review → finish review |
| Duplicate invoice and missing evidence flagged | `detectFlags` (runs after upload, extraction and review); `requestEvidence` pauses the decision clock |
| Handler records a decision and drafts payment | `recordDecision` (blockers; settlement = min(assessed, limit) − excess; declines → compliance) → `draftPayment` |
| Approval | `approvePayment`: four-eyes, authority limit, no open flags → `releasePayment` → `reconcilePayment` |
| Customer status update, manager SLA analytics | Portal + Customer Status Assistant (customer-safe view); Reports |

## AI request lifecycle

1. The UI calls `runAgent(agent, question, opts)`.
2. `buildRequest` collects only what that assistant may see:
   - **intake:** the customer's own claimable policies, the parsed account and the missing-information rules;
   - **extract:** one document's text layer and the field catalogue for its kind;
   - **summary:** one claim's facts, evidence, flags, milestones and the allowed next steps;
   - **anomaly:** one claim's flags with their evidence and checks, and the referral score;
   - **status:** the customer-safe view of the viewer's own claims.
3. `/api/ai` validates the body and checks the rate limit, then calls Claude with a structured (Zod) output format and server-side fallbacks.
4. The route falls back to the rules-engine answerer if no key is set, the request is refused or fails, or the output doesn't parse.
5. `toOutput` enforces each contract; any change marks the run as repaired:
   - **all:** promises of cover or payment, outcome advice and fraud wording are replaced;
   - **intake:** only the customer's own policies and allowed claim types; no future dates or invented amounts; 999 guidance and hand-off for danger or injury;
   - **extract:** quotes must appear in the document; values that can't be quoted, bad formats and handwriting are held below the review threshold;
   - **summary:** the next step must come from the allowed list;
   - **anomaly:** only real flags; referral only from the score;
   - **status:** internal terms and other customers' claim refs are removed; complaints and vulnerability are handed to a person.
6. The run is stored with its trace, tokens, cost and what a person did with it (accepted, changed, rejected), which feeds the human override rate.

## Safety and privacy

- **People decide.** Coverage, decisions, settlements, payments and referrals are made by people. Compliance reviews declines before the customer is told.
- **No fraud findings.** Flags are configured rules with visible evidence and checks; the wording is "review", never a conclusion.
- **Money controls.** Four-eyes approval, per-person authority limits, no payment with open flags, reconciliation with exceptions.
- **Least privilege.** Customers see only their own policies and claims, in customer-safe language. Customer service can't see payments. Every claim, customer and policy record opened by staff is logged.
- **Vulnerability.** Extra-care notes are shown to staff on every screen for that customer; the status assistant hands distress to a person.
- **Recorded, not sent.** Messages are kept in the communications log; nothing is sent externally.
- **Security headers.** Strict CSP, `frame-ancestors 'none'`, `noindex`.

## Production path

- **API and data.** Replace the browser store with API endpoints that keep the action signatures; Postgres with row-level security on workspace and customer scope; SSO for staff, verified sign-in for customers.
- **Integrations.** Policy administration system, document storage with OCR, payments (BACS/Faster Payments), bank statement import for reconciliation, email and SMS, claims-history and fraud-bureau checks, repairer networks.
- **Retention.** Scheduled anonymisation of closed claims after the configured retention period.
