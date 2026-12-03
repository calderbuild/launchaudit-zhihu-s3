"use client";

import { useEffect, useState, useMemo } from "react";
import {
  ExternalLink,
  Search,
  BarChart3,
} from "lucide-react";
import {
  BENCHMARK_DATASET,
  computeBenchmarkComparison,
} from "@/data/benchmark-stats";
import type { BenchmarkDataset, TargetProcessor } from "@/lib/types";

export interface UserBenchmarkSite {
  score: number;
  host: string;
  origin: string;
  processor: TargetProcessor;
  auditedAt: string;
}

interface BenchmarkTabProps {
  userSite?: UserBenchmarkSite | null;
  onAuditSampleUrl?: (url: string) => void;
  onGoToSiteAudit?: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  legal: "法律条款",
  pricing: "定价透明",
  identity: "主体身份",
  risk_policy: "风控适配",
  technical: "基础可用",
};

const VERDICT_SHORT: Record<
  BenchmarkDataset["samples"][number]["overallVerdict"],
  { label: string; cls: string }
> = {
  READY: {
    label: "结构齐备",
    cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  FIX_BEFORE_SUBMIT: {
    label: "存在缺口",
    cls: "bg-amber-50 text-amber-900 border-amber-200",
  },
  HIGH_RISK_REJECT: {
    label: "高危阻断",
    cls: "bg-red-50 text-red-800 border-red-200",
  },
  INCOMPLETE_CRAWL: {
    label: "防爬受限",
    cls: "bg-slate-100 text-slate-700 border-slate-300",
  },
};

type SampleFilter = "all" | "ready" | "gaps" | "blocked";

export function BenchmarkTab({
  userSite,
  onAuditSampleUrl,
  onGoToSiteAudit,
}: BenchmarkTabProps) {
  const [dataset, setDataset] = useState<BenchmarkDataset>(BENCHMARK_DATASET);
  const [sampleFilter, setSampleFilter] = useState<SampleFilter>("all");

  useEffect(() => {
    let active = true;
    fetch("/api/benchmark")
      .then((resp) => resp.json())
      .then((json) => {
        if (!active) return;
        if (json?.ok && json.data) {
          setDataset(json.data as BenchmarkDataset);
        }
      })
      .catch(() => {
        // Keep bundled verified dataset on network hiccup
      });
    return () => {
      active = false;
    };
  }, []);

  const crawledSamples = useMemo(
    () => dataset.samples.filter((s) => s.crawledOk && !s.crawlBlocked),
    [dataset]
  );

  const userComparison = useMemo(() => {
    if (!userSite) return null;
    return computeBenchmarkComparison(userSite.score);
  }, [userSite]);

  const userPercentile = userComparison ? userComparison.percentile : null;

  const filteredSamples = useMemo(() => {
    switch (sampleFilter) {
      case "ready":
        return dataset.samples.filter((s) => !s.crawlBlocked && s.readinessScore >= 80);
      case "gaps":
        return dataset.samples.filter((s) => !s.crawlBlocked && s.readinessScore < 80);
      case "blocked":
        return dataset.samples.filter((s) => s.crawlBlocked || !s.crawledOk);
      default:
        return dataset.samples;
    }
  }, [dataset, sampleFilter]);

  const maxBucketCount = Math.max(
    1,
    ...dataset.scoreDistribution.map((b) => b.count)
  );
  const sortedRules = [...dataset.ruleStats].sort(
    (a, b) => a.passRatePct - b.passRatePct
  );

  return (
    <div className="space-y-6">
      {/* Header & Aggregate Ledger */}
      <section className="audit-sheet rounded-lg overflow-hidden">
        <div className="p-5 sm:p-6 space-y-2 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-slate-900">
              公网 SaaS 支付送审实测基准库（{dataset.totalTargets} 站样本）
            </h2>
            <span className="text-xs font-mono-num text-slate-500 shrink-0">
              实抓日期：{dataset.scannedAt} · 确定性 10 项规则
            </span>
          </div>
          <p className="text-sm text-slate-600 max-w-4xl leading-relaxed">
            {dataset.methodology}
          </p>
        </div>

        {/* 4-column hairline summary strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200 text-xs">
          <div className="p-4 sm:px-6 space-y-1">
            <div className="text-slate-500">成功抓取 / 目标站点</div>
            <div className="text-xl font-bold font-mono-num text-slate-900">
              {dataset.crawledCount}
              <span className="text-sm font-normal text-slate-500"> / {dataset.totalTargets} 站</span>
            </div>
            <div className="text-slate-500 font-mono-num">
              防爬受限 {dataset.blockedCount} 站（拒绝绕过）
            </div>
          </div>

          <div className="p-4 sm:px-6 space-y-1">
            <div className="text-slate-500">实测平均就绪分</div>
            <div className="text-xl font-bold font-mono-num text-[#1d4ed8]">
              {dataset.averageScore}
              <span className="text-sm font-normal text-slate-500"> / 100</span>
            </div>
            <div className="text-slate-500">仅统计公网可完整抓取样本</div>
          </div>

          <div className="p-4 sm:px-6 space-y-1">
            <div className="text-slate-500">实测中位就绪分</div>
            <div className="text-xl font-bold font-mono-num text-slate-900">
              {dataset.medianScore}
              <span className="text-sm font-normal text-slate-500"> / 100</span>
            </div>
            <div className="text-slate-500">半数公网独立站处于该分位以上</div>
          </div>

          <div className="p-4 sm:px-6 space-y-1 bg-blue-50/25">
            <div className="text-slate-600 font-medium">你刚体检的站点定位</div>
            {userSite ? (
              <>
                <div className="text-xl font-bold font-mono-num text-[#1d4ed8]">
                  {userSite.score}
                  <span className="text-sm font-normal text-slate-500"> 分</span>
                </div>
                <div className="text-slate-700 truncate font-mono-num" title={userSite.host}>
                  {userSite.host}
                  {userPercentile !== null ? ` · 超越约 ${userPercentile}% 样本` : ""}
                </div>
              </>
            ) : (
              <>
                <div className="text-sm font-semibold text-slate-800 pt-0.5">尚未体检你的官网</div>
                {onGoToSiteAudit && (
                  <button
                    type="button"
                    onClick={onGoToSiteAudit}
                    className="text-xs font-medium text-[#1d4ed8] hover:underline cursor-pointer"
                  >
                    前往官网送审体检并定位分位
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Continuous 0-100 Position Ruler + Distribution Buckets */}
        <div className="p-5 sm:p-6 border-t border-slate-200 bg-slate-50/50 space-y-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[#1d4ed8]" />
                <span>送审就绪分基准标尺（0–100）</span>
              </span>
              <div className="flex flex-wrap items-center gap-3 font-mono-num text-slate-600">
                <span>均值 {dataset.averageScore}</span>
                <span>中位 {dataset.medianScore}</span>
                {userSite && (
                  <span className="text-[#1d4ed8] font-semibold">
                    你的站点：{userSite.host}（{userSite.score} 分）
                  </span>
                )}
              </div>
            </div>

            {/* Linear Score Axis */}
            <div className="pt-7 pb-5 px-2">
              <div className="relative h-2.5 bg-slate-200/80 rounded-sm">
                {/* Average marker */}
                <div
                  className="absolute top-0 bottom-0 w-px bg-slate-600"
                  style={{ left: `${Math.max(0, Math.min(100, dataset.averageScore))}%` }}
                  title={`样本均值 ${dataset.averageScore} 分`}
                >
                  <span className="absolute top-3.5 -translate-x-1/2 text-[10px] font-mono-num text-slate-600 whitespace-nowrap">
                    均值 {dataset.averageScore}
                  </span>
                </div>

                {/* Benchmark site ticks */}
                {crawledSamples.map((s) => (
                  <div
                    key={s.host}
                    title={`${s.host}: ${s.readinessScore} 分`}
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-slate-500/70 border border-white"
                    style={{ left: `${Math.max(2, Math.min(98, s.readinessScore))}%` }}
                  />
                ))}

                {/* User site pin */}
                {userSite && (
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-10"
                    style={{ left: `${Math.max(3, Math.min(97, userSite.score))}%` }}
                  >
                    <div className="w-3.5 h-3.5 rounded-full bg-[#1d4ed8] border-2 border-white shadow-sm" />
                    <div
                      className={`absolute -top-7 whitespace-nowrap px-1.5 py-0.5 rounded bg-[#1d4ed8] text-white text-[10px] font-mono-num font-semibold ${
                        userSite.score < 18
                          ? "left-0"
                          : userSite.score > 82
                            ? "right-0"
                            : "-translate-x-1/2 left-1/2"
                      }`}
                    >
                      本站 {userSite.score}分
                    </div>
                  </div>
                )}
              </div>
              <div className="flex justify-between text-[10px] font-mono-num text-slate-500 mt-1">
                <span>0</span>
                <span>25</span>
                <span>50</span>
                <span>75</span>
                <span>100</span>
              </div>
            </div>
          </div>

          {/* Score Distribution Histogram Strip */}
          {dataset.scoreDistribution.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200">
              {dataset.scoreDistribution.map((b) => {
                const widthPct = Math.round((b.count / maxBucketCount) * 100);
                return (
                  <div key={b.bucket} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between font-mono-num">
                      <span className="text-slate-700 font-medium">{b.bucket} 分</span>
                      <span className="text-slate-900 font-semibold">{b.count} 站</span>
                    </div>
                    <div className="h-1.5 bg-slate-200/80 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-slate-700"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Top 3 Most Frequently Missed Redlines */}
      {dataset.topMissingRules.length > 0 && (
        <section className="audit-sheet rounded-lg overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              公网 SaaS 站最容易踩中的 Top 3 合规缺口
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              按实测样本中触发「必改阻断 + 建议补齐」的缺失率排序，也是海外支付商审核最常退件的高频雷区。
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
            {dataset.topMissingRules.slice(0, 3).map((item, idx) => (
              <div key={item.ruleId} className="p-5 sm:px-6 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono-num font-semibold text-red-800 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                    高频缺口 #{idx + 1}
                  </span>
                  <span className="font-mono-num font-bold text-base text-red-800">
                    {item.gapRatePct}%
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900">{item.label}</div>
                <div className="text-xs font-mono-num text-slate-600">
                  必改阻断 {item.failCount} 站 · 建议补齐 {item.warnCount} 站
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 10-Rule Horizontal Pass Rate Ledger */}
      <section className="audit-sheet rounded-lg overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              10 项海外支付风控规则真实通过率账本
            </h3>
            <p className="text-xs text-slate-500">
              默认按真实通过率从低到高排列，先暴露行业普遍薄弱环节
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
              通过
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
              建议补齐
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
              必改阻断
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
              未核验
            </span>
          </div>
        </div>

        <div className="divide-y divide-slate-200">
          {sortedRules.map((rule) => {
            const total = Math.max(
              1,
              rule.passCount + rule.warnCount + rule.failCount + rule.unverifiedCount
            );
            const passW = (rule.passCount / total) * 100;
            const warnW = (rule.warnCount / total) * 100;
            const failW = (rule.failCount / total) * 100;
            const unvW = (rule.unverifiedCount / total) * 100;

            return (
              <div
                key={rule.ruleId}
                className="px-5 sm:px-6 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 items-center text-xs"
              >
                <div className="md:col-span-4 flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-semibold text-slate-900">{rule.label}</span>
                  <span className="text-[11px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                    {CATEGORY_LABELS[rule.category] || rule.category}
                  </span>
                </div>

                <div className="md:col-span-5">
                  <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden flex">
                    {passW > 0 && (
                      <div
                        className="h-full bg-emerald-600"
                        style={{ width: `${passW}%` }}
                        title={`通过 ${rule.passCount} 站`}
                      />
                    )}
                    {warnW > 0 && (
                      <div
                        className="h-full bg-amber-400"
                        style={{ width: `${warnW}%` }}
                        title={`建议补齐 ${rule.warnCount} 站`}
                      />
                    )}
                    {failW > 0 && (
                      <div
                        className="h-full bg-red-600"
                        style={{ width: `${failW}%` }}
                        title={`必改阻断 ${rule.failCount} 站`}
                      />
                    )}
                    {unvW > 0 && (
                      <div
                        className="h-full bg-slate-300"
                        style={{ width: `${unvW}%` }}
                        title={`未核验 ${rule.unverifiedCount} 站`}
                      />
                    )}
                  </div>
                </div>

                <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-3 font-mono-num">
                  <span className="text-slate-500">
                    通 {rule.passCount} · 警 {rule.warnCount} · 阻 {rule.failCount}
                  </span>
                  <span
                    className={`font-bold w-12 text-right ${
                      rule.passRatePct >= 75
                        ? "text-emerald-800"
                        : rule.passRatePct >= 45
                          ? "text-amber-800"
                          : "text-red-800"
                    }`}
                  >
                    {rule.passRatePct}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Per-Site Auditable Sample Table */}
      <section className="audit-sheet rounded-lg overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              逐站公网实测样本明细表（可点击复核）
            </h3>
            <p className="text-xs text-slate-500">
              全部为公网真实域名；点击右侧按钮可直接用当前实时引擎重跑完整双源体检。
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { id: "all", label: `全部 (${dataset.samples.length})` },
                {
                  id: "ready",
                  label: `高分标杆 (${dataset.samples.filter((s) => !s.crawlBlocked && s.readinessScore >= 80).length})`,
                },
                {
                  id: "gaps",
                  label: `存在缺口 (${dataset.samples.filter((s) => !s.crawlBlocked && s.readinessScore < 80).length})`,
                },
                {
                  id: "blocked",
                  label: `防爬受限 (${dataset.samples.filter((s) => s.crawlBlocked || !s.crawledOk).length})`,
                },
              ] as { id: SampleFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSampleFilter(f.id)}
                className={`px-2.5 py-1 rounded border transition-colors cursor-pointer ${
                  sampleFilter === f.id
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-700 border-slate-200 hover:border-slate-400"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                <th className="py-2.5 pl-6 pr-3 font-semibold w-[22%]">实测站点与类目</th>
                <th className="py-2.5 px-3 font-semibold w-[11%]">抓取页数</th>
                <th className="py-2.5 px-3 font-semibold w-[11%]">就绪分</th>
                <th className="py-2.5 px-3 font-semibold w-[13%]">状态印章</th>
                <th className="py-2.5 px-3 font-semibold w-[13%]">通 / 警 / 阻</th>
                <th className="py-2.5 px-3 font-semibold">缺失与风险摘要</th>
                <th className="py-2.5 pl-3 pr-6 font-semibold text-right w-[10%]">实时复检</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredSamples.map((s) => {
                const v = VERDICT_SHORT[s.overallVerdict] || VERDICT_SHORT.FIX_BEFORE_SUBMIT;
                return (
                  <tr key={s.host} className="bg-white hover:bg-slate-50/70">
                    <td className="py-3 pl-6 pr-3 align-top">
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono-num font-semibold text-slate-900 hover:text-[#1d4ed8] inline-flex items-center gap-1"
                      >
                        <span>{s.host}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                      <div className="text-[11px] text-slate-500 mt-0.5">{s.segment}</div>
                    </td>
                    <td className="py-3 px-3 align-top font-mono-num text-slate-700">
                      {s.crawlBlocked ? "防爬拦截" : `${s.pagesOkCount} / ${s.pagesTotalCount} 页`}
                    </td>
                    <td className="py-3 px-3 align-top font-mono-num font-bold text-sm text-slate-900">
                      {s.crawlBlocked ? "—" : `${s.readinessScore}`}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold border rounded whitespace-nowrap ${v.cls}`}
                      >
                        {v.label}
                      </span>
                    </td>
                    <td className="py-3 px-3 align-top font-mono-num text-slate-700 whitespace-nowrap">
                      {s.passCount} / {s.warnCount} / {s.failCount}
                    </td>
                    <td className="py-3 px-3 align-top text-slate-600 leading-relaxed">
                      {s.crawlBlocked
                        ? "触发防爬挑战或无公网正文，按诚实边界不绕过"
                        : s.missingRules.length > 0
                          ? s.missingRules.join("、")
                          : "全部核心规则通过"}
                      {s.footerDeadLinkCount > 0 && (
                        <span className="ml-1.5 text-[11px] font-mono-num text-amber-800">
                          （页脚空链 {s.footerDeadLinkCount}）
                        </span>
                      )}
                    </td>
                    <td className="py-3 pl-3 pr-6 align-top text-right">
                      {onAuditSampleUrl && (
                        <button
                          type="button"
                          onClick={() => onAuditSampleUrl(s.url)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] bg-white border border-slate-300 hover:border-[#1d4ed8] rounded cursor-pointer whitespace-nowrap"
                        >
                          <Search className="w-3 h-3" />
                          <span>实抓</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile List */}
        <div className="md:hidden divide-y divide-slate-200">
          {filteredSamples.map((s) => {
            const v = VERDICT_SHORT[s.overallVerdict] || VERDICT_SHORT.FIX_BEFORE_SUBMIT;
            return (
              <div key={s.host} className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono-num font-semibold text-sm text-slate-900 hover:text-[#1d4ed8] inline-flex items-center gap-1"
                    >
                      <span className="truncate">{s.host}</span>
                      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                    </a>
                    <div className="text-[11px] text-slate-500">
                      {s.segment} ·{" "}
                      {s.crawlBlocked ? "防爬拦截" : `实抓 ${s.pagesOkCount}/${s.pagesTotalCount} 页`}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono-num font-bold text-base text-slate-900 leading-none">
                      {s.crawlBlocked ? "—" : `${s.readinessScore}分`}
                    </div>
                    <span
                      className={`mt-1 inline-flex items-center px-1.5 py-0.5 text-[11px] font-semibold border rounded ${v.cls}`}
                    >
                      {v.label}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span className="font-mono-num">
                    通 {s.passCount} · 警 {s.warnCount} · 阻 {s.failCount}
                  </span>
                  {onAuditSampleUrl && (
                    <button
                      type="button"
                      onClick={() => onAuditSampleUrl(s.url)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#1d4ed8] bg-white border border-slate-300 rounded cursor-pointer"
                    >
                      <Search className="w-3 h-3" />
                      <span>实时重跑</span>
                    </button>
                  )}
                </div>

                <p className="text-slate-600 leading-relaxed">
                  {s.crawlBlocked
                    ? "触发防爬挑战或无公网正文，按诚实边界不绕过"
                    : s.missingRules.length > 0
                      ? `缺口：${s.missingRules.join("、")}`
                      : "全部核心规则通过"}
                </p>
              </div>
            );
          })}
        </div>

        <div className="px-5 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-500">
          实测口径说明：样本均在 {dataset.scannedAt} 通过同一套 SSRF 防护确定性多页抓取器扫描（统一基准画像：中国大陆独立开发者 / AI SaaS / MoR 基准口径，不消耗大模型配额）；遇到 Cloudflare/防爬挑战一律诚实记录为「防爬受限」，绝不绕过。
        </div>
      </section>
    </div>
  );
}
