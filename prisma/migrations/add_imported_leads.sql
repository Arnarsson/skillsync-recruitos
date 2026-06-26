-- Flywheel: Lead Agent → RecruitOS ingest.
-- Migration: add_imported_leads
-- Creates the ImportedLead table that POST /api/intake/import writes to.
-- Deduped on normalized_name so re-importing the same company is idempotent.

CREATE TABLE IF NOT EXISTS "ImportedLead" (
  "id"             TEXT PRIMARY KEY,
  "normalizedName" TEXT NOT NULL,
  "companyName"    TEXT NOT NULL,
  "domain"         TEXT,
  "contactName"    TEXT,
  "contactEmail"   TEXT,
  "openRole"       TEXT,
  "hiringSignal"   TEXT,
  "source"         TEXT NOT NULL DEFAULT 'lead-agent',
  "leadAgentId"    TEXT,
  "scrapedAt"      TIMESTAMP(3),
  "intakeContext"  JSONB NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL
);

-- Idempotent dedup key.
CREATE UNIQUE INDEX IF NOT EXISTS "ImportedLead_normalizedName_key"
  ON "ImportedLead"("normalizedName");

CREATE INDEX IF NOT EXISTS "ImportedLead_source_idx"   ON "ImportedLead"("source");
CREATE INDEX IF NOT EXISTS "ImportedLead_createdAt_idx" ON "ImportedLead"("createdAt");

COMMENT ON TABLE "ImportedLead" IS 'Hiring companies imported from Lead Agent (closes the flywheel). One row per HOT company; intakeContext is the RecruitOS calibration job-context the pipeline consumes.';
COMMENT ON COLUMN "ImportedLead"."normalizedName" IS 'Lowercased, suffix-stripped, punctuation-collapsed company name; unique dedup key for idempotent re-import.';
COMMENT ON COLUMN "ImportedLead"."intakeContext" IS 'Derived job context {title, company, requiredSkills, preferredSkills, experienceLevel, location, summary} — same shape as apex_job_context / /api/calibration output.';
