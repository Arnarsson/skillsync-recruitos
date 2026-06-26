import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  importLeads,
  type LeadImportPayload,
  type LeadStore,
  type ImportedLeadRecord,
} from "@/lib/services/leadImport";

/**
 * POST /api/intake/import
 *
 * Receives a Lead Agent export (array of HOT hiring companies), maps each to a
 * RecruitOS intake record, dedupes by normalized company name, tags every
 * record source=lead-agent, and returns { imported, skipped, errors }.
 *
 * Idempotent: re-importing the same company does not duplicate.
 * See docs/flywheel/INGEST_CONTRACT.md for the payload contract.
 */

/** Prisma-backed implementation of the importer's LeadStore. */
const prismaLeadStore: LeadStore = {
  async exists(normalizedName: string): Promise<boolean> {
    const found = await prisma.importedLead.findUnique({
      where: { normalizedName },
      select: { id: true },
    });
    return found !== null;
  },
  async create(record: ImportedLeadRecord): Promise<void> {
    await prisma.importedLead.create({
      data: {
        normalizedName: record.normalizedName,
        companyName: record.companyName,
        domain: record.domain,
        contactName: record.contactName,
        contactEmail: record.contactEmail,
        openRole: record.openRole,
        hiringSignal: record.hiringSignal,
        source: record.source,
        leadAgentId: record.leadAgentId,
        scrapedAt: record.scrapedAt ? new Date(record.scrapedAt) : null,
        intakeContext: record.intakeContext as unknown as Prisma.InputJsonValue,
      },
    });
  },
};

export async function POST(request: NextRequest) {
  let payload: LeadImportPayload;
  try {
    payload = (await request.json()) as LeadImportPayload;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 },
    );
  }

  if (!payload || !Array.isArray(payload.companies)) {
    return NextResponse.json(
      { error: "Body must include a `companies` array" },
      { status: 400 },
    );
  }

  try {
    const summary = await importLeads(payload, prismaLeadStore);
    return NextResponse.json(summary);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[intake/import] error:", message);
    return NextResponse.json(
      { error: "Import failed", details: message },
      { status: 500 },
    );
  }
}

export const maxDuration = 60;
