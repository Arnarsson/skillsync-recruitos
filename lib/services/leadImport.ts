/**
 * Lead Agent → RecruitOS ingest importer.
 *
 * Closes the flywheel's broken link: Lead Agent exports HOT hiring companies
 * (e.g. ~118 from data/recruitos-targets.md) but RecruitOS had no importer to
 * receive them. This module defines the import contract, maps each company onto
 * the RecruitOS intake/calibration "job context" the pipeline already consumes,
 * and performs an idempotent, dedup-aware import via an injectable store.
 *
 * Pure + store-injected so it is unit-testable without a live database.
 */

/** A single company record as emitted by the Lead Agent side. */
export interface LeadCompanyRecord {
  /** Company name — required. Primary dedup key (after normalization). */
  companyName: string;
  /** Company website/domain, e.g. "example.com". Optional. */
  domain?: string;
  /** Decision-maker contact name. Null/omitted when still to be enriched. */
  contactName?: string | null;
  /** Decision-maker email. Source rarely has this; enriched downstream. */
  contactEmail?: string | null;
  /** The open role we run through RecruitOS, e.g. "Full-stack AI Engineer". */
  openRole?: string;
  /** Hiring signal / outreach angle (the "why now"). */
  hiringSignal?: string;
  /** Provenance tag. Defaults to "lead-agent". */
  sourceTag?: string;
  /** Upstream id from the lead-agent DB, if available. */
  leadAgentId?: string;
  /** ISO timestamp the lead was scraped/collected. */
  scrapedAt?: string;
}

/** The import payload: a versioned envelope around the company array. */
export interface LeadImportPayload {
  /** Contract version. Current: 1. */
  version?: number;
  /** Default source tag applied to records that don't specify their own. */
  source?: string;
  companies: LeadCompanyRecord[];
}

/**
 * RecruitOS intake "job context" — the exact shape the intake UI persists to
 * localStorage as `apex_job_context` and the calibration endpoint returns.
 * We derive one of these per imported company so the existing talent pipeline
 * can consume an imported lead identically to a hand-entered job.
 */
export interface IntakeContext {
  title: string;
  company: string;
  requiredSkills: string[];
  preferredSkills: string[];
  experienceLevel: string;
  location: string;
  summary: string;
}

/** A RecruitOS intake record created from an imported lead. */
export interface ImportedLeadRecord {
  normalizedName: string;
  companyName: string;
  domain: string | null;
  contactName: string | null;
  contactEmail: string | null;
  openRole: string | null;
  hiringSignal: string | null;
  source: string;
  leadAgentId: string | null;
  scrapedAt: string | null;
  intakeContext: IntakeContext;
}

export interface ImportError {
  index: number;
  companyName: string | null;
  reason: string;
}

export interface ImportSummary {
  imported: number;
  skipped: number;
  errors: ImportError[];
  /** Normalized names that were created in this run (useful for tests/UI). */
  importedNames: string[];
}

/**
 * Minimal persistence interface the importer needs. Implemented over Prisma in
 * production (see app/api/intake/import/route.ts) and in-memory in tests.
 */
export interface LeadStore {
  /** Return true if a lead with this normalized name already exists. */
  exists(normalizedName: string): Promise<boolean>;
  /** Persist a new lead record. */
  create(record: ImportedLeadRecord): Promise<void>;
}

const PLACEHOLDER_CONTACT_RE = /enrich|placeholder|^⚠|find\s+cto/i;

/**
 * Normalize a company name into a stable dedup key:
 * lowercase, strip a trailing legal suffix (A/S, ApS, Inc, Ltd, …),
 * drop punctuation, collapse whitespace.
 */
export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics
    .replace(/\b(a\/s|aps|i\/s|ivs|inc|llc|ltd|gmbh|ab|oy|as)\b\.?/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** A contact string from the source that's really an "enrich me" placeholder. */
function isPlaceholderContact(contact?: string | null): boolean {
  if (!contact) return true;
  return PLACEHOLDER_CONTACT_RE.test(contact.trim());
}

/** Derive a clean domain ("example.com") from a site URL or bare domain. */
export function deriveDomain(input?: string | null): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    return url.hostname.replace(/^www\./, "") || null;
  } catch {
    return trimmed.replace(/^www\./, "") || null;
  }
}

