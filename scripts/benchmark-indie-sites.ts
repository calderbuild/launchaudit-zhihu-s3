/**
 * Experiment 2: Real-world 16-site public SaaS / indie developer benchmark scanner.
 *
 * Uses the exact same deterministic multi-page crawler and 10-rule compliance engine
 * (`runDeterministicSiteScan`) without spending any Zhihu or LLM quota.
 * Strictly honors anti-bot / Cloudflare blocks (never bypasses) and records real results
 * into `src/data/benchmark-stats.ts`.
 *
 * Usage:
 *   npx tsx scripts/benchmark-indie-sites.ts
 */

import fs from "node:fs";
import path from "node:path";
import { runDeterministicSiteScan } from "../src/lib/site-auditor";
import type {
  BenchmarkDataset,
  BenchmarkRuleStat,
  BenchmarkSiteSample,
  FounderProfile,
} from "../src/lib/types";

const BENCHMARK_TARGETS: { url: string; segment: string }[] = [
  { url: "https://linear.app", segment: "项目管理 SaaS" },
  { url: "https://cal.com", segment: "开源日程 SaaS" },
  { url: "https://supabase.com", segment: "开发者数据库平台" },
  { url: "https://vercel.com", segment: "前端云部署平台" },
  { url: "https://raycast.com", segment: "效率工具 SaaS" },
  { url: "https://plausible.io", segment: "隐私分析 SaaS" },
  { url: "https://polar.sh", segment: "开发者 MoR 支付" },
  { url: "https://resend.com", segment: "开发者邮件 API" },
  { url: "https://dub.co", segment: "短链营销 SaaS" },
  { url: "https://posthog.com", segment: "产品分析平台" },
  { url: "https://documenso.com", segment: "开源电子签 SaaS" },
  { url: "https://twenty.com", segment: "开源 CRM SaaS" },
  { url: "https://plane.so", segment: "项目管理 SaaS" },
  { url: "https://formbricks.com", segment: "开源表单调研 SaaS" },
  { url: "https://trigger.dev", segment: "后台任务开发平台" },
  { url: "https://example.com", segment: "空白早期站对照组" },
];

// Neutral standardized founder profile so scores reflect public site compliance cleanly
const BENCHMARK_PROFILE: FounderProfile = {
  residency: "mainland_cn",
  hasSsn: false,
  category: "dev_tool",
  monthlyRevenueUsd: 800,
  targetProcessor: "paddle",
};

