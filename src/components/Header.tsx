"use client";

import { ShieldCheck, FileSearch, Radar, BarChart3, Calculator } from "lucide-react";

export type WorkbenchTab = "site-audit" | "claim-check" | "radar" | "benchmark" | "tco-ledger";

interface HeaderProps {
  activeTab: WorkbenchTab;
  onChangeTab: (tab: WorkbenchTab) => void;
  zhihuOnline: boolean | null;
  quotaLabel: string;
}

const TABS: { id: WorkbenchTab; label: string; shortLabel: string; icon: typeof ShieldCheck }[] = [
  { id: "site-audit", label: "官网送审体检", shortLabel: "送审体检", icon: ShieldCheck },
  { id: "claim-check", label: "攻略对抗打假", shortLabel: "攻略打假", icon: FileSearch },
  { id: "radar", label: "2026 失效雷达", shortLabel: "失效雷达", icon: Radar },
  { id: "benchmark", label: "实测基准库", shortLabel: "实测基准", icon: BarChart3 },
  { id: "tco-ledger", label: "成本与报税日历", shortLabel: "成本账本", icon: Calculator },
];

export function Header({ activeTab, onChangeTab, zhihuOnline, quotaLabel }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 no-print">
      <div className="max-w-6xl mx-auto px-3 sm:px-6">
        <div className="h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-8 h-8 rounded bg-[#1d4ed8] text-white font-mono-num text-sm font-bold flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              LA
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-base font-bold tracking-tight text-slate-900 truncate">出海对账台</span>
                <span className="text-xs font-mono-num text-slate-500 hidden sm:inline">LaunchAudit</span>
              </div>
              <p className="text-xs text-slate-500 truncate hidden md:block">
                知乎内行实测 × 海外官方条款 × 官网实抓排雷
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs shrink-0 max-w-[58%] sm:max-w-none">
            <span
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded border min-w-0 ${
                zhihuOnline === true
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : zhihuOnline === false
                    ? "bg-amber-50 border-amber-200 text-amber-900"
                    : "bg-slate-50 border-slate-200 text-slate-600"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  zhihuOnline === true ? "bg-emerald-600" : zhihuOnline === false ? "bg-amber-600" : "bg-slate-400"
                }`}
              />
              <span className="hidden sm:inline shrink-0">知乎开放平台</span>
              <span className="font-mono-num truncate">{quotaLabel}</span>
            </span>
          </div>
        </div>

        <nav aria-label="主工作台导航" className="grid grid-cols-5 sm:flex sm:gap-1 -mb-px">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                aria-current={active ? "page" : undefined}
                className={`inline-flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1 sm:gap-1.5 px-1 sm:px-3 md:px-3.5 py-2 sm:py-2.5 text-[11px] sm:text-xs md:text-sm font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "border-[#1d4ed8] text-[#1d4ed8]"
                    : "border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300"
                }`}
              >
                <Icon className="w-3.5 h-3.5 md:w-4 md:h-4 shrink-0" />
                <span className="hidden md:inline">{t.label}</span>
                <span className="md:hidden leading-none">{t.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
