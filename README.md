# 出海对账台 · LaunchAudit

面向中国独立开发者与一人公司的出海支付送审体检与旧攻略对抗打假工作台（知乎黑客松 S3 · 03 赛道「AI × 出海」参赛开源作品）。

- **在线体验（免登录即用）**：https://launchaudit-zhihu-s3.vercel.app
- **开源仓库（MIT）**：https://github.com/calderbuild/launchaudit-zhihu-s3

## 为什么做这个工具

大量中国独立开发者在出海首笔收款阶段都会反复踩中两类高代价陷阱：

1. **盲目送审被拒**：产品刚上线就向 Paddle / Stripe / Lemon Squeezy 提交收单审核，却忽略了独立 `/refund` 14 天退款条款、公开定价页、同域名客服邮箱或 AI 类目 AUP 声明，直接触发秒拒或冻结。
2. **被过时中文攻略与离岸代办软文误导**：中文搜索结果里充斥着「2026 年怀俄明 LLC 必须 30 天内报 BOI 否则日罚 \$500」（FinCEN 已于 2026 年 8 月永久免除美国本土实体 BOI 申报）、「免税州 0 营收不用报税」（外资单人 LLC 漏报 IRS Form 5472 起步罚 \$25,000）以及「花 \$200 开 LLC 就能 98% 过 Stripe」的代办引流软文。

**出海对账台**把「公网官网实抓体检 + 知乎开发者真实经验与代办软文过滤 + 海外官方监管一手条款对撞 + 确定性 3 年 TCO 成本账本与报税日历」收口成一个免登录即可跑通的工作台。

## 核心功能

1. **官网送审体检（Site Audit & Compliance Patch Generator）**
   - 实时并发抓取目标站首页、`/pricing`、`/terms`、`/privacy`、`/refund`、`/about`（内置 SSRF 内网地址防护，不绕过 Cloudflare/防爬挑战，被拦时诚实降级为手动粘贴文案复检）。
   - 执行 10 项海外支付风控确定性检查，并结合创始人常驻地、SSN 状态、产品类目与月流水给出通道匹配判断。
   - 自动针对缺失条款生成可一键复制和下载的英文 Markdown 补丁（`refund-policy.md`、`terms-of-service.md`、`privacy-policy.md`）。
2. **攻略对抗打假（Adversarial Claim Verifier）**
   - 粘贴任意出海教程、政策传言或代办话术，并行调用知乎开放平台 `zhihu_search` 与海外官方权威域 `global_search`（覆盖 `fincen.gov`、`irs.gov`、`stripe.com`、`paddle.com`、`ird.gov.hk`、`chinatax.gov.cn`、`support.reddithelp.com`）。
   - 自动识别并标紫降权知乎检索中的离岸代办/加微引流软文。
   - 严格四态裁决（`VALID` / `OUTDATED` / `CAVEAT` / `UNVERIFIED`），检索无直接一手证据时诚实返回「证据不足」，不编造结论。
3. **2026 出海攻略失效雷达库（Verified Stale-Guide Radar）**
   - 预置 8 项基于 2026-12-03 实时双源抓取核验的典型失效/高危攻略对照表，每条均附真实可点击知乎原帖与监管机构原文，支持一键重新触发实时双源对撞。
4. **3 年收款成本账本与报税日历（Deterministic TCO + RFC 5545 `.ics`）**
   - 纯确定性公式对比 4 条主流出海收款路径（Creem/Polar、Paddle、美国怀俄明 LLC + Stripe、香港有限公司 + Stripe HK）的首年与 3 年总成本，透明列明注册代理、Form 5472 CPA 报税与香港核数师审计刚性费用。
   - 一键导出标准 RFC 5545 `.ics` 合规日历文件（内置提前 7 天提醒，重点锁死 4 月 15 日 IRS Form 5472 硬截止与 3–6 月中国居民境外所得个税窗口）。

## 系统架构

```mermaid
flowchart LR
  U["开发者浏览器（免登录工作台）"] --> UI["Next.js 15 App Router"]
  UI --> SA["/api/audit-site\nSSRF 防护 + 6 路实抓 + 10 项风控规则"]
  UI --> CV["/api/verify-claim\n主题路由 + 中介软文过滤 + 四态裁决"]
  UI --> ICS["/api/calendar-ics\n确定性 RFC 5545 日历生成"]
  UI --> HL["/api/health\n知乎开放平台实时配额探活"]

  SA --> ZH["知乎开放平台\nzhihu_search + global_search + zhida-fast-1p5"]
  CV --> ZH
  HL --> ZH
  ZH -. "限额或非结构化降级" .-> DS["DeepSeek / 确定性规则兜底"]
  SA --> PATCH["可下载合规条款补丁\nrefund / terms / privacy .md"]
```

## 本地运行

需要 Node.js 20+ 与知乎开放平台 Access Secret（可在 `https://developer.zhihu.com/profile` 创建）。

```bash
npm install
cp .env.example .env.local
# 在 .env.local 填入 ZHIHU_ACCESS_SECRET（可选填 DEEPSEEK_API_KEY 作为降级兜底）

npm run dev
# 访问 http://localhost:3103
```

### 自动化回归验证

```bash
npm run typecheck
npm run build
npm run start
# 另开终端执行 10 项端到端回归（含 SSRF 拦截、真实网站实抓、BOI/5472/无据诚实分支、.ics 导出）：
BASE_URL=http://127.0.0.1:3103 npm run eval:regression
```

## 诚实边界说明

- 本工具提供送审前公开页面排雷与公开官方条款对账，不构成正式法律、财税或持牌 CPA 执业意见。
- 支付通道内部风控评分包含非公开人工复核因素，通过全部 10 项公开检查仅表示消除高频硬伤，不保证 100% 过审。
- 遇到 Cloudflare 或反爬验证的目标站，本工具绝不绕过限制，而是诚实提示并切换到手动粘贴正文复检模式。
- 知乎黑客松 OAuth 收藏夹体检能力按 `NEXT_PUBLIC_ENABLE_ZHIHU_OAUTH` 环境变量灰度隔离，在官方下发黑客松 OAuth 凭据前不影响任何零登录核心功能。

## License

MIT License. See [LICENSE](./LICENSE).
