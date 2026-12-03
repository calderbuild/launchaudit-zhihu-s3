"use client";

import { useState, useEffect, useCallback } from "react";
import {
  FileSearch,
  ExternalLink,
  AlertTriangle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldAlert,
  BookOpenCheck,
  Filter,
} from "lucide-react";
import { CLAIM_PRESETS } from "@/data/preset-audits";
import type { ClaimVerifyResponse, ReasoningEngine } from "@/lib/types";
import { AgencyAdStamp, VerdictStamp } from "./VerdictBadge";

interface ClaimCheckTabProps {
  externalClaim: { text: string; seq: number } | null;
}

const ENGINE_LABELS: Record<ReasoningEngine, string> = {
  deepseek_flash: "DeepSeek Flash 结构化深度研判",
  deepseek_v4_pro: "DeepSeek V4 Pro 深度研判",
  zhida: "知乎直答 zhida-fast-1p5",
  deepseek_fallback: "DeepSeek 降级兜底",
  deterministic_only: "确定性双源规则",
};

export function ClaimCheckTab({ externalClaim }: ClaimCheckTabProps) {
  const [claim, setClaim] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ClaimVerifyResponse | null>(null);
  const [showAgencyAds, setShowAgencyAds] = useState(false);

  const runVerify = useCallback(async (inputClaim: string) => {
    const trimmed = inputClaim.trim();
    if (trimmed.length < 4) {
      setError("请输入至少 4 个字的出海攻略说法、代办宣传语或政策疑问。");
      return;
    }
    setError(null);
    setLoading(true);
    setShowAgencyAds(false);
    try {
      const resp = await fetch("/api/verify-claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claim: trimmed }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setError(json.error || "核查失败，请稍后重试。");
        return;
      }
      setResult(json.data);
    } catch (e) {
      setError(
        e instanceof Error ? `请求中断（${e.message}），请确认网络后重试。` : "请求中断，请重试。"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (externalClaim && externalClaim.text) {
      setClaim(externalClaim.text);
      runVerify(externalClaim.text);
    }
  }, [externalClaim, runVerify]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    runVerify(claim);
  }

  const cleanZhihu = result ? result.zhihuEvidence.filter((z) => !z.isAgencySoftAd) : [];
  const agencyZhihu = result ? result.zhihuEvidence.filter((z) => z.isAgencySoftAd) : [];

  const agencyRatioPct = result
    ? typeof result.agencyRatioPct === "number"
      ? result.agencyRatioPct
      : result.zhihuEvidence.length > 0
        ? Math.round((result.agencyFilteredCount / result.zhihuEvidence.length) * 100)
        : 0
    : 0;

  const officialPrimaryCount = result
    ? typeof result.officialPrimaryCount === "number"
      ? result.officialPrimaryCount
      : result.globalEvidence.filter((g) => g.isOfficialPrimary).length
    : 0;

  return (
    <div className="space-y-6">
      <section className="audit-sheet rounded-lg p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900">出海攻略对抗打假</h2>
          <p className="text-sm text-slate-600 max-w-3xl">
            把知乎旧帖、小红书教程或离岸代办的“包过承诺”贴进来：系统并行拉取知乎社区实测与海外监管机构（IRS / FinCEN /
            Stripe / Paddle / IRD / 税务总局）一手条款，自动标紫降权代办软文并量化软文污染率；证据不足时诚实返回「未核验」，不编造结论。
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <label htmlFor="claim-textarea" className="sr-only">
            待核验的出海攻略说法
          </label>
          <textarea
            id="claim-textarea"
            rows={3}
            value={claim}
            onChange={(e) => setClaim(e.target.value)}
            disabled={loading}
            placeholder="例如：2026年注册美国怀俄明LLC成立30天内必须强制向FinCEN申报BOI，不报每天罚500美元……"
            className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:border-[#1d4ed8]"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">一键核查样例：</span>
              {CLAIM_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setClaim(p.claim);
                    runVerify(p.claim);
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded transition-colors cursor-pointer disabled:opacity-50"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-60 rounded transition-colors shrink-0 cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSearch className="w-4 h-4" />}
              {loading ? "双源对撞中" : "启动双源对抗核查"}
            </button>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 text-sm bg-red-50 border border-red-200 rounded text-red-900"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {result && (
        <article className="audit-sheet rounded-lg overflow-hidden">
          {/* Verdict Header */}
          <div className="p-5 sm:p-6 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <VerdictStamp status={result.verdict} />
                <span className="text-xs font-mono-num text-slate-500">
                  引擎：{ENGINE_LABELS[result.reasoningEngine] || result.reasoningEngine}
                </span>
                {result.cached && (
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                    15 分钟内缓存命中
                  </span>
                )}
              </div>
              {result.agencyFilteredCount > 0 && (
                <span className="text-xs px-2.5 py-0.5 rounded border bg-purple-50 text-purple-800 border-purple-200 font-medium font-mono-num">
                  代办软文污染率 {agencyRatioPct}% · 隔离 {result.agencyFilteredCount} 条
                </span>
              )}
            </div>

            <h3 className="text-lg font-bold text-slate-900">{result.verdictHeadline}</h3>
            <p className="text-xs text-slate-500">原说法：「{result.claim}」</p>
          </div>

          {/* Dual-Source Transparency & Agency Pollution Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-white text-xs">
            <div className="p-4 sm:px-6 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-purple-700 shrink-0" />
                  <span>知乎检索代办软文污染率</span>
                </span>
                <span
                  className={`font-mono-num font-bold text-base ${
                    agencyRatioPct >= 30
                      ? "text-purple-800"
                      : agencyRatioPct > 0
                        ? "text-amber-800"
                        : "text-emerald-800"
                  }`}
                >
                  {agencyRatioPct}%
                </span>
              </div>
              <div className="h-1.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                <div
                  className={agencyRatioPct > 0 ? "h-full bg-purple-700" : "h-full bg-emerald-600"}
                  style={{ width: `${Math.max(agencyRatioPct > 0 ? 4 : 0, Math.min(100, agencyRatioPct))}%` }}
                />
              </div>
              <div className="text-slate-500 font-mono-num">
                知乎召回 {result.zhihuEvidence.length} 篇，隔离 {result.agencyFilteredCount} 篇离岸代办推广
              </div>
            </div>

            <div className="p-4 sm:px-6 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <BookOpenCheck className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
                  <span>海外官方一手源命中</span>
                </span>
                <span className="font-mono-num font-bold text-base text-[#1d4ed8]">
                  {officialPrimaryCount}
                  <span className="text-xs font-normal text-slate-500"> 份</span>
                </span>
              </div>
              <div className="text-slate-600 font-mono-num">
                海外总检索 {result.globalEvidence.length} 条中命中政府/监管/支付商官方原文
              </div>
            </div>

            <div className="p-4 sm:px-6 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  <span>参与裁决纯净实测</span>
                </span>
                <span className="font-mono-num font-bold text-base text-slate-900">
                  {cleanZhihu.length}
                  <span className="text-xs font-normal text-slate-500"> 篇</span>
                </span>
              </div>
              <div className="text-slate-600">
                已滤除引流软文后与海外一手条款交叉核验
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 bg-slate-50/50 text-sm">
            <div className="p-5 sm:px-6 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">时间差与规则变化</div>
              <p className="text-slate-800 leading-relaxed">{result.staleDelta}</p>
            </div>
            <div className="p-5 sm:px-6 space-y-1.5">
              <div className="text-xs font-semibold text-[#1d4ed8]">2026 可执行动作</div>
              <p className="text-slate-900 font-medium leading-relaxed">{result.actionableAdvice}</p>
            </div>
          </div>

          {/* Structured Counter-Evidence Points */}
          {result.counterEvidencePoints && result.counterEvidencePoints.length > 0 && (
            <div className="border-t border-slate-200 bg-white">
              <div className="px-5 sm:px-6 py-3 bg-slate-50/60 border-b border-slate-200 text-xs font-semibold text-slate-800">
                逐条一手证据反证拆解（共 {result.counterEvidencePoints.length} 条）
              </div>
              <div className="divide-y divide-slate-200">
                {result.counterEvidencePoints.map((cp, idx) => (
                  <div key={idx} className="px-5 sm:px-6 py-3.5 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                        {cp.date || "最新口径"}
                      </span>
                      <span className="font-semibold text-[#1d4ed8]">{cp.source}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 leading-relaxed">{cp.point}</p>
                    <p className="text-slate-600 leading-relaxed">
                      <span className="font-semibold text-slate-800">实操影响：</span>
                      {cp.implication}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="px-5 sm:px-6 py-3 border-t border-slate-200 bg-white flex items-start gap-2 text-xs text-slate-600">
            <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <span>{result.honestNote}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 border-t border-slate-200">
            <div className="p-5 sm:p-6 space-y-4">
              <div className="text-xs font-semibold text-slate-800">
                知乎社区原声（纯净实测 {cleanZhihu.length} 条）
              </div>
              {cleanZhihu.length === 0 ? (
                <p className="text-xs text-slate-500">
                  本次检索未命中可信的非推广知乎原帖。
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {cleanZhihu.map((item, idx) => (
                    <li key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-semibold text-slate-900 hover:text-[#1d4ed8] inline-flex items-start gap-1"
                      >
                        <span>{item.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 text-slate-400" />
                      </a>
                      <div className="text-xs text-slate-500 font-mono-num">
                        {item.author} · {item.editDate || "日期未知"} · {item.voteUpCount} 赞
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{item.snippet}</p>
                    </li>
                  ))}
                </ul>
              )}

              {agencyZhihu.length > 0 && (
                <div className="pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowAgencyAds((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-purple-800 hover:underline cursor-pointer"
                  >
                    {showAgencyAds ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>
                      {showAgencyAds ? "收起" : "展开"}已自动标紫降权的 {agencyZhihu.length} 条疑似代办软文
                    </span>
                  </button>
                  {showAgencyAds && (
                    <ul className="mt-3 space-y-2.5">
                      {agencyZhihu.map((ad, idx) => (
                        <li
                          key={idx}
                          className="p-3 rounded bg-purple-50/40 border border-purple-200/80 space-y-1 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <AgencyAdStamp signals={ad.agencySignals} />
                            <a
                              href={ad.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-slate-800 hover:text-[#1d4ed8]"
                            >
                              {ad.title}
                            </a>
                          </div>
                          <div className="text-slate-500 font-mono-num">
                            {ad.author} · {ad.editDate || "日期未知"}
                          </div>
                          <p className="text-slate-600 line-clamp-2">{ad.snippet}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="p-5 sm:p-6 space-y-4 bg-blue-50/15">
              <div className="text-xs font-semibold text-[#1d4ed8]">
                海外官方与权威一手源（共 {result.globalEvidence.length} 条，一手源 {officialPrimaryCount} 份）
              </div>
              {result.globalEvidence.length === 0 ? (
                <p className="text-xs text-slate-500">
                  海外官方权威域名下未检索到直接支持该说法的公开文件，系统已按诚实边界降级。
                </p>
              ) : (
                <ul className="divide-y divide-slate-200/70">
                  {result.globalEvidence.map((item, idx) => (
                    <li key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.isOfficialPrimary && (
                          <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-blue-50 text-[#1d4ed8] border border-blue-200">
                            官方一手源
                          </span>
                        )}
                        <span className="text-xs font-mono-num text-slate-500">{item.host}</span>
                      </div>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-semibold text-slate-900 hover:text-[#1d4ed8] inline-flex items-start gap-1"
                      >
                        <span>{item.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 text-slate-400" />
                      </a>
                      <div className="text-xs text-slate-500 font-mono-num">
                        {item.editDate || "日期未知"} · 权威度 {item.authorityLevel}
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed line-clamp-3">{item.snippet}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
