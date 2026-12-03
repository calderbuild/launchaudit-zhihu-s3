import type { TcoRouteResult } from "./types";

export interface TcoInput {
  monthlyRevenueUsd: number;
  avgOrderUsd: number;
  isAiCategory: boolean;
  hasUsBankOrPartner: boolean;
}

/**
 * Deterministic 3-year Total Cost of Ownership (TCO) model for mainland-China
 * solo indie developers comparing MoR vs US Wyoming LLC vs Hong Kong Ltd.
 * All numbers are explicit, transparent assumptions (never LLM hallucinations).
 */
export function calculateTcoRoutes(input: TcoInput): TcoRouteResult[] {
  const mrr = Math.max(0, Number.isFinite(input.monthlyRevenueUsd) ? input.monthlyRevenueUsd : 0);
  const aov = Math.max(1, Number.isFinite(input.avgOrderUsd) ? input.avgOrderUsd : 19);
  const annualRev = mrr * 12;
  const annualOrders = annualRev / aov;

  // 1. MoR Light (Creem / Polar) — ~4% + $0.40/tx, $0 entity fixed cost
  const morLightAnnualFee = annualRev * 0.04 + annualOrders * 0.4;
  const morLightY1 = Math.round(morLightAnnualFee);
  const morLightY3 = Math.round(morLightAnnualFee * 3);

  // 2. MoR Standard (Paddle / Lemon Squeezy) — 5% + $0.50/tx, handles global VAT/sales tax
  const paddleAnnualFee = annualRev * 0.05 + annualOrders * 0.5;
  const paddleY1 = Math.round(paddleAnnualFee);
  const paddleY3 = Math.round(paddleAnnualFee * 3);

  // 3. US Wyoming Single-Member LLC + Stripe
  // Fixed costs: Formation + Registered Agent ($250 Y1) + Annual Report & RA ($160/yr Y2-Y3)
  // + Form 5472 / Pro Forma 1120 CPA filing ($400/yr conservative DIY-assisted to $800/yr CPA; use $450/yr)
  // Stripe intl card + FX: ~3.9% + $0.30/tx (2.9% + 1% intl card; FX extra if non-USD)
  const usStripeAnnualTx = annualRev * 0.039 + annualOrders * 0.3;
  const usFixedY1 = 250 + 450; // formation + RA + Year 1 Form 5472 filing
  const usFixedY23 = 160 + 450; // annual report + RA + Form 5472 filing
  const usY1 = Math.round(usFixedY1 + usStripeAnnualTx);
  const usY3 = Math.round(usFixedY1 + usFixedY23 * 2 + usStripeAnnualTx * 3);

  // 4. Hong Kong Ltd + Stripe HK
  // Fixed costs: Formation + Secretary ($650 Y1) + Annual Return / NAR1 / Audit ($1,100/yr Y2-Y3)
  // Stripe HK: 3.4% + HK$2.35 (~$0.30) + 0.5% intl + ~1.5% FX drag when settling/converting
  const hkAnnualTx = annualRev * 0.049 + annualOrders * 0.3;
  const hkFixedY1 = 650 + 400; // setup + initial accounting
  const hkFixedY23 = 1100; // annual audit + secretary + BR renewal
  const hkY1 = Math.round(hkFixedY1 + hkAnnualTx);
  const hkY3 = Math.round(hkFixedY1 + hkFixedY23 * 2 + hkAnnualTx * 3);

  const effRate = (cost3: number) =>
    annualRev > 0 ? Number(((cost3 / (annualRev * 3)) * 100).toFixed(1)) : 0;

  return [
    {
      id: "mor_creem_polar",
      name: "轻量 MoR（Creem / Polar）",
      tag: "零主体冷启动",
      needsEntity: false,
      year1CostUsd: morLightY1,
      year3TotalCostUsd: morLightY3,
      effectiveFeeRatePct: effRate(morLightY3),
      setupDays: "1–3 天",
      hiddenRiskUsd: 0,
      hiddenRiskLabel: "无离岸年审与 Form 5472 罚单风险；但需注意 AI 高风险类目审核",
      fitVerdict: mrr <= 5000 ? "BEST_FIT" : "VIABLE",
      summary:
        mrr <= 3000
          ? "月流水未稳前零固定年费，最快跑通首笔美元收款，不背离岸报税包袱。"
          : "省去全球 VAT 申报精力，但高流水阶段需留意提现通道与备选方案。",
      breakdown: [
        { label: "主体注册与年审", amountUsd: 0, note: "个人开发者可直接申请" },
        { label: "3 年预估通道费（4% + $0.40/笔）", amountUsd: morLightY3, note: "已含 MoR 全球销售税代缴" },
      ],
    },
    {
      id: "mor_paddle",
      name: "标准 MoR（Paddle / Lemon Squeezy）",
      tag: "SaaS 全球合规省心",
      needsEntity: false,
      year1CostUsd: paddleY1,
      year3TotalCostUsd: paddleY3,
      effectiveFeeRatePct: effRate(paddleY3),
      setupDays: "3–10 天（严审官网条款）",
      hiddenRiskUsd: 0,
      hiddenRiskLabel: "官网缺退款条款/主体信息或被判 AI 套壳极易秒拒，先过本工具送审体检",
      fitVerdict: mrr <= 15000 ? "BEST_FIT" : "VIABLE",
      summary:
        "B2B/SaaS 订阅最稳的 MoR 路线，代处理全球 VAT/GST，但对落地页完整度与 AUP 审核最严格。",
      breakdown: [
        { label: "主体注册与年审", amountUsd: 0, note: "无需先开美/港公司（也可绑公司）" },
        { label: "3 年预估通道费（5% + $0.50/笔）", amountUsd: paddleY3, note: "含发票、拒付争议与税务合规" },
      ],
    },
    {
      id: "us_wyoming_llc_stripe",
      name: "美国怀俄明 LLC + EIN + Stripe",
      tag: "高流水降费率路线",
      needsEntity: true,
      year1CostUsd: usY1,
      year3TotalCostUsd: usY3,
      effectiveFeeRatePct: effRate(usY3),
      setupDays: "3–8 周（EIN + 银行 + Stripe 核验）",
      hiddenRiskUsd: 25000,
      hiddenRiskLabel: "外资单人 LLC 漏报 IRS Form 5472 起步罚款 $25,000/年；2026 Stripe 严查虚拟地址",
      fitVerdict:
        mrr < 3000
          ? "OVERKILL"
          : !input.hasUsBankOrPartner
            ? "HIGH_RISK"
            : "BEST_FIT",
      summary:
        mrr < 3000
          ? "低流水阶段固定合规费（3 年 ~$1,920）吞噬利润，且无美实体证明极易卡在 Stripe 二审。"
          : "高流水下费率比 MoR 低 ~1%，但必须把每年 Form 5472 报税与实体经营凭证算进硬成本。",
      breakdown: [
        { label: "首年注册 + 注册代理", amountUsd: 250, note: "怀俄明州官费 + 代理地址" },
        { label: "第 2–3 年州年审 + 代理续费", amountUsd: 320, note: "$160/年 × 2" },
        { label: "3 年 Form 5472 + 1120 报税", amountUsd: 1350, note: "按 $450/年估（漏报罚 $25,000）" },
        { label: "3 年 Stripe 国际卡通道费", amountUsd: Math.round(usStripeAnnualTx * 3), note: "按 3.9% + $0.30/笔估" },
      ],
    },
    {
      id: "hk_ltd_stripe",
      name: "香港有限公司 + 香港 Stripe / 空中云汇",
      tag: "大湾区实体与品牌路线",
      needsEntity: true,
      year1CostUsd: hkY1,
      year3TotalCostUsd: hkY3,
      effectiveFeeRatePct: effRate(hkY3),
      setupDays: "2–5 周",
      hiddenRiskUsd: 1500,
      hiddenRiskLabel: "必须每年做账审计与利得税申报（IRD 严管空壳），且港币结算换汇存在 1.5%–2% 汇损",
      fitVerdict: mrr < 5000 ? "OVERKILL" : "VIABLE",
      summary:
        mrr < 5000
          ? "3 年固定维护审计约 $3,250，适合已有稳定营收或需对公签约/大湾区双城落地的团队。"
          : "开户与对公合规路径成熟，但要算清香港审计刚性年费与 Stripe HK 跨境+换汇点差。",
      breakdown: [
        { label: "首年设立 + 商业登记 + 秘书", amountUsd: 1050, note: "含基础记账安排" },
        { label: "第 2–3 年年审 + 核数师审计", amountUsd: 2200, note: "按 $1,100/年保守估" },
        { label: "3 年 Stripe HK + 跨境换汇损耗", amountUsd: Math.round(hkAnnualTx * 3), note: "约 3.4% + 0.5% 跨境 + 换汇点差" },
      ],
    },
  ];
}

