"use client";

import type { CheckSeverity, VerdictStatus } from "@/lib/types";

export function VerdictStamp({ status }: { status: VerdictStatus }) {
  const map: Record<VerdictStatus, { label: string; cls: string }> = {
    VALID: {
      label: "仍然有效",
      cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
    },
    OUTDATED: {
      label: "已过时 · 新规推翻",
      cls: "bg-red-50 text-red-800 border-red-200",
    },
    CAVEAT: {
      label: "存在隐性坑",
      cls: "bg-amber-50 text-amber-900 border-amber-200",
    },
    UNVERIFIED: {
      label: "证据不足 · 需人工核验",
      cls: "bg-slate-100 text-slate-700 border-slate-300",
    },
  };
  const cfg = map[status];
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-semibold border rounded ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function CheckStamp({ status }: { status: CheckSeverity }) {
  const map: Record<CheckSeverity, { label: string; cls: string }> = {
    PASS: {
      label: "通过",
      cls: "bg-emerald-50 text-emerald-800 border-emerald-200",
    },
    FAIL: {
      label: "必改阻断",
      cls: "bg-red-50 text-red-800 border-red-200",
    },
    WARN: {
      label: "建议补齐",
      cls: "bg-amber-50 text-amber-900 border-amber-200",
    },
    UNVERIFIED: {
      label: "未核验",
      cls: "bg-slate-100 text-slate-700 border-slate-300",
    },
  };
  const cfg = map[status];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold border rounded shrink-0 ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function AgencyAdStamp({ signals }: { signals: string[] }) {
  return (
    <span
      title={signals.length > 0 ? `命中信号：${signals.join("、")}` : "检测到离岸代办推广特征"}
      className="inline-flex items-center px-2 py-0.5 text-xs font-medium border rounded bg-purple-50 text-purple-800 border-purple-200"
    >
      疑似中介软文{signals.length > 0 ? `（${signals[0]}）` : ""}
    </span>
  );
}
