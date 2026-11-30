import { NextRequest, NextResponse } from "next/server";
import { processExpiringLoyaltyReminders } from "@/lib/loyalty";

export const dynamic = "force-dynamic";

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  const auth = req.headers.get("authorization");
  const querySecret = new URL(req.url).searchParams.get("secret");
  return auth === `Bearer ${secret}` || querySecret === secret;
}

export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await processExpiringLoyaltyReminders();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("[cron:loyalty-reminders]", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}