import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getCustomerLoyaltyStatus, getLoyaltySettings } from "@/lib/loyalty";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getSessionUser();

    if (!user) {
      const settings = await getLoyaltySettings();
      return NextResponse.json({
        loggedIn: false,
        settings: {
          isActive: settings.isActive,
          requiredStamps: settings.requiredStamps,
          minOrderAmount: settings.minOrderAmount,
          cardValidityDays: settings.cardValidityDays,
        },
        activeCard: null,
        completedCards: [],
        hasRewardReady: false,
        rewardOptions: [],
      });
    }

    const status = await getCustomerLoyaltyStatus(user.id);
    return NextResponse.json({
      loggedIn: true,
      ...status,
    });
  } catch (e) {
    console.error("[loyalty:get]", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}