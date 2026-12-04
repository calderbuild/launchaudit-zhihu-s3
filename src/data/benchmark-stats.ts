import type { BenchmarkComparison } from "../lib/types";
import { BENCHMARK_DATASET } from "./benchmark-snapshot";

export { BENCHMARK_DATASET };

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
    rankLabel = `位于头部成熟 SaaS 梯队（超过 ${percentile}% 实测样本站）`;
  } else if (score >= BENCHMARK_DATASET.averageScore) {
    rankLabel = `高于实测样本均值 ${BENCHMARK_DATASET.averageScore} 分（超过 ${percentile}% 实测样本站）`;
  } else if (score >= 60) {
    rankLabel = `低于实测样本均值 ${BENCHMARK_DATASET.averageScore} 分（超过 ${percentile}% 实测样本站，建议补齐缺失项）`;
  } else {
    rankLabel = `显著落后于成熟 SaaS 基准均值 ${BENCHMARK_DATASET.averageScore} 分（超过 ${percentile}% 实测样本站，高拒审风险）`;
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