/**
 * Map a lead company onto a RecruitOS intake job context. We intentionally
 * leave skills empty: the role title + summary are real, but skill extraction
 * is the calibration step's job (Gemini), so we don't fabricate skills here.
 */
export function leadToIntakeContext(lead: LeadCompanyRecord): IntakeContext {
  const role = (lead.openRole || "Open role").trim();
  const company = lead.companyName.trim();
  const angle = lead.hiringSignal?.trim();
  const summaryParts = [`${company} is hiring a ${role}.`];
  if (angle) summaryParts.push(`Hiring signal: ${angle}`);
  summaryParts.push("Imported from Lead Agent — run through calibration to extract skills.");

  return {
    title: role,
    company,
    requiredSkills: [],
    preferredSkills: [],
    experienceLevel: "",
    location: "Denmark",
    summary: summaryParts.join(" "),
  };
}

/** Validate + normalize a single raw record into an ImportedLeadRecord. */
export function buildLeadRecord(
  lead: LeadCompanyRecord,
  defaultSource: string,
): ImportedLeadRecord {
  const companyName = (lead.companyName ?? "").trim();
  if (!companyName) {
    throw new Error("companyName is required");
  }
  const normalizedName = normalizeCompanyName(companyName);
  if (!normalizedName) {
    throw new Error(`companyName "${companyName}" normalizes to empty`);
  }

  const contactName = isPlaceholderContact(lead.contactName) ? null : lead.contactName!.trim();

  return {
    normalizedName,
    companyName,
    domain: deriveDomain(lead.domain),
    contactName,
    contactEmail: lead.contactEmail?.trim() || null,
    openRole: lead.openRole?.trim() || null,
    hiringSignal: lead.hiringSignal?.trim() || null,
    source: (lead.sourceTag || defaultSource || "lead-agent").trim(),
    leadAgentId: lead.leadAgentId?.trim() || null,
    scrapedAt: lead.scrapedAt?.trim() || null,
    intakeContext: leadToIntakeContext(lead),
  };
}

/**
 * Import a payload against a store. Idempotent: re-importing the same company
 * (same normalized name) skips it. Dedupes within a single payload too.
 * Never throws on a bad record — collects it into `errors` instead.
 */
export async function importLeads(
  payload: LeadImportPayload,
  store: LeadStore,
): Promise<ImportSummary> {
  const summary: ImportSummary = {
    imported: 0,
    skipped: 0,
    errors: [],
    importedNames: [],
  };

  if (!payload || !Array.isArray(payload.companies)) {
    summary.errors.push({
      index: -1,
      companyName: null,
      reason: "payload.companies must be an array",
    });
    return summary;
  }

  const defaultSource = (payload.source || "lead-agent").trim();
  const seenInPayload = new Set<string>();

  for (let i = 0; i < payload.companies.length; i++) {
    const raw = payload.companies[i];
    let record: ImportedLeadRecord;
    try {
      record = buildLeadRecord(raw ?? ({} as LeadCompanyRecord), defaultSource);
    } catch (err) {
      summary.errors.push({
        index: i,
        companyName: raw?.companyName ?? null,
        reason: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    // Dedup within this payload.
    if (seenInPayload.has(record.normalizedName)) {
      summary.skipped++;
      continue;
    }
    seenInPayload.add(record.normalizedName);

    // Dedup against the store (idempotent re-import).
    try {
      if (await store.exists(record.normalizedName)) {
        summary.skipped++;
        continue;
      }
      await store.create(record);
      summary.imported++;
      summary.importedNames.push(record.normalizedName);
    } catch (err) {
      summary.errors.push({
        index: i,
        companyName: record.companyName,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return summary;
}