const SCANNED_DATE = "2026-12-03";

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function main() {
  console.log(`=== LaunchAudit Experiment 2: Scanning ${BENCHMARK_TARGETS.length} real public SaaS / indie sites ===\n`);

  const scanOutputs = await runWithConcurrency(BENCHMARK_TARGETS, 2, async (target, idx) => {
    const start = Date.now();
    const scan = await runDeterministicSiteScan({
      rawUrl: target.url,
      profile: BENCHMARK_PROFILE,
      timeoutMs: 14000,
    });
    const elapsed = Date.now() - start;
    const statusLabel = scan.crawlBlocked ? "BLOCKED" : `${scan.readinessScore}/100 (${scan.overallVerdict})`;
    console.log(
      `[${String(idx + 1).padStart(2, "0")}/${BENCHMARK_TARGETS.length}] ${scan.host.padEnd(18)} ${statusLabel.padEnd(28)} pages=${scan.okPagesCount}/${scan.pages.length} deadLinks=${scan.pageSignals.footerDeadLinkCount} (${elapsed}ms)`
    );
    return { target, scan };
  });

  const samples: BenchmarkSiteSample[] = scanOutputs.map(({ target, scan }) => {
    const passCount = scan.checks.filter((c) => c.status === "PASS").length;
    const warnCount = scan.checks.filter((c) => c.status === "WARN").length;
    const failCount = scan.checks.filter((c) => c.status === "FAIL").length;
    const missingRules = scan.checks
      .filter((c) => c.status === "FAIL" || c.status === "WARN")
      .map((c) => c.label);

    return {
      host: scan.host,
      url: scan.normalizedOrigin,
      segment: target.segment,
      crawledOk: !scan.crawlBlocked,
      crawlBlocked: scan.crawlBlocked,
      pagesOkCount: scan.okPagesCount,
      pagesTotalCount: scan.pages.length,
      readinessScore: scan.readinessScore,
      overallVerdict: scan.overallVerdict,
      passCount,
      warnCount,
      failCount,
      missingRules,
      footerDeadLinkCount: scan.pageSignals.footerDeadLinkCount,
    };
  });

  const crawled = scanOutputs.filter((x) => !x.scan.crawlBlocked);
  const blockedCount = scanOutputs.length - crawled.length;
  const crawledScores = crawled.map((x) => x.scan.readinessScore);
  const averageScore =
    crawledScores.length > 0
      ? Math.round(crawledScores.reduce((sum, v) => sum + v, 0) / crawledScores.length)
      : 0;
  const medianScore = median(crawledScores);

  const buckets = [
    { bucket: "90-100", min: 90, max: 100 },
    { bucket: "75-89", min: 75, max: 89 },
    { bucket: "60-74", min: 60, max: 74 },
    { bucket: "0-59", min: 0, max: 59 },
  ];
  const scoreDistribution = buckets.map((b) => ({
    bucket: b.bucket,
    count: crawledScores.filter((s) => s >= b.min && s <= b.max).length,
  }));

  // Aggregate per-rule pass/warn/fail stats across all 10 checks
  const ruleOrder = scanOutputs[0]?.scan.checks.map((c) => ({
    ruleId: c.id,
    label: c.label,
    category: c.category,
  })) || [];

  const ruleStats: BenchmarkRuleStat[] = ruleOrder.map((rule) => {
    let passCount = 0;
    let warnCount = 0;
    let failCount = 0;
    let unverifiedCount = 0;

    for (const { scan } of scanOutputs) {
      const hit = scan.checks.find((c) => c.id === rule.ruleId);
      if (!hit) continue;
      if (hit.status === "PASS") passCount += 1;
      else if (hit.status === "WARN") warnCount += 1;
      else if (hit.status === "FAIL") failCount += 1;
      else unverifiedCount += 1;
    }

    const denom = Math.max(1, passCount + warnCount + failCount);
    const passRatePct = Math.round((passCount / denom) * 100);
    const passOrWarnRatePct = Math.round(((passCount + warnCount) / denom) * 100);
    const gapRatePct = Math.round(((failCount + warnCount) / denom) * 100);

    return {
      ruleId: rule.ruleId,
      label: rule.label,
      category: rule.category,
      passCount,
      warnCount,
      failCount,
      unverifiedCount,
      passRatePct,
      passOrWarnRatePct,
      gapRatePct,
    };
  });

  const topMissingRules = [...ruleStats]
    .sort((a, b) => {
      if (b.gapRatePct !== a.gapRatePct) return b.gapRatePct - a.gapRatePct;
      return b.failCount - a.failCount;
    })
    .slice(0, 3)
    .map((r) => ({
      ruleId: r.ruleId,
      label: r.label,
      failCount: r.failCount,
      warnCount: r.warnCount,
      gapRatePct: r.gapRatePct,
    }));

  // Sort samples: crawled sites high-to-low, then blocked sites
  samples.sort((a, b) => {
    if (a.crawlBlocked !== b.crawlBlocked) return a.crawlBlocked ? 1 : -1;
    return b.readinessScore - a.readinessScore;
  });

  const dataset: BenchmarkDataset = {
    scannedAt: SCANNED_DATE,
    methodology:
      "对 16 个真实公网 SaaS 与独立开发者产品站点执行确定性多页抓取（首页 + 定价/条款/隐私/退款/关于）与 10 项海外支付风控规则体检（统一按开发者工具 + Paddle MoR 口径，不消耗 LLM 额度，不绕过反爬验证）。",
    totalTargets: BENCHMARK_TARGETS.length,
    crawledCount: crawled.length,
    blockedCount,
    averageScore,
    medianScore,
    scoreDistribution,
    ruleStats,
    topMissingRules,
    samples,
  };

  const targetFile = path.resolve(__dirname, "../src/data/benchmark-stats.ts");
  const fileContent = `import type { BenchmarkComparison, BenchmarkDataset } from "../lib/types";

/**
 * Real-world 16-site public SaaS / indie developer benchmark dataset.
 * Auto-generated by running \`npx tsx scripts/benchmark-indie-sites.ts\` on ${SCANNED_DATE}.
 * Zero fabricated numbers; blocked sites are reported honestly without anti-bot bypass.
 */
export const BENCHMARK_DATASET: BenchmarkDataset = ${JSON.stringify(dataset, null, 2)};

export function computeBenchmarkComparison(score: number): BenchmarkComparison {
  const crawled = BENCHMARK_DATASET.samples.filter((s) => s.crawledOk && !s.crawlBlocked);
  const sampleSize = crawled.length;
  if (sampleSize === 0) {
    return {
      scannedAt: BENCHMARK_DATASET.scannedAt,
      sampleSize: 0,
      totalBenchmarkedSites: BENCHMARK_DATASET.totalTargets,
      averageScore: BENCHMARK_DATASET.averageScore,
      medianScore: BENCHMARK_DATASET.medianScore,
      percentile: 0,
      rankLabel: "实测基准尚未完成初始化",
    };
  }

  const beaten = crawled.filter((s) => score > s.readinessScore).length;
  const tied = crawled.filter((s) => score === s.readinessScore).length;
  const percentile = Math.max(
    0,
    Math.min(100, Math.round(((beaten + tied * 0.5) / sampleSize) * 100))
  );

  let rankLabel: string;
  if (score >= 90) {
    rankLabel = \`位于头部成熟 SaaS 梯队（超过 \${percentile}% 实测样本站）\`;
  } else if (score >= BENCHMARK_DATASET.averageScore) {
    rankLabel = \`高于实测样本均值 \${BENCHMARK_DATASET.averageScore} 分（超过 \${percentile}% 实测样本站）\`;
  } else if (score >= 60) {
    rankLabel = \`低于实测样本均值 \${BENCHMARK_DATASET.averageScore} 分（超过 \${percentile}% 实测样本站，建议补齐缺失项）\`;
  } else {
    rankLabel = \`显著落后于成熟 SaaS 基准均值 \${BENCHMARK_DATASET.averageScore} 分（超过 \${percentile}% 实测样本站，高拒审风险）\`;
  }

  return {
    scannedAt: BENCHMARK_DATASET.scannedAt,
    sampleSize,
    totalBenchmarkedSites: BENCHMARK_DATASET.totalTargets,
    averageScore: BENCHMARK_DATASET.averageScore,
    medianScore: BENCHMARK_DATASET.medianScore,
    percentile,
    rankLabel,
  };
}
`;

  fs.writeFileSync(targetFile, fileContent, "utf8");

  console.log("\n=== Benchmark Summary ===");
  console.log(`Scanned date: ${dataset.scannedAt}`);
  console.log(`Crawled OK: ${dataset.crawledCount}/${dataset.totalTargets}, Blocked: ${dataset.blockedCount}`);
  console.log(`Average score: ${dataset.averageScore}, Median score: ${dataset.medianScore}`);
  console.log("Score distribution:", dataset.scoreDistribution.map((d) => `${d.bucket}:${d.count}`).join(" | "));
  console.log("\nTop 3 most frequently missing/warned rules:");
  for (const top of dataset.topMissingRules) {
    console.log(`  - ${top.label}: gap=${top.gapRatePct}% (FAIL=${top.failCount}, WARN=${top.warnCount})`);
  }
  console.log("\nPer-rule pass rates:");
  for (const r of dataset.ruleStats) {
    console.log(
      `  - ${r.ruleId.padEnd(22)} PASS=${r.passCount} WARN=${r.warnCount} FAIL=${r.failCount} UNVERIFIED=${r.unverifiedCount} | passRate=${r.passRatePct}%`
    );
  }
  console.log(`\nWrote real benchmark dataset to ${targetFile}`);
}

main().catch((err) => {
  console.error("Benchmark scan failed:", err);
  process.exit(1);
});
