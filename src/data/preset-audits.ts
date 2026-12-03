import type { FounderProfile } from "@/lib/types";

export interface SiteAuditPreset {
  id: string;
  label: string;
  description: string;
  url: string;
  profile: FounderProfile;
}

export const SITE_AUDIT_PRESETS: SiteAuditPreset[] = [
  {
    id: "preset-linear",
    label: "样例 A：成熟海外 SaaS 标杆（linear.app）",
    description: "测试高完整度 SaaS 站如何通过 HTTPS、Pricing、Terms、Privacy 与页脚合规检查",
    url: "https://linear.app",
    profile: {
      residency: "mainland_cn",
      hasSsn: false,
      category: "dev_tool",
      monthlyRevenueUsd: 800,
      targetProcessor: "paddle",
    },
  },
  {
    id: "preset-example-early",
    label: "样例 B：典型早期独立站（example.com + 大陆直冲 Stripe）",
    description: "模拟 0 流水中国开发者未补齐条款页、拟直接注册美国 LLC 接 Stripe 的高危拒审场景",
    url: "https://example.com",
    profile: {
      residency: "mainland_cn",
      hasSsn: false,
      category: "ai_saas",
      monthlyRevenueUsd: 0,
      targetProcessor: "stripe",
    },
  },
];

export const CLAIM_PRESETS: { id: string; label: string; claim: string }[] = [
  {
    id: "claim-boi",
    label: "BOI 强制申报恐慌",
    claim: "2026年注册美国怀俄明LLC成立30天内必须强制向FinCEN申报BOI，不报每天罚500美元且会被Stripe封号",
  },
  {
    id: "claim-5472",
    label: "免税州零营收免报税",
    claim: "注册美国怀俄明州单人LLC只要当年0营收，就完全不用给IRS报任何税表，没有任何罚款风险",
  },
  {
    id: "claim-stripe-agency",
    label: "98%过审代办攻略",
    claim: "中国大陆独立开发者花200美元注册怀俄明LLC再找代理办EIN，就能98%丝滑开通美区Stripe收美元",
  },
  {
    id: "claim-unverified-test",
    label: "诚实降级测试（冷门无据）",
    claim: "2026年南极洲麦克默多站推出独立开发者AI软件专项免税数字游民签证补贴",
  },
];
