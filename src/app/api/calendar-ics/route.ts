import { NextResponse } from "next/server";
import { generateComplianceIcs } from "@/lib/tco-calculator";

export const runtime = "nodejs";

const VALID_ENTITIES = new Set(["wyoming_llc", "delaware_llc", "hk_ltd", "individual_mor"] as const);
type EntityType = "wyoming_llc" | "delaware_llc" | "hk_ltd" | "individual_mor";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawEntity = searchParams.get("entity") || "wyoming_llc";
  const entity: EntityType = VALID_ENTITIES.has(rawEntity as EntityType)
    ? (rawEntity as EntityType)
    : "wyoming_llc";
  const projectName = (searchParams.get("project") || "LaunchAudit-Project").slice(0, 40);
  const taxYear = Math.max(2026, Math.min(2030, Number(searchParams.get("year")) || 2027));

  const ics = generateComplianceIcs({ entity, projectName, taxYear });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="launchaudit-${entity}-${taxYear}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
