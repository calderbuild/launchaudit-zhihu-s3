import { NextResponse } from "next/server";
import { BENCHMARK_DATASET } from "@/data/benchmark-stats";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    ok: true,
    data: BENCHMARK_DATASET,
  });
}
