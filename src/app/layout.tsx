import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "出海对账台 · LaunchAudit — 支付送审体检与出海旧攻略对抗打假",
  description:
    "面向中国独立开发者与一人公司的出海风控对账台：实时抓取产品官网核验 Paddle/Stripe 拒审红线并生成合规补丁，交叉对照知乎真实经验与海外官方新规，自动识别代办中介软文，测算 3 年主体成本并导出 Form 5472 报税日历。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
