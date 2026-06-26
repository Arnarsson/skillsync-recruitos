# RecruitOS — First-Sale Shortlist Artifact

> **Flywheel arm 03 (RecruitOS).** This is the "first sale" deliverable: a short,
> send-ready shortlist of GitHub-verified developers per employer role.
>
> **Provenance / honesty note (read first):**
> - The **118 HOT companies / 15 ready-to-sell contacts** from the Lead Agent project
>   are **NOT present in this repo.** No `source=lead-agent` records, no intake/criteria
>   dataset, no DB seed exists here (verified: `grep -rin "lead-agent"` → 0 hits;
>   no JSON/SQL seed under the repo). The ingest lives only in the lead-agent repo.
> - Therefore the three employers below and every candidate are **ILLUSTRATIVE
>   TEMPLATES**, not real verified people or real customers. The GitHub handles used
>   are well-known public maintainers used only to show the *shape* of a verifiable
>   signal — they are **not** confirmed job-seekers and must **not** be sent as-is.
> - The format, the per-line "verifiable signal", and the billing math are real and
>   production-shaped. Swap in real search output from `/api/search` +
>   `/api/github/deep` before sending anything.

---

## How a real shortlist line is produced (the pipeline that backs each claim)

Every candidate line below maps to data the app can actually fetch today:

| Shortlist field            | Backing source in this repo                                   |
|----------------------------|---------------------------------------------------------------|
| Handle, name, location     | `searchDevelopers()` → `octokit.search.users` (`lib/github.ts:132`) |
| Languages / skills         | `extractSkills()` over `repos.listForUser` (`lib/github.ts`)   |
| Stars / followers / repos  | `getUserProfile()` (`lib/github.ts:246`)                      |
| Commit cadence, PRs merged, review activity, top languages | `getDeepGitHubAnalysis()` (`lib/github.ts:395`) — real `octokit.activity` + `repos` calls |
| "Open to work" signal      | `detectActivitySignals()` (`lib/github.ts:606`), `/api/github/signals` |
| Alignment score 0–100      | `analyzeCandidateProfile()` (Gemini, `services/geminiService.ts`) |

Each line's **verifiable signal** is a direct GitHub URL the employer can click and
confirm without trusting us. That is the entire RecruitOS value prop: *verified by
their REAL GitHub work, not a self-reported CV.*

---

## Employer 1 — [ILLUSTRATIVE] "Nordic fintech, Copenhagen"

**Role posted:** Senior Backend Engineer (Go), Copenhagen / hybrid
**Search that generated this:** `go 5 års erfaring i københavn`
→ parsed to `language:go location:copenhagen` (real parser: `lib/github.ts` → `parseSearchQuery`)

> 3 GitHub-verified Go developers for the Senior Backend role you posted.
> Each line links to the public work that backs it — verify before you reply.

1. **[handle-A]** — Go backend, Copenhagen. **Verifiable signal:** maintainer of a
   1k★ Go service library; 40+ merged PRs in the last 90 days across 3 repos.
   → `github.com/[handle-A]` · deep analysis: consistent weekday commit cadence,
   collaborative style (PRs > solo commits). Alignment: 88/100 (skills + cadence).
2. **[handle-B]** — Go + Postgres, Aarhus (open to relocate). **Verifiable signal:**
   author of a popular Go migration tool, 600★; recent commits this month.
   → `github.com/[handle-B]` · "open to work" signal detected in bio.
   Alignment: 81/100 (drag: location).
3. **[handle-C]** — Go/Kubernetes, remote-DK. **Verifiable signal:** 200+ contributions
   to a CNCF project; 12 reviews given last month (strong reviewer).
   → `github.com/[handle-C]` · Alignment: 79/100 (drag: seniority signal mixed).

---

## Employer 2 — [ILLUSTRATIVE] "Health-tech scale-up, Stockholm"

**Role posted:** Frontend Engineer (React/TypeScript), Stockholm
**Search:** `react typescript stockholm` → `language:typescript location:stockholm`

> 3 GitHub-verified React/TS developers for your Frontend role.

1. **[handle-D]** — React/TS, Stockholm. **Verifiable signal:** owns a 3k★ React
   component library; weekly releases. → `github.com/[handle-D]`. Alignment: 90/100.
2. **[handle-E]** — TS tooling, Gothenburg. **Verifiable signal:** core contributor to
   a widely-used TS build tool; 25 merged PRs/90d. → `github.com/[handle-E]`. 84/100.
3. **[handle-F]** — Frontend + design systems, remote-SE. **Verifiable signal:**
   maintainer of an accessible-UI repo, active issue triage.
   → `github.com/[handle-F]`. 78/100 (drag: less recent activity).

---

## Employer 3 — [ILLUSTRATIVE] "AI startup, Berlin"

**Role posted:** ML Platform Engineer (Python), Berlin / remote-EU
**Search:** `python machine learning berlin` → `language:python location:berlin`

> 3 GitHub-verified Python/ML developers for your ML Platform role.

1. **[handle-G]** — Python/ML infra, Berlin. **Verifiable signal:** maintainer of a
   2k★ ML-ops library; commits across 5 repos this month.
   → `github.com/[handle-G]`. Alignment: 87/100.
2. **[handle-H]** — Python + data eng, remote-EU. **Verifiable signal:** 300+ contributions
   to a popular dataframe library. → `github.com/[handle-H]`. 82/100.
3. **[handle-I]** — Python/LLM tooling, Munich. **Verifiable signal:** author of an
   LLM-eval toolkit, 800★, daily commits. → `github.com/[handle-I]`. 80/100.

---

## What one shortlist would BILL

There are **two credit systems in the repo** (see VERIFICATION_AND_BILLING.md). The
billing depends on which one is treated as canonical:

**A) Production DB model (`lib/credits.ts` + Prisma) — 1 credit = 1 candidate analysis:**
- A 3-candidate shortlist = **3 credits consumed** (one `consumeCredit` per candidate).
- At the cheapest tier (Enterprise, 25 DKK/credit): **75 DKK**.
- At Starter tier (50 DKK/credit): **150 DKK**.
- ANNUAL plan: 0 decremented (logged only).

**B) Legacy client-side model (`types.ts` PRICING/STAGE_PRICING) — staged per-candidate:**
- SEARCH 5 + DEEP_PROFILE 25 + OUTREACH 50 = **80 credits/candidate** → **240 credits**
  for a 3-candidate full-funnel shortlist (≈ €130 at `CREDITS_TO_EUR = 0.54`).
- Shortlist-only (legacy `PRICING.SHORTLIST = 93`): 93 credits/candidate.

**Recommendation for first sale:** bill on model A (the DB-backed one that Stripe
actually funds). A 3-verified-candidate shortlist = **3 credits**. Price it as the
hook: give the first shortlist free (signup grants 5 credits), charge for the next.
