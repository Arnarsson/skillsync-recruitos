/**
 * Tests for the Lead Agent → RecruitOS ingest importer.
 *
 * Uses a synthetic sample payload (the shape matches docs/flywheel/INGEST_CONTRACT.md;
 * companies/contacts are fictional — the real worklist stays in the private lead-agent
 * repo) and an in-memory LeadStore so the importer's mapping + dedup behavior is
 * verified without a live database.
 */

import { describe, it, expect } from "vitest";
import {
  importLeads,
  normalizeCompanyName,
  deriveDomain,
  leadToIntakeContext,
  buildLeadRecord,
  type LeadStore,
  type ImportedLeadRecord,
  type LeadImportPayload,
} from "@/lib/services/leadImport";

/** In-memory store keyed by normalizedName. */
function makeMemoryStore() {
  const records = new Map<string, ImportedLeadRecord>();
  const store: LeadStore = {
    async exists(normalizedName: string) {
      return records.has(normalizedName);
    },
    async create(record: ImportedLeadRecord) {
      records.set(record.normalizedName, record);
    },
  };
  return { store, records };
}

/** Synthetic sample payload — fictional companies, real wire shape. */
const SAMPLE_PAYLOAD: LeadImportPayload = {
  version: 1,
  source: "lead-agent",
  companies: [
    {
      companyName: "Nordvind Robotics",
      domain: "https://www.example.com",
      contactName: "Astrid Holm",
      openRole: "Full-stack AI Engineer",
      hiringSignal:
        "Så I er i gang med at skalere teamet — er der bestemte profiler der er særligt svære at finde?",
      sourceTag: "lead-agent",
      leadAgentId: "sample-1",
    },
    {
      companyName: "Klarvand Analytics",
      domain: "https://analytics.example.com",
      contactName: "Mikkel Sørensen",
      openRole: "AI-first Full Stack Developer",
      hiringSignal:
        "Jeg lagde mærke til jeres vækst — hvad er den største flaskehals i rekrutteringen lige nu?",
      leadAgentId: "sample-2",
    },
    {
      companyName: "Bjerg Software A/S",
      domain: "https://software.example.com",
      // Placeholder contact in the source ("⚠ ENRICH") → should map to null.
      contactName: "⚠ ENRICH — find CTO / Head of Eng + email",
      openRole: "Senior Software Developer",
      hiringSignal:
        "Så I er i gang med at skalere teamet — er der bestemte profiler der er særligt svære at finde?",
      leadAgentId: "sample-3",
    },
  ],
};

describe("normalizeCompanyName", () => {
  it("lowercases, strips legal suffixes, and collapses punctuation", () => {
    expect(normalizeCompanyName("Bjerg Software A/S")).toBe("bjerg software");
    expect(normalizeCompanyName("Nordvind Robotics")).toBe("nordvind robotics");
    expect(normalizeCompanyName("  Klar-vand  ")).toBe("klar vand");
  });

  it("treats casing/whitespace/suffix variants as the same key", () => {
    expect(normalizeCompanyName("bjerg a/s")).toBe(normalizeCompanyName("Bjerg A/S"));
  });
});

describe("deriveDomain", () => {
  it("extracts a bare hostname and strips www.", () => {
    expect(deriveDomain("https://www.example.com")).toBe("example.com");
    expect(deriveDomain("analytics.example.com")).toBe("analytics.example.com");
    expect(deriveDomain(undefined)).toBeNull();
  });
});

describe("leadToIntakeContext", () => {
  it("maps a lead onto the RecruitOS intake job-context shape", () => {
    const ctx = leadToIntakeContext(SAMPLE_PAYLOAD.companies[0]);
    expect(ctx.title).toBe("Full-stack AI Engineer");
    expect(ctx.company).toBe("Nordvind Robotics");
    // Skills are intentionally left for the calibration step, not fabricated.
    expect(ctx.requiredSkills).toEqual([]);
    expect(ctx.summary).toContain("Nordvind Robotics is hiring a Full-stack AI Engineer");
    expect(ctx.summary).toContain("Hiring signal:");
  });
});

describe("buildLeadRecord", () => {
  it("nulls out placeholder/enrich contacts", () => {
    const rec = buildLeadRecord(SAMPLE_PAYLOAD.companies[2], "lead-agent");
    expect(rec.contactName).toBeNull();
    expect(rec.companyName).toBe("Bjerg Software A/S");
    expect(rec.domain).toBe("software.example.com");
    expect(rec.source).toBe("lead-agent");
  });

  it("throws on a missing company name", () => {
    expect(() => buildLeadRecord({ companyName: "" }, "lead-agent")).toThrow();
  });
});

describe("importLeads", () => {
  it("imports all valid companies and tags them source=lead-agent", async () => {
    const { store, records } = makeMemoryStore();
    const summary = await importLeads(SAMPLE_PAYLOAD, store);

    expect(summary.imported).toBe(3);
    expect(summary.skipped).toBe(0);
    expect(summary.errors).toEqual([]);
    expect(records.size).toBe(3);
    for (const rec of records.values()) {
      expect(rec.source).toBe("lead-agent");
    }
  });

  it("is idempotent: re-importing the same payload skips everything", async () => {
    const { store, records } = makeMemoryStore();
    await importLeads(SAMPLE_PAYLOAD, store);
    const second = await importLeads(SAMPLE_PAYLOAD, store);

    expect(second.imported).toBe(0);
    expect(second.skipped).toBe(3);
    expect(records.size).toBe(3); // no duplicates
  });

  it("dedupes case/suffix variants of the same company within one payload", async () => {
    const { store } = makeMemoryStore();
    const payload: LeadImportPayload = {
      companies: [
        { companyName: "Bjerg A/S", openRole: "Senior Software Developer" },
        { companyName: "bjerg a/s", openRole: "Backend Engineer" }, // same normalized key
      ],
    };
    const summary = await importLeads(payload, store);
    expect(summary.imported).toBe(1);
    expect(summary.skipped).toBe(1);
  });

  it("collects bad records into errors without aborting the batch", async () => {
    const { store } = makeMemoryStore();
    const payload: LeadImportPayload = {
      companies: [
        { companyName: "Nordvind Robotics", openRole: "Full-stack AI Engineer" },
        { companyName: "", openRole: "Ghost role" }, // invalid
      ],
    };
    const summary = await importLeads(payload, store);
    expect(summary.imported).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0].index).toBe(1);
  });

  it("defaults source to lead-agent when a record omits sourceTag", async () => {
    const { store, records } = makeMemoryStore();
    await importLeads(
      { companies: [{ companyName: "Eksempel ApS", openRole: "Senior Platform Engineer" }] },
      store,
    );
    const rec = [...records.values()][0];
    expect(rec.source).toBe("lead-agent");
  });
});
