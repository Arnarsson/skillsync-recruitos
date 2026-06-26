# RecruitOS — Current State: Verification Flow & Billing Model

Orientation report for flywheel arm 03. What is REAL (code exists, calls real APIs)
vs STUBBED/MOCK, as of branch `flywheel/first-shortlist` (from `burn/skillsync-review`).

## (a) Candidate verification flow — how a candidate is verified by GitHub/LinkedIn work

**REAL (working GitHub API integration):**
- `searchDevelopers()` — `lib/github.ts:132` — real `octokit.search.users`, parses
  multilingual NL queries (`go 5 års erfaring i københavn` → `language:go location:copenhagen`).
- `getUserProfile()` — `lib/github.ts:246` — real profile + repo + star aggregation.
- `getDeepGitHubAnalysis()` — `lib/github.ts:395` — real `octokit.activity.listPublicEventsForUser`
  + `repos.listForUser`: commit cadence, PRs opened/merged, reviews given, top languages,
  collaboration style. This is the core "verified by real work" engine.
- `detectActivitySignals()` / `calculateEngagementScore()` — `lib/github.ts:606/746` —
  "open to work" + activity recency. Exposed via `/api/github/signals`.
- API routes are thin and real: `/api/search`, `/api/github/deep`, `/api/github/signals`,
  `/api/github/connection-path`.
- AI scoring layer: `services/geminiService.ts` (`analyzeCandidateProfile`, personas,
  deep profiles) — real Gemini calls, structured JSON schema. Produces 0–100 alignment.

**PARTIAL / DEGRADED:**
- LinkedIn verification via BrightData (`app/api/brightdata/*`, `scrapingService.ts`):
  wired but the configured dataset (`gd_l1viktl72bvl7bjuj0`) does NOT return experience/
  skills/about, yielding 10–20% match scores (per `STATUS.md`). "Quick Paste" manual
  resume paste is the documented workaround.
- `getDeepGitHubAnalysis` uses heuristic estimates in places (`totalCommits = pushEvents*3`,
  `avgMergeTime: "~2 days"`, `streak: 7` hardcoded) — directionally real, not exact.

**STUBBED / ILLUSTRATIVE-ONLY:**
- Network graph / social-matrix / warm-intro pathing (`networkAnalysisService.ts`,
  `socialMatrixService.ts`) — largely synthesized/inferred, not verified connections.
- No first-party credential verification (no HEKLA cert ingest — see HEKLA contract doc).

**Verification key:** everything joins on **GitHub username** (`ProfileView.username`,
`consumeCredit(candidateUsername)`). That is the spine to hang HEKLA certs onto.

## (b) Credit / billing model — TWO parallel systems exist

**System A — Production, DB-backed (canonical for real revenue):**
- Prisma `User.credits` + `CreditLedger` + `Payment` (`prisma/schema.prisma`).
- `lib/credits.ts`: `consumeCredit` (1 credit / candidate analysis, transactional,
  ANNUAL = unlimited+logged), `addCredits`, `upgradeToAnnual`, `recordPayment`,
  signup bonus = 5 credits.
- Routes: `/api/credits`, `/api/credits/balance`, `/api/credits/consume`.
- Stripe: `/api/stripe/checkout` + `/api/stripe/webhook` (legacy `/api/webhooks/stripe`
  re-exports it). **NOT touched in this task.**
- Packages (`lib/pricing.ts`, DKK): Starter 10cr/500, Pro 50cr/2000, Enterprise
  200cr/5000, Annual unlimited/30000. **1 credit = 1 candidate analysis.**

**System B — Legacy client-side (localStorage, pre-DB):**
- `types.ts` `PRICING` (SHORTLIST 93, DEEP_PROFILE 278, OUTREACH 463...) and
  `STAGE_PRICING` (SEARCH 5 / DEEP 25 / OUTREACH 50 per candidate), `CREDITS_TO_EUR = 0.54`.
- Stored in `localStorage` (`apex_credits`), audit log `apex_logs`. Per CLAUDE.md the
  app is "client-side only" originally; the Prisma layer was added later.

**Conflict to resolve before billing real money:** the two systems disagree on what a
shortlist costs (System A: 3 credits for 3 candidates; System B: 240 credits full-funnel).
Recommend System A as canonical (it is what Stripe funds).

## Lead-agent ingest — NOT in this repo

- `grep -rin "lead-agent|leadagent|lead_agent"` → **0 hits.**
- No `source=lead-agent` records, no `CriteriaSet`, no "HOT" intake dataset (the only
  "HOT" matches are `introQuality: 'hot'` in network types).
- No JSON/SQL seed, no fixtures with company intake data. `app/intake/page.tsx` is a
  job-description input UI, not the lead-agent company ingest.
- **Conclusion:** the 118 HOT companies / 15 ready contacts exist only in the lead-agent
  repo. To use them here you must build an importer (e.g. `POST /api/intake/import` taking
  `{source, companies[], contacts[]}`) — does not exist yet.