/**
 * Generates an RFC 5545 `.ics` calendar file with hard compliance reminders
 * (IRS Form 5472 April 15 deadline, Wyoming/Delaware annual report, China IIT overseas filing).
 */
export function generateComplianceIcs(params: {
  entity: "wyoming_llc" | "delaware_llc" | "hk_ltd" | "individual_mor";
  projectName: string;
  taxYear?: number;
}): string {
  const year = params.taxYear || 2027;
  const safeName = (params.projectName || "MyOverseasProduct").replace(/[\r\n;,]/g, " ").slice(0, 40);
  const nowStamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

  type CalEvent = { uid: string; dtstart: string; dtend: string; summary: string; desc: string };
  const events: CalEvent[] = [];

  if (params.entity === "wyoming_llc" || params.entity === "delaware_llc") {
    events.push(
      {
        uid: `form5472-prep-${year}@launchaudit`,
        dtstart: `${year}0315`,
        dtend: `${year}0316`,
        summary: `[出海对账台] ${safeName}：提前 30 天核对 IRS Form 5472 + Pro Forma 1120`,
        desc: "外资单人美国 LLC 即使零营收，只要当年有股东垫付/出资等关联交易即须申报 Form 5472，逾期或漏报起步罚款 $25,000（依据 IRS 官方说明）。如来不及请提前提交 Form 7004 延期。",
      },
      {
        uid: `form5472-due-${year}@launchaudit`,
        dtstart: `${year}0415`,
        dtend: `${year}0416`,
        summary: `[硬截止] ${safeName}：IRS Form 5472 + Pro Forma 1120 申报截止（防 $25,000 罚单）`,
        desc: "美国联邦税表法定截止日（未延期时）。请保留传真/邮寄回执与 CPA 确认文件。注：依据 FinCEN 2026-08 官方公告，美国本土设立 LLC 已永久免除 BOI 申报。",
      }
    );
    if (params.entity === "wyoming_llc") {
      events.push({
        uid: `wy-annual-${year}@launchaudit`,
        dtstart: `${year}0215`,
        dtend: `${year}0216`,
        summary: `[出海对账台] ${safeName}：检查怀俄明州 LLC 年报（Annual Report）与注册代理续费`,
        desc: "怀俄明州年报按公司成立周年月第一天到期，逾期 60 天可能被行政解散并触发 Stripe 冻结。",
      });
    } else {
      events.push({
        uid: `de-franchise-${year}@launchaudit`,
        dtstart: `${year}0515`,
        dtend: `${year}0516`,
        summary: `[出海对账台] ${safeName}：特拉华州 LLC $300 特许经营税截止前提醒（6月1日到期）`,
        desc: "Delaware LLC Annual Tax ($300) 法定截止日为每年 6 月 1 日，逾期首月即罚 $200 + 利息。",
      });
    }
  }

  if (params.entity === "hk_ltd") {
    events.push({
      uid: `hk-audit-${year}@launchaudit`,
      dtstart: `${year}0301`,
      dtend: `${year}0302`,
      summary: `[出海对账台] ${safeName}：香港公司周年申报（NAR1）与核数师审计准备`,
      desc: "依据香港税务局 IRD 规定，有毛收入的香港有限公司须按期整理银行月结单、业务合同与发票并完成审计报税，避免被判违规或锁户。",
    });
  }

  // Always include China individual overseas income tax window (March 1 - June 30)
  events.push({
    uid: `cn-iit-overseas-${year}@launchaudit`,
    dtstart: `${year}0515`,
    dtend: `${year}0516`,
    summary: `[出海对账台] ${safeName}：中国居民境外所得个税汇算清缴窗口提醒（6月30日截止）`,
    desc: "依据财政部税务总局公告 2020 年第 3 号，中国居民个人取得境外所得应在次年 3 月 1 日至 6 月 30 日内办理申报，建议提前整理收款平台账单与已缴境外税款凭证。",
  });

  const vevents = events
    .map(
      (e) => `BEGIN:VEVENT
UID:${e.uid}
DTSTAMP:${nowStamp}
DTSTART;VALUE=DATE:${e.dtstart}
DTEND;VALUE=DATE:${e.dtend}
SUMMARY:${e.summary}
DESCRIPTION:${e.desc}
BEGIN:VALARM
TRIGGER:-P7D
ACTION:DISPLAY
DESCRIPTION:${e.summary}
END:VALARM
END:VEVENT`
    )
    .join("\n");

  return `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//LaunchAudit//Zhihu Hackathon S3//CN
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:出海对账台合规日历 (${safeName})
${vevents}
END:VCALENDAR
`;
}
