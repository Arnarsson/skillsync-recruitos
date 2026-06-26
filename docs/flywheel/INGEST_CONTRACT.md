# Lead Agent → RecruitOS Ingest Contract

This is the wire contract for the flywheel's previously-broken link: **Lead Agent
exports HOT hiring companies → RecruitOS ingests them as intake-ready records.**

- **Endpoint:** `POST /api/intake/import`
- **Source of truth (lead side):** `lead-agent/data/recruitos-targets.md`
  (118 HOT companies; `data/source-angel.db`)
- **Importer:** `lib/services/leadImport.ts`
- **Persistence:** Prisma model `ImportedLead` (System A canonical DB)

The lead-agent side should emit a JSON document matching the payload below. Field
names are stable; the contract is versioned (`version: 1`).

---

## Payload schema

```jsonc
{
  "version": 1,                  // contract version (current: 1)
  "source": "lead-agent",        // default source tag for records lacking sourceTag
  "companies": [                 // required: array of company records
    {
      "companyName": "string",   // REQUIRED. Primary dedup key (after normalization).
      "domain": "string?",       // site URL or bare domain. "https://www.example.com" → "example.com"
      "contactName": "string?",  // decision-maker name. Placeholder/"⚠ ENRICH" → stored as null.
      "contactEmail": "string?", // rarely present in source; enriched downstream.
      "openRole": "string?",     // the role run through RecruitOS, e.g. "Full-stack AI Engineer"
      "hiringSignal": "string?", // outreach angle / "why now"
      "sourceTag": "string?",    // per-record provenance override (defaults to payload.source)
      "leadAgentId": "string?",  // upstream id from the lead-agent DB
      "scrapedAt": "string?"     // ISO-8601 timestamp the lead was collected
    }
  ]
}
```

### Field notes

- **`companyName`** is the only required field. Records without it are returned in
  `errors`, not imported.
- **Dedup key** is a normalized company name: lowercased, legal suffixes stripped
  (`A/S`, `ApS`, `Inc`, `Ltd`, …), diacritics removed, punctuation collapsed.
  So `"Acme A/S"`, `"acme a/s"`, and `"Acme"` all collapse to the same key `acme`.
- **`contactName`** that is a placeholder (matches `enrich` / `placeholder` / `⚠` /
  `find CTO`) is stored as `null` — the source uses `⚠ ENRICH` for un-enriched leads.
- **`domain`** is normalized to a bare host (`www.` stripped). A full URL or a bare
  domain are both accepted.
- The source today has **no emails** — `contactEmail` is reserved for the enrichment
  step and is illustrative in samples below.

---

## Sample payload (illustrative — synthetic data)

The companies and contacts below are **fictional**, used only to show the wire shape.
The real worklist (with real prospects + contacts) stays in the private lead-agent
repo and is never committed here. The `contactEmail` values are **omitted** because
the source does not contain emails; company #3 shows the `⚠ ENRICH` placeholder case.

```json
{
  "version": 1,
  "source": "lead-agent",
  "companies": [
    {
      "companyName": "Nordvind Robotics",
      "domain": "https://www.example.com",
      "contactName": "Astrid Holm",
      "openRole": "Full-stack AI Engineer",
      "hiringSignal": "Så I er i gang med at skalere teamet — er der bestemte profiler der er særligt svære at finde?",
      "sourceTag": "lead-agent",
      "leadAgentId": "sample-1"
    },
    {
      "companyName": "Klarvand Analytics",
      "domain": "https://analytics.example.com",
      "contactName": "Mikkel Sørensen",
      "openRole": "AI-first Full Stack Developer",
      "hiringSignal": "Jeg lagde mærke til jeres vækst — hvad er den største flaskehals i rekrutteringen lige nu?",
      "leadAgentId": "sample-2"
    },
    {
      "companyName": "Bjerg Software A/S",
      "domain": "https://software.example.com",
      "contactName": "⚠ ENRICH — find CTO / Head of Eng + email",
      "openRole": "Senior Software Developer",
      "hiringSignal": "Så I er i gang med at skalere teamet — er der bestemte profiler der er særligt svære at finde?",
      "leadAgentId": "sample-3"
    }
  ]
}
```

---

## Response

```json
{
  "imported": 3,
  "skipped": 0,
  "errors": [],
  "importedNames": ["nordvind robotics", "klarvand analytics", "bjerg software"]
}
```

- **`imported`** — new `ImportedLead` rows created.
- **`skipped`** — records skipped because the normalized name already exists
  (idempotent re-import) or was a duplicate within the same payload.
- **`errors`** — `{ index, companyName, reason }` for records that failed validation
  (e.g. missing `companyName`). The batch is **not** aborted on a bad record.
- **`importedNames`** — normalized keys created this run.

### Idempotency

Re-`POST`ing the same payload returns `{ imported: 0, skipped: 3, errors: [] }` and
creates no duplicate rows. The dedup key is the normalized company name, enforced by
a `@unique` constraint on `ImportedLead.normalizedName`.

---

## How a lead maps to a RecruitOS intake record

Each company becomes an `ImportedLead` row whose `intakeContext` is the same
"job context" shape the intake UI persists to `localStorage` as `apex_job_context`
and the calibration endpoint returns:

```ts
IntakeContext = {
  title: string;            // = openRole
  company: string;          // = companyName
  requiredSkills: string[]; // = []  (left for the calibration step — not fabricated)
  preferredSkills: string[];// = []
  experienceLevel: string;  // = ""
  location: string;         // = "Denmark"
  summary: string;          // "<company> is hiring a <role>. Hiring signal: <angle> …"
}
```

**Honest note on skills:** the importer deliberately leaves `requiredSkills` /
`preferredSkills` **empty**. The role title and hiring signal are real, but skill
extraction is the calibration step's job (Gemini, `/api/calibration`). The importer
does not invent skills — an imported lead is "calibration-ready", not "calibrated".
The `location: "Denmark"` default is a reasonable assumption for this lead set (all
Danish companies) and should be refined during calibration.
