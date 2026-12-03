import { NextResponse } from "next/server";
import { runSiteAudit, validatePublicUrl } from "@/lib/site-auditor";
import type { FounderProfile, ProductCategory, TargetProcessor } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 45;

const VALID_PROCESSORS = new Set<TargetProcessor>(["paddle", "stripe", "lemonsqueezy", "creem"]);
const VALID_CATEGORIES = new Set<ProductCategory>(["ai_saas", "dev_tool", "digital_goods", "ai_media"]);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const rawUrl = String(body?.url || "");
    const check = validatePublicUrl(rawUrl);
    if (!check.ok) {
      return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
    }

    const p = body?.profile || {};
    const targetProcessor: TargetProcessor = VALID_PROCESSORS.has(p.targetProcessor) ? p.targetProcessor : "paddle";
    const category: ProductCategory = VALID_CATEGORIES.has(p.category) ? p.category : "ai_saas";
    const profile: FounderProfile = {
      residency: p.residency === "hk_overseas" ? "hk_overseas" : "mainland_cn",
      hasSsn: Boolean(p.hasSsn),
      category,
      monthlyRevenueUsd: Math.max(0, Math.min(1_000_000, Number(p.monthlyRevenueUsd) || 0)),
      targetProcessor,
    };

    const manualText = typeof body?.manualText === "string" ? body.manualText.slice(0, 12000) : "";

    const result = await runSiteAudit({ rawUrl, profile, manualText });
    return NextResponse.json({ ok: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "官网体检执行失败";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
