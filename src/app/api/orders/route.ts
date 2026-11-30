import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  orders,
  orderItems,
  menuItems,
  categories,
  itemSizes,
  bans,
  promoCodes,
  deliveryAggregators,
  orderDispatches,
  loyaltyRewardItems,
  customerLoyaltyCards,
} from "@/db/schema";
import { and, eq, desc, asc, inArray, isNull, sql } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { sendOrderConfirmationEmail } from "@/lib/email";
import { normalizeLocale } from "@/lib/i18n";

export const dynamic = "force-dynamic";

type CartLine = {
  itemId: number;
  sizeId?: number | null;
  quantity: number;
  isLoyaltyReward?: boolean;
  rewardId?: number;
};

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

export async function POST(req: NextRequest) {
  let claimedCardId: number | null = null;
  let orderCreated = false;

  try {
    const body = await req.json();
    const locale = normalizeLocale(body.locale);
    const user = await getSessionUser();

    const {
      customerName,
      customerPhone,
      customerEmail,
      orderType,
      governorateId,
      regionId,
      addressDetails,
      paymentMethod,
      promoCode,
      notes,
      lines,
      loyaltyCardId,
    } = body as {
      customerName: string;
      customerPhone: string;
      customerEmail?: string;
      orderType: "dine_in" | "takeaway" | "delivery";
      governorateId?: number;
      regionId?: number;
      addressDetails?: string;
      paymentMethod: string;
      promoCode?: string;
      notes?: string;
      lines: CartLine[];
      loyaltyCardId?: number;
    };

    if (!customerName || !customerPhone || !orderType || !Array.isArray(lines) || lines.length === 0) {
      return NextResponse.json({ error: "missing_fields" }, { status: 400 });
    }

    const rewardLines = lines.filter((l) => l.isLoyaltyReward);
    if (rewardLines.length > 1) {
      return NextResponse.json({ error: "invalid_loyalty_reward" }, { status: 400 });
    }

    const rewardLine = rewardLines[0] ?? null;
    if (rewardLine) {
      if (!user) {
        return NextResponse.json({ error: "login_required_for_reward" }, { status: 401 });
      }
      // الوجبة المجانية للاستلام أو الصالة فقط — لا يشمل التوصيل
      if (orderType === "delivery") {
        return NextResponse.json({ error: "reward_delivery_not_allowed" }, { status: 400 });
      }
      if (Number(rewardLine.quantity) !== 1) {
        return NextResponse.json({ error: "invalid_loyalty_reward" }, { status: 400 });
      }
    }

    if (orderType === "delivery" && (!governorateId || !regionId || !addressDetails)) {
      return NextResponse.json({ error: "missing_address" }, { status: 400 });
    }
    if (user?.isBanned) {
      return NextResponse.json({ error: "banned" }, { status: 403 });
    }

    const banRows = await db.select().from(bans);
    const emailLc = (customerEmail ?? user?.email ?? "").toLowerCase();
    const phoneNorm = customerPhone.replace(/\s+/g, "");
    const addrLc = (addressDetails ?? "").toLowerCase();
    for (const b of banRows) {
      const v = b.value.toLowerCase().trim();
      if (!v) continue;
      if (b.banType === "email" && emailLc && emailLc === v) {
        return NextResponse.json({ error: "banned" }, { status: 403 });
      }
      if (b.banType === "phone" && phoneNorm === v.replace(/\s+/g, "")) {
        return NextResponse.json({ error: "banned" }, { status: 403 });
      }
      if (b.banType === "address" && addrLc && addrLc.includes(v)) {
        return NextResponse.json({ error: "banned" }, { status: 403 });
      }
    }

    // التحقق من صلاحية الوجبة المجانية المختارة ووجود بطاقة مكتملة للعميل
    let completedCardToRedeem: { id: number } | null = null;
    if (rewardLine && user) {
      const rewardQueryCond = rewardLine.rewardId
        ? and(
            eq(loyaltyRewardItems.id, Number(rewardLine.rewardId)),
            eq(loyaltyRewardItems.itemId, Number(rewardLine.itemId)),
            eq(loyaltyRewardItems.isActive, true)
          )
        : rewardLine.sizeId
          ? and(
              eq(loyaltyRewardItems.itemId, Number(rewardLine.itemId)),
              eq(loyaltyRewardItems.sizeId, Number(rewardLine.sizeId)),
              eq(loyaltyRewardItems.isActive, true)
            )
          : and(
              eq(loyaltyRewardItems.itemId, Number(rewardLine.itemId)),
              isNull(loyaltyRewardItems.sizeId),
              eq(loyaltyRewardItems.isActive, true)
            );

      const [validReward] = await db
        .select()
        .from(loyaltyRewardItems)
        .where(rewardQueryCond)
        .limit(1);

      if (!validReward) {
        return NextResponse.json({ error: "invalid_loyalty_reward" }, { status: 400 });
      }

      const cardCond = loyaltyCardId
        ? and(
            eq(customerLoyaltyCards.id, Number(loyaltyCardId)),
            eq(customerLoyaltyCards.userId, user.id),
            eq(customerLoyaltyCards.status, "completed")
          )
        : and(
            eq(customerLoyaltyCards.userId, user.id),
            eq(customerLoyaltyCards.status, "completed")
          );

      const [card] = await db
        .select({ id: customerLoyaltyCards.id })
        .from(customerLoyaltyCards)
        .where(cardCond)
        .orderBy(asc(customerLoyaltyCards.createdAt))
        .limit(1);

      if (!card) {
        return NextResponse.json({ error: "no_completed_loyalty_card" }, { status: 400 });
      }
      completedCardToRedeem = card;
    }

    const itemIds = [...new Set(lines.map((l) => l.itemId))];
    const dbItems = await db.select().from(menuItems).where(inArray(menuItems.id, itemIds));
    const catIds = [...new Set(dbItems.map((i) => i.categoryId))];
    const dbCategories = catIds.length
      ? await db.select().from(categories).where(inArray(categories.id, catIds))
      : [];
    const sizeIds = lines.map((l) => l.sizeId).filter((s): s is number => !!s);
    const dbSizes = sizeIds.length ? await db.select().from(itemSizes).where(inArray(itemSizes.id, sizeIds)) : [];

    let subtotal = 0;
    let discountableSubtotal = 0; // المجموع المؤهل للخصم (يستثني الماء والمشروبات)
    const lineRecords: (typeof orderItems.$inferInsert)[] = [];

    for (const line of lines) {
      const item = dbItems.find((i) => i.id === line.itemId);
      if (!item || !item.isAvailable) {
        return NextResponse.json({ error: "item_unavailable" }, { status: 409 });
      }
      const isReward = Boolean(line.isLoyaltyReward);
      const qty = isReward ? 1 : Math.max(1, Math.min(50, Number(line.quantity) || 1));
      let unit = Number(item.basePrice);
      let discount = Number(item.discountPercent) || 0;
      let sizeNameAr: string | null = null;
      let sizeNameEn: string | null = null;

      if (line.sizeId) {
        const size = dbSizes.find((s) => s.id === line.sizeId && s.itemId === item.id);
        if (!size || !size.isAvailable) {
          return NextResponse.json({ error: "item_unavailable" }, { status: 409 });
        }
        if (size.stock !== null && size.stock < qty) {
          return NextResponse.json({ error: "out_of_stock" }, { status: 409 });
        }
        unit = Number(size.price);
        if (Number(size.discountPercent) > 0) discount = Number(size.discountPercent);
        sizeNameAr = size.nameAr;
        sizeNameEn = size.nameEn;
      }

      if (isReward) {
        lineRecords.push({
          orderId: 0,
          itemId: item.id,
          sizeId: line.sizeId ?? null,
          nameAr: item.nameAr,
          nameEn: item.nameEn,
          sizeNameAr,
          sizeNameEn,
          unitPrice: "0.000",
          quantity: 1,
          lineTotal: "0.000",
          isLoyaltyReward: true,
        });
        continue;
      }

      const effUnit = round3(unit * (1 - discount / 100));
      const lineTotal = round3(effUnit * qty);
      subtotal += lineTotal;

      const cat = dbCategories.find((c) => c.id === item.categoryId);
      const isEligible = Boolean(item.isLoyaltyEligible && (cat ? cat.isLoyaltyEligible : true));
      if (isEligible) {
        discountableSubtotal += lineTotal;
      }

      lineRecords.push({
        orderId: 0,
        itemId: item.id,
        sizeId: line.sizeId ?? null,
        nameAr: item.nameAr,
        nameEn: item.nameEn,
        sizeNameAr,
        sizeNameEn,
        unitPrice: effUnit.toFixed(3),
        quantity: qty,
        lineTotal: lineTotal.toFixed(3),
        isLoyaltyReward: false,
      });
    }

    subtotal = round3(subtotal);
    discountableSubtotal = round3(discountableSubtotal);

    let discountAmount = 0;
    let appliedPromo: string | null = null;
    if (promoCode) {
      const [promo] = await db
        .select()
        .from(promoCodes)
        .where(eq(promoCodes.code, String(promoCode).trim().toUpperCase()))
        .limit(1);
      const now = new Date();
      const valid =
        promo &&
        promo.isActive &&
        (!promo.validFrom || promo.validFrom <= now) &&
        (!promo.validUntil || promo.validUntil >= now) &&
        (promo.maxUsageCount === null || promo.currentUsageCount < promo.maxUsageCount);
      if (!valid) {
        return NextResponse.json({ error: "promo_invalid" }, { status: 400 });
      }
      // الخصم يُطبق فقط على الأصناف المؤهلة (لا يشمل الماء والمشروبات)
      discountAmount =
        discountableSubtotal <= 0
          ? 0
          : promo.discountType === "percent"
            ? round3((discountableSubtotal * Number(promo.discountValue)) / 100)
            : Math.min(discountableSubtotal, Number(promo.discountValue));
      appliedPromo = promo.code;
      await db
        .update(promoCodes)
        .set({ currentUsageCount: sql`${promoCodes.currentUsageCount} + 1` })
        .where(eq(promoCodes.id, promo.id));
    }

    // قفل بطاقة الولاء ذرياً لمنع الاستبدال المزدوج
    if (completedCardToRedeem && user) {
      const claimed = await db
        .update(customerLoyaltyCards)
        .set({ status: "redeemed" })
        .where(
          and(
            eq(customerLoyaltyCards.id, completedCardToRedeem.id),
            eq(customerLoyaltyCards.userId, user.id),
            eq(customerLoyaltyCards.status, "completed")
          )
        )
        .returning({ id: customerLoyaltyCards.id });

      if (claimed.length === 0) {
        return NextResponse.json({ error: "no_completed_loyalty_card" }, { status: 409 });
      }
      claimedCardId = claimed[0].id;
    }

    const settings = await getSettings();
    let feeTotal = 0;
    let feeCustomer = 0;
    let feeRestaurant = 0;
    if (orderType === "delivery") {
      feeTotal = Number(settings.delivery_fee_base || "1.5");
      const shareEnabled = settings.delivery_share_enabled === "1";
      const customerPercent = shareEnabled ? Number(settings.delivery_customer_share_percent || "50") : 100;
      feeCustomer = round3((feeTotal * customerPercent) / 100);
      feeRestaurant = round3(feeTotal - feeCustomer);
    }

    const total = round3(Math.max(0, subtotal - discountAmount) + feeCustomer);
    const orderNumber = `JW-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;

    const [order] = await db
      .insert(orders)
      .values({
        orderNumber,
        userId: user?.id ?? null,
        customerName: String(customerName).trim(),
        customerPhone: String(customerPhone).trim(),
        customerEmail: emailLc || null,
        orderType,
        governorateId: governorateId ?? null,
        regionId: regionId ?? null,
        addressDetails: addressDetails ?? null,
        paymentMethod: total === 0 && claimedCardId ? "cash" : paymentMethod || "cash",
        paymentStatus: total === 0 && claimedCardId ? "paid" : paymentMethod === "cash" ? "unpaid" : "pending",
        status: "pending",
        subtotal: subtotal.toFixed(3),
        discountAmount: discountAmount.toFixed(3),
        deliveryFeeTotal: feeTotal.toFixed(3),
        deliveryFeeCustomer: feeCustomer.toFixed(3),
        deliveryFeeRestaurant: feeRestaurant.toFixed(3),
        total: total.toFixed(3),
        promoCode: appliedPromo,
        notes: notes || null,
        language: locale,
        dispatchStatus: orderType === "delivery" ? "broadcasting" : null,
        loyaltyCardRedeemedId: claimedCardId,
      })
      .returning();

    orderCreated = true;

    if (claimedCardId) {
      await db
        .update(customerLoyaltyCards)
        .set({ redeemedOrderId: order.id })
        .where(eq(customerLoyaltyCards.id, claimedCardId));
    }

    await db.insert(orderItems).values(lineRecords.map((r) => ({ ...r, orderId: order.id })));

    for (const line of lines) {
      if (line.sizeId) {
        const qty = line.isLoyaltyReward ? 1 : Math.max(1, Number(line.quantity) || 1);
        await db
          .update(itemSizes)
          .set({ stock: sql`CASE WHEN ${itemSizes.stock} IS NULL THEN NULL ELSE ${itemSizes.stock} - ${qty} END` })
          .where(eq(itemSizes.id, line.sizeId));
      }
    }

    // Official Parcel Integration Flow (OAuth2 Token Exchange using Client ID & Secret Key)
    if (orderType === "delivery") {
      const aggregators = await db
        .select()
        .from(deliveryAggregators)
        .where(eq(deliveryAggregators.isActive, true));

      for (const agg of aggregators) {
        await db.insert(orderDispatches).values({ orderId: order.id, aggregatorId: agg.id });
        if (agg.apiUrl && agg.apiKey) {
          const apiUrl = agg.apiUrl.replace(/\/+$/, "");
          const rawKey = agg.apiKey.trim();

          try {
            let accessToken = "";

            if (rawKey.includes(":")) {
              const [clientId, clientSecret] = rawKey.split(":");
              const credentials = Buffer.from(`${clientId.trim()}:${clientSecret.trim()}`).toString("base64");

              console.log("[Parcel Auth] Requesting access token from /oauth2/token...");
              const tokenRes = await fetch(`${apiUrl}/oauth2/token`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Basic ${credentials}`,
                },
                body: JSON.stringify({ grant_type: "client_credentials" }),
              });

              if (tokenRes.ok) {
                const tokenData = await tokenRes.json();
                console.log("[Parcel Auth] Token acquired successfully.");
                accessToken = tokenData.access_token || tokenData.token || tokenData.accessToken;
              } else {
                const tokenErr = await tokenRes.text();
                console.error("[Parcel Auth Error]:", tokenRes.status, tokenErr);
              }
            } else {
              accessToken = rawKey;
            }

            if (!accessToken) {
              console.error("[Parcel Dispatch Aborted]: Could not obtain a valid access token.");
              continue;
            }

            console.log("[Parcel Dispatch] Sending order to:", `${apiUrl}/api/v4/orders`);
            const dispatchRes = await fetch(`${apiUrl}/api/v4/orders`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({
                externalOrderId: order.orderNumber,
                customer: { name: order.customerName, phone: order.customerPhone },
                address: { formattedAddress: order.addressDetails },
                payment: { total: order.total },
                items: lineRecords.map((item) => ({
                  name: item.nameAr,
                  quantity: item.quantity,
                  price: Number(item.unitPrice),
                })),
              }),
            });

            const responseText = await dispatchRes.text();
            if (!dispatchRes.ok) {
              console.error("[Parcel Order Dispatch Failed]:", dispatchRes.status, responseText);
            } else {
              console.log("[Parcel Order Dispatched Successfully]:", order.orderNumber, responseText);
            }
          } catch (e: unknown) {
            console.error("[dispatch exception]:", e instanceof Error ? e.message : e);
          }
        }
      }
    }

    if (emailLc) {
      sendOrderConfirmationEmail(emailLc, order.customerName, order.orderNumber, order.total, locale).catch(() => {});
    }

    return NextResponse.json({ ok: true, orderNumber: order.orderNumber, total: order.total, id: order.id });
  } catch (e) {
    // إعادة البطاقة للعميل في حال فشل إنشاء الطلب قبل الحفظ
    if (claimedCardId && !orderCreated) {
      await db
        .update(customerLoyaltyCards)
        .set({ status: "completed", redeemedOrderId: null })
        .where(eq(customerLoyaltyCards.id, claimedCardId))
        .catch(() => {});
    }
    console.error("[orders:create]", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const orderNumber = searchParams.get("orderNumber");

  if (orderNumber) {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber))
      .limit(1);

    if (!order) {
      return NextResponse.json({ error: "order_not_found" }, { status: 404 });
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    return NextResponse.json({
      ok: true,
      order: {
        ...order,
        items,
      },
    });
  }

  const user = await getSessionUser();
  if (!user) return NextResponse.json({ orders: [] });
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt))
    .limit(50);
  const ids = rows.map((r) => r.id);
  const items = ids.length ? await db.select().from(orderItems).where(inArray(orderItems.orderId, ids)) : [];
  return NextResponse.json({
    orders: rows.map((o) => ({ ...o, items: items.filter((i) => i.orderId === o.id) })),
  });
}

