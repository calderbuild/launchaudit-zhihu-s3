import { NextResponse } from "next/server";
import { fetchZhihuQuota } from "@/lib/zhihu-api";

export const runtime = "nodejs";

export async function GET() {
  const zhihuConfigured = Boolean((process.env.ZHIHU_ACCESS_SECRET || "").trim());
  const deepseekFallbackReady = Boolean((process.env.DEEPSEEK_API_KEY || "").trim());
  const oauthEnabled =
    process.env.NEXT_PUBLIC_ENABLE_ZHIHU_OAUTH === "true" &&
    Boolean((process.env.ZHIHU_OAUTH_APP_ID || "").trim()) &&
    Boolean((process.env.ZHIHU_OAUTH_APP_KEY || "").trim());

  let quotas: Awaited<ReturnType<typeof fetchZhihuQuota>> = [];
  let quotaError = "";
  if (zhihuConfigured) {
    try {
      quotas = await fetchZhihuQuota();
    } catch (e) {
      quotaError = e instanceof Error ? e.message : "quota_error";
    }
  }

  return NextResponse.json({
    ok: true,
    service: "launchaudit-zhihu-s3",
    zhihuConfigured,
    deepseekFallbackReady,
    oauthEnabled,
    quotas,
    quotaError: quotaError || undefined,
    checkedAt: new Date().toISOString(),
  });
}
