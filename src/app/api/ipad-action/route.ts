import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { orders, customerLoyaltyCards } from "@/db/schema";
import { awardLoyaltyStampsForOrder } from "@/lib/loyalty";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get("ipad_admin_token");
  if (!token || token.value !== "authenticated") {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await request.text();
  const params = new URLSearchParams(body);
  const orderId = Number(params.get("orderId"));
  const newStatus = params.get("newStatus");
  const isAjax = params.get("ajax") === "1";

  if (orderId && newStatus) {
    const [updated] = await db
      .update(orders)
      .set({ status: newStatus })
      .where(eq(orders.id, orderId))
      .returning();

    if (updated?.status === "completed") {
      await awardLoyaltyStampsForOrder(updated.id).catch((err) =>
        console.error("[ipad:loyalty:award]", err)
      );
    }

    if (updated?.status === "cancelled" && updated.loyaltyCardRedeemedId) {
      await db
        .update(customerLoyaltyCards)
        .set({ status: "completed", redeemedOrderId: null })
        .where(
          and(
            eq(customerLoyaltyCards.id, updated.loyaltyCardRedeemedId),
            eq(customerLoyaltyCards.status, "redeemed")
          )
        )
        .catch((err) => console.error("[ipad:loyalty:restore]", err));
    }
  }

  if (isAjax) {
    return NextResponse.json({ success: true });
  } else {
    const host = request.headers.get("host");
    return NextResponse.redirect(`http://${host}/api/ipad-dashboard`, 302);
  }
}