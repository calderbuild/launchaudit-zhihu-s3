import { NextResponse } from "next/server";
import { verifyOverseasClaim } from "@/lib/claim-verifier";

export const runtime = "nodejs";
export const maxDuration = 45;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const claim = typeof body?.claim === "string" ? body.claim.trim() : "";
    if (claim.length < 4) {
      return NextResponse.json({ ok: false, error: "请输入至少 4 个字的出海攻略说法或疑问" }, { status: 400 });
    }
    const result = await verifyOverseasClaim(claim);
    return NextResponse.json({ ok: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "核查执行失败";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
