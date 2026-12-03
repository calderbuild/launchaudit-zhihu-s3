"use client";

import { useState } from "react";
import { History, Trash2, ArrowUpRight, ArrowDownRight, Minus, ChevronDown, ChevronUp, RotateCcw } from "lucide-react";
import type { FounderProfile, SiteAuditResponse, TargetProcessor } from "@/lib/types";

const STORAGE_KEY = "launchaudit.site_history.v1";
const MAX_HISTORY_ITEMS = 12;

export interface AuditHistoryEntry {
  id: string;
  targetUrl: string;
  normalizedOrigin: string;
  host: string;
  auditedAt: string;
  readinessScore: number;
  overallVerdict: SiteAuditResponse["overallVerdict"];
  targetProcessor: TargetProcessor;
  failCount: number;
  warnCount: number;
  passCount: number;
  profile: FounderProfile;
  snapshot?: SiteAuditResponse;
}

export interface AuditDiffSummary {
  previousAuditedAt: string;
  previousScore: number;
  currentScore: number;
  scoreDelta: number;
  previousFailCount: number;
  currentFailCount: number;
  blockersEliminated: number;
  previousProcessor: TargetProcessor;
  currentProcessor: TargetProcessor;
  totalAuditsForDomain: number;
}

const PROCESSOR_SHORT_LABELS: Record<TargetProcessor, string> = {
  paddle: "Paddle",
  stripe: "Stripe",
  lemonsqueezy: "Lemon Squeezy",
  creem: "Creem",
};

