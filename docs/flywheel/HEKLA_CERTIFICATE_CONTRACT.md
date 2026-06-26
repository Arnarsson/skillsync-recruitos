# Data Contract — HEKLA Certificate as a Verification Signal on a Candidate

> **Flywheel context:** HEKLA (learn + certify) is arm 02. When a candidate completes
> a HEKLA course and is certified, that certificate becomes a **first-party verification
> signal** in RecruitOS — stronger than scraped LinkedIn certs because RecruitOS (us)
> issued it. This closes the loop: HEKLA-certified talent is the premium pool RecruitOS
> sells to employers.
>
> **Status:** SPEC ONLY. No HEKLA certificate ingestion exists in this repo today
> (verified: `grep -rin "hekla"` → 0 hits; the only `certifications` field is the
> scraped-LinkedIn one in `CitedProfile`, `types.ts:590`). This document defines the
> contract to build.

---

## 1. Where it attaches

A HEKLA certificate is a **verification signal on a candidate**, so it attaches in two places:

1. **Persistent (DB):** a new `Certification` table in Prisma, keyed by the candidate's
   GitHub username (the join key RecruitOS already uses everywhere — `ProfileView.username`,
   `consumeCredit(candidateUsername)`). This survives across searches and users.
2. **In-memory candidate object:** a new `heklaCertifications?: HeklaCertificate[]` field
   on the `Candidate` interface (`types.ts:285`), populated when a candidate is loaded,
   and surfaced as a high-confidence `DataSource` entry (`type: 'hekla'`) feeding the
   existing `DataSourceConfidence` and `dataSources` arrays (`types.ts:231`, `:240`).

It is **first-party**, so it should map to a NEW `sourceType: 'hekla'` everywhere the
existing union lists sources — bumping confidence above `linkedin`/`github` scraping:
- `CitedClaim.sourceType` (`types.ts:549`)
- `PersonaV2.dataSources[].type` (`types.ts:231`)
- a new `hekla` branch in `DataSourceConfidence` (`types.ts:240`)

---

## 2. The certificate object (TypeScript)

```typescript
// types.ts — add alongside the other verification types
export interface HeklaCertificate {
  // Identity
  certificateId: string;        // HEKLA-issued UUID, the canonical key
  candidateGithub: string;      // join key into RecruitOS (matches ProfileView.username)
  candidateHeklaUserId: string; // HEKLA's internal learner id

  // What was certified
  trackId: string;              // e.g. "ai-eng-foundations"
  trackName: string;            // human label, e.g. "AI Engineering Foundations"
  skills: string[];             // normalized skills proven, e.g. ["python","llm","rag"]
  level: 'foundation' | 'practitioner' | 'expert';

  // Proof of work (this is what makes it VERIFIABLE, not self-reported)
  score?: number;               // 0-100 assessment score, if graded
  evidenceUrl: string;          // public HEKLA verification page for this cert
  projectRepoUrl?: string;      // the GitHub repo the learner built/submitted
  issuedAt: string;             // ISO 8601
  expiresAt?: string;           // ISO 8601, null = no expiry

  // Trust / anti-forgery
  issuer: 'hekla';              // constant — marks first-party
  signature: string;            // HMAC/JWS over the cert payload, verifiable against HEKLA pubkey
  verificationStatus: 'verified' | 'revoked' | 'expired';
}
```

---

## 3. Prisma table (DB attach point)

```prisma
// prisma/schema.prisma — additive, no breaking change
model Certification {
  id                String   @id @default(cuid())
  certificateId     String   @unique          // HEKLA UUID
  candidateGithub   String                    // join key (indexed)
  trackId           String
  trackName         String
  skills            String[]                  // Postgres text[]
  level             String
  score             Int?
  evidenceUrl       String
  projectRepoUrl    String?
  issuedAt          DateTime
  expiresAt         DateTime?
  signature         String
  verificationStatus String  @default("verified")
  createdAt         DateTime @default(now())

  @@index([candidateGithub])
  @@index([certificateId])
}
```

(Schema convention matches the repo: additive model, `@@index`, cuid id.)

---

## 4. Ingest endpoint (where HEKLA pushes the cert)

```
POST /api/hekla/certificate        # HEKLA → RecruitOS, server-to-server
Auth: shared HMAC signature header (NOT a user session)
Body: HeklaCertificate (above)

Steps:
1. Verify `signature` against HEKLA's public key   → reject if invalid (forgery gate).
2. Upsert into Certification by `certificateId`.
3. If candidateGithub matches a known candidate, attach + bump DataSourceConfidence.
```

Mirror the existing webhook style of `app/api/stripe/webhook/route.ts` (signature
verification before trusting the payload). Do **not** route this through a NextAuth
user session — it is a system-to-system call.

---

## 5. How it changes scoring (why employers pay more for it)

In `analyzeCandidateProfile()` / score breakdown (`types.ts:123` `ScoreBreakdown`):

- A matching `HeklaCertificate` adds a `CalibrationFactor`
  (`source: 'benchmark'`, `types.ts:272`) with a positive `impact` on the `skills`
  component, and raises `scoreConfidence` to `'high'` because the signal is
  first-party and graded, not inferred.
- The shortlist line can then read: *"HEKLA-certified (Practitioner, AI Eng
  Foundations, 92/100) — verify: hekla.../verify/<id>"* — a stronger claim than
  any GitHub-only line.

---

## 6. Minimal field set (if building the thinnest possible v1)

If you want the smallest contract that still delivers the flywheel value, require only:

`certificateId`, `candidateGithub`, `trackName`, `skills[]`, `level`,
`evidenceUrl`, `issuedAt`, `signature`, `verificationStatus`.

Everything else (`score`, `projectRepoUrl`, `expiresAt`) is enrichment.