export async function PATCH(req: NextRequest) {
  try {
    const { code, subtotal, lines } = await req.json();
    const [promo] = await db
      .select()
      .from(promoCodes)
      .where(eq(promoCodes.code, String(code ?? "").trim().toUpperCase()))
      .limit(1);
    const now = new Date();
    const valid =
      promo &&
      promo.isActive &&
      (!promo.validFrom || promo.validFrom <= now) &&
      (!promo.validUntil || promo.validUntil >= now) &&
      (promo.maxUsageCount === null || promo.currentUsageCount < promo.maxUsageCount);
    if (!valid) return NextResponse.json({ valid: false });

    // حساب المجموع المؤهل للخصم فقط (يستثني الماء والمشروبات والوجبة المجانية)
    let eligibleSub = Number(subtotal) || 0;
    if (Array.isArray(lines) && lines.length > 0) {
      const paidLines = (lines as CartLine[]).filter((l) => !l.isLoyaltyReward);
      const itemIds = [...new Set(paidLines.map((l) => l.itemId))];
      const dbItems = itemIds.length ? await db.select().from(menuItems).where(inArray(menuItems.id, itemIds)) : [];
      const catIds = [...new Set(dbItems.map((i) => i.categoryId))];
      const dbCategories = catIds.length ? await db.select().from(categories).where(inArray(categories.id, catIds)) : [];
      const sizeIds = paidLines.map((l) => l.sizeId).filter((s): s is number => !!s);
      const dbSizes = sizeIds.length ? await db.select().from(itemSizes).where(inArray(itemSizes.id, sizeIds)) : [];

      eligibleSub = 0;
      for (const line of paidLines) {
        const item = dbItems.find((i) => i.id === line.itemId);
        if (!item) continue;
        const cat = dbCategories.find((c) => c.id === item.categoryId);
        if (!item.isLoyaltyEligible || (cat && !cat.isLoyaltyEligible)) continue;

        let unit = Number(item.basePrice);
        let disc = Number(item.discountPercent) || 0;
        if (line.sizeId) {
          const sz = dbSizes.find((s) => s.id === line.sizeId && s.itemId === item.id);
          if (sz) {
            unit = Number(sz.price);
            if (Number(sz.discountPercent) > 0) disc = Number(sz.discountPercent);
          }
        }
        const qty = Math.max(1, Number(line.quantity) || 1);
        eligibleSub += round3(unit * (1 - disc / 100)) * qty;
      }
      eligibleSub = round3(eligibleSub);
    }

    const amount =
      eligibleSub <= 0
        ? 0
        : promo.discountType === "percent"
          ? round3((eligibleSub * Number(promo.discountValue)) / 100)
          : Math.min(eligibleSub, Number(promo.discountValue));
    return NextResponse.json({ valid: true, code: promo.code, amount, eligibleSubtotal: eligibleSub });
  } catch {
    return NextResponse.json({ valid: false });
  }
}