function extractHost(originOrUrl: string): string {
  try {
    return new URL(originOrUrl).host;
  } catch {
    return originOrUrl.replace(/^https?:\/\//, "").split("/")[0] || originOrUrl;
  }
}

export function formatShortTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${mm}-${dd} ${hh}:${min}`;
  } catch {
    return iso.slice(0, 16);
  }
}

export function loadAuditHistory(): AuditHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AuditHistoryEntry =>
          item &&
          typeof item.id === "string" &&
          typeof item.normalizedOrigin === "string" &&
          typeof item.readinessScore === "number"
      )
      .slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function persistHistory(entries: AuditHistoryEntry[]): void {
  if (typeof window === "undefined") return;
  const trimmed = entries.slice(0, MAX_HISTORY_ITEMS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Storage quota exceeded: keep snapshots only for the latest 3 items
    try {
      const compact = trimmed.map((entry, idx) =>
        idx < 3 ? entry : { ...entry, snapshot: undefined }
      );
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Last resort: drop all snapshots
      try {
        const metaOnly = trimmed.map((entry) => ({ ...entry, snapshot: undefined }));
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(metaOnly));
      } catch {
        // Ignore when storage is blocked (e.g. strict privacy mode)
      }
    }
  }
}

export function computeDiffForResult(
  history: AuditHistoryEntry[],
  currentResult: SiteAuditResponse,
  currentProcessor: TargetProcessor
): AuditDiffSummary | null {
  const sameDomain = history.filter(
    (entry) =>
      entry.normalizedOrigin === currentResult.normalizedOrigin &&
      entry.auditedAt !== currentResult.auditedAt
  );
  if (sameDomain.length === 0) return null;

  const prev = sameDomain[0];
  const currentFailCount = currentResult.checks.filter((c) => c.status === "FAIL").length;

  return {
    previousAuditedAt: prev.auditedAt,
    previousScore: prev.readinessScore,
    currentScore: currentResult.readinessScore,
    scoreDelta: currentResult.readinessScore - prev.readinessScore,
    previousFailCount: prev.failCount,
    currentFailCount,
    blockersEliminated: prev.failCount - currentFailCount,
    previousProcessor: prev.targetProcessor,
    currentProcessor,
    totalAuditsForDomain: sameDomain.length + 1,
  };
}

export function saveAuditToHistory(
  existing: AuditHistoryEntry[],
  result: SiteAuditResponse,
  profile: FounderProfile
): { entries: AuditHistoryEntry[]; diff: AuditDiffSummary | null } {
  const failCount = result.checks.filter((c) => c.status === "FAIL").length;
  const warnCount = result.checks.filter((c) => c.status === "WARN").length;
  const passCount = result.checks.filter((c) => c.status === "PASS").length;

  const diff = computeDiffForResult(existing, result, profile.targetProcessor);

  const entry: AuditHistoryEntry = {
    id: `${result.normalizedOrigin}::${result.auditedAt}::${Math.random().toString(36).slice(2, 6)}`,
    targetUrl: result.targetUrl,
    normalizedOrigin: result.normalizedOrigin,
    host: extractHost(result.normalizedOrigin),
    auditedAt: result.auditedAt,
    readinessScore: result.readinessScore,
    overallVerdict: result.overallVerdict,
    targetProcessor: profile.targetProcessor,
    failCount,
    warnCount,
    passCount,
    profile: { ...profile },
    snapshot: result,
  };

  const next = [entry, ...existing].slice(0, MAX_HISTORY_ITEMS);
  persistHistory(next);
  return { entries: next, diff };
}

export function removeAuditHistoryEntry(
  existing: AuditHistoryEntry[],
  id: string
): AuditHistoryEntry[] {
  const next = existing.filter((e) => e.id !== id);
  persistHistory(next);
  return next;
}

export function clearAllAuditHistory(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

interface AuditHistoryBarProps {
  entries: AuditHistoryEntry[];
  activeOrigin?: string;
  activeAuditedAt?: string;
  loading: boolean;
  onSelectEntry: (entry: AuditHistoryEntry) => void;
  onReauditEntry: (entry: AuditHistoryEntry) => void;
  onRemoveEntry: (id: string) => void;
  onClearAll: () => void;
}

export function AuditHistoryBar({
  entries,
  activeOrigin,
  activeAuditedAt,
  loading,
  onSelectEntry,
  onReauditEntry,
  onRemoveEntry,
  onClearAll,
}: AuditHistoryBarProps) {
  const [expanded, setExpanded] = useState(false);

  if (entries.length === 0) return null;

  const visibleEntries = expanded ? entries : entries.slice(0, 4);

  // Map each entry to its immediate prior record for the same normalizedOrigin
  const prevByEntryId = new Map<string, AuditHistoryEntry>();
  for (let i = 0; i < entries.length; i++) {
    const cur = entries[i];
    for (let j = i + 1; j < entries.length; j++) {
      if (entries[j].normalizedOrigin === cur.normalizedOrigin) {
        prevByEntryId.set(cur.id, entries[j]);
        break;
      }
    }
  }

  return (
    <section
      aria-label="历史体检账本"
      className="audit-sheet rounded-lg overflow-hidden no-print"
    >
      <div className="px-4 sm:px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <History className="w-3.5 h-3.5 text-[#1d4ed8] shrink-0" />
          <span className="font-semibold text-slate-900">历史体检账本</span>
          <span className="font-mono-num text-slate-500">
            本地已留存 {entries.length} / {MAX_HISTORY_ITEMS} 条 · 同域名复检自动计算分差
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {entries.length > 4 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[#1d4ed8] hover:underline cursor-pointer"
            >
              <span>{expanded ? "收起记录" : `展开全部 ${entries.length} 条`}</span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1 text-slate-500 hover:text-red-700 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>清空账本</span>
          </button>
        </div>
      </div>

      <div className="divide-y divide-slate-200">
        {visibleEntries.map((entry) => {
          const isCurrent =
            activeOrigin === entry.normalizedOrigin && activeAuditedAt === entry.auditedAt;
          const prev = prevByEntryId.get(entry.id);
          const scoreDelta = prev ? entry.readinessScore - prev.readinessScore : null;
          const blockersEliminated = prev ? prev.failCount - entry.failCount : null;

          const scoreTone =
            entry.readinessScore >= 80
              ? "text-emerald-800"
              : entry.readinessScore >= 55
                ? "text-amber-800"
                : "text-red-800";

          return (
            <div
              key={entry.id}
              className={`px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs transition-colors ${
                isCurrent ? "bg-blue-50/40" : "bg-white hover:bg-slate-50/70"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectEntry(entry)}
                disabled={loading}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-left min-w-0 flex-1 cursor-pointer disabled:opacity-50"
              >
                <span className={`font-mono-num font-bold text-sm w-9 shrink-0 ${scoreTone}`}>
                  {entry.readinessScore}分
                </span>
                <span className="font-mono-num font-semibold text-slate-900 truncate max-w-[200px] sm:max-w-[260px]">
                  {entry.host}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                  {PROCESSOR_SHORT_LABELS[entry.targetProcessor]}
                </span>
                <span className="font-mono-num text-slate-600 shrink-0">
                  必改 {entry.failCount}
                </span>
                {scoreDelta !== null && (
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono-num font-medium shrink-0 ${
                      scoreDelta > 0
                        ? "text-emerald-700"
                        : scoreDelta < 0
                          ? "text-red-700"
                          : "text-slate-500"
                    }`}
                  >
                    {scoreDelta > 0 ? (
                      <ArrowUpRight className="w-3 h-3" />
                    ) : scoreDelta < 0 ? (
                      <ArrowDownRight className="w-3 h-3" />
                    ) : (
                      <Minus className="w-3 h-3" />
                    )}
                    {scoreDelta > 0 ? `+${scoreDelta}分` : scoreDelta < 0 ? `${scoreDelta}分` : "持平"}
                    {blockersEliminated !== null && blockersEliminated > 0
                      ? ` · 消 ${blockersEliminated} 阻断`
                      : ""}
                  </span>
                )}
                <span className="font-mono-num text-slate-500 shrink-0">
                  {formatShortTimestamp(entry.auditedAt)}
                </span>
                {isCurrent && (
                  <span className="text-[11px] font-medium text-[#1d4ed8]">当前查看</span>
                )}
              </button>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onSelectEntry(entry)}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-400 rounded cursor-pointer disabled:opacity-50"
                >
                  {entry.snapshot ? "回看" : "载入"}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => onReauditEntry(entry)}
                  title="以相同参数重新实抓复检并对比分差"
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1d4ed8] bg-white border border-slate-200 hover:border-[#1d4ed8] rounded cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>复检</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveEntry(entry.id)}
                  aria-label={`删除 ${entry.host} 的历史记录`}
                  className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function AuditDiffBanner({ diff }: { diff: AuditDiffSummary | null }) {
  if (!diff) return null;

  const improved = diff.scoreDelta > 0 || diff.blockersEliminated > 0;
  const regressed = diff.scoreDelta < 0 || diff.blockersEliminated < 0;

  const tone = improved
    ? "bg-emerald-50/70 border-emerald-200 text-emerald-950"
    : regressed
      ? "bg-amber-50/80 border-amber-200 text-amber-950"
      : "bg-slate-50 border-slate-200 text-slate-800";

  const deltaLabel =
    diff.scoreDelta > 0
      ? `较上次提升 +${diff.scoreDelta} 分`
      : diff.scoreDelta < 0
        ? `较上次下降 ${Math.abs(diff.scoreDelta)} 分`
        : "与上次得分持平";

  const blockerLabel =
    diff.blockersEliminated > 0
      ? `消除 ${diff.blockersEliminated} 项必改阻断`
      : diff.blockersEliminated < 0
        ? `新增 ${Math.abs(diff.blockersEliminated)} 项必改阻断`
        : `必改阻断维持 ${diff.currentFailCount} 项`;

  return (
    <div className={`px-5 sm:px-6 py-3 border-t text-xs flex flex-wrap items-center justify-between gap-2 ${tone}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">
          同域名复检分差对比（第 {diff.totalAuditsForDomain} 次记录）：
        </span>
        <span className="font-mono-num font-bold">
          {deltaLabel}（{diff.previousScore} → {diff.currentScore}）
        </span>
        <span className="text-slate-400">·</span>
        <span className="font-mono-num font-semibold">{blockerLabel}</span>
      </div>
      <div className="font-mono-num text-slate-600">
        对比基线：{formatShortTimestamp(diff.previousAuditedAt)}（{PROCESSOR_SHORT_LABELS[diff.previousProcessor]}）
      </div>
    </div>
  );
}
