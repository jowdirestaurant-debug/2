import { db } from "@/db";
import {
  orders,
  orderItems,
  menuItems,
  categories,
  itemSizes,
  users,
  loyaltySettings,
  loyaltyRewardItems,
  customerLoyaltyCards,
} from "@/db/schema";
import { and, asc, eq, gt, inArray, isNull, lte } from "drizzle-orm";

/* ---------------- Types ---------------- */
type LoyaltyCardRow = typeof customerLoyaltyCards.$inferSelect;
type ItemSizeRow = typeof itemSizes.$inferSelect;
type CategoryRow = typeof categories.$inferSelect;

export type ActiveRewardOption = {
  rewardId: number;
  itemId: number;
  sizeId: number | null;
  nameAr: string;
  nameEn: string;
  sizeNameAr: string | null;
  sizeNameEn: string | null;
  imageUrl: string | null;
  originalPrice: string;
};

/* ---------------- Helpers ---------------- */
function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function formatArabicDate(date: Date): string {
  return new Intl.DateTimeFormat("ar-BH", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

function normalizeBahrainPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.length === 8) return `973${digits}`;
  return digits;
}

/* ---------------- WhatsApp Cloud API ---------------- */
export async function sendWhatsAppText(phone: string, message: string): Promise<boolean> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) {
    console.warn("[loyalty:whatsapp] WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID not set. Skipping.");
    return false;
  }

  const to = normalizeBahrainPhone(phone);
  if (!to) return false;

  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { preview_url: true, body: message },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error("[loyalty:whatsapp] API error:", res.status, errText);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[loyalty:whatsapp] request failed:", err);
    return false;
  }
}

export function buildCompletedWhatsAppMessage(customerName: string, requiredStamps: number): string {
  return [
    `مبروك يا ${customerName}! 🎉🔥`,
    `اكتملت بطاقة الولاء الخاصة بك في *مطعم الجودي* (${requiredStamps}/${requiredStamps} أختام)، ووجبتك المجانية صارت جاهزة بانتظارك! 🍽️✨`,
    ``,
    `ادخل على حسابك الآن واختر وجبتك المفضلة مجاناً (متاحة للاستلام من الفرع أو الأكل في الصالة):`,
    `🔗 https://www.jowdi.com`,
    ``,
    `بالعافية مقدماً، ونتشرف بخدمتك دائماً! ❤️`,
  ].join("\n");
}

export function buildReminderWhatsAppMessage(
  customerName: string,
  stampsCount: number,
  requiredStamps: number,
  expiresAt: Date
): string {
  const remaining = Math.max(1, requiredStamps - stampsCount);
  const expiryStr = formatArabicDate(expiresAt);
  return [
    `هلا ${customerName}! 👋🍽️`,
    `تذكير سريع من *مطعم الجودي*.. بطاقتك وصلت إلى *${stampsCount}/${requiredStamps} أختام*، وباقي لك *${remaining} وجبات فقط* وتستمتع بوجبتك المجانية! 🔥`,
    ``,
    `لا تضيع أختامك، صلاحية البطاقة تنتهي بتاريخ *${expiryStr}* ⏳`,
    `اطلب اليوم وقرّب من هديتك:`,
    `🔗 https://www.jowdi.com`,
  ].join("\n");
}

/* ---------------- Settings & Rewards ---------------- */
export async function getLoyaltySettings() {
  const rows = await db.select().from(loyaltySettings).orderBy(asc(loyaltySettings.id)).limit(1);
  if (rows[0]) return rows[0];

  const [created] = await db
    .insert(loyaltySettings)
    .values({
      isActive: true,
      requiredStamps: 9,
      minOrderAmount: "3.000",
      cardValidityDays: 60,
      reminderDaysBefore: 7,
      whatsappEnabled: false,
    })
    .returning();
  return created;
}

export async function getActiveRewardOptions(): Promise<ActiveRewardOption[]> {
  const rewardRows = await db
    .select()
    .from(loyaltyRewardItems)
    .where(eq(loyaltyRewardItems.isActive, true))
    .orderBy(asc(loyaltyRewardItems.id));

  if (rewardRows.length === 0) return [];

  const itemIds = [...new Set(rewardRows.map((r) => r.itemId))];
  const sizeIds = rewardRows.map((r) => r.sizeId).filter((id): id is number => id !== null);

  const [dbItems, dbSizes] = await Promise.all([
    db.select().from(menuItems).where(inArray(menuItems.id, itemIds)),
    sizeIds.length > 0
      ? db.select().from(itemSizes).where(inArray(itemSizes.id, sizeIds))
      : Promise.resolve([] as ItemSizeRow[]),
  ]);

  const options: ActiveRewardOption[] = [];
  for (const r of rewardRows) {
    const item = dbItems.find((i) => i.id === r.itemId);
    if (!item || !item.isAvailable) continue;

    let size: ItemSizeRow | undefined;
    if (r.sizeId !== null) {
      size = dbSizes.find((s) => s.id === r.sizeId && s.itemId === item.id);
      if (!size || !size.isAvailable) continue;
      if (size.stock !== null && size.stock <= 0) continue;
    }

    options.push({
      rewardId: r.id,
      itemId: item.id,
      sizeId: size ? size.id : null,
      nameAr: item.nameAr,
      nameEn: item.nameEn,
      sizeNameAr: size ? size.nameAr : null,
      sizeNameEn: size ? size.nameEn : null,
      imageUrl: item.imageUrl,
      originalPrice: size ? size.price : item.basePrice,
    });
  }

  return options;
}

/* ---------------- Card Expiration Sync ---------------- */
export async function expireOutdatedCards(userId?: number) {
  const now = new Date();
  const conditions = [
    eq(customerLoyaltyCards.status, "active"),
    lte(customerLoyaltyCards.expiresAt, now),
  ];
  if (userId !== undefined) {
    conditions.push(eq(customerLoyaltyCards.userId, userId));
  }

  await db
    .update(customerLoyaltyCards)
    .set({ status: "expired" })
    .where(and(...conditions));
}

/* ---------------- Customer Status (for StoreFront & API) ---------------- */
export async function getCustomerLoyaltyStatus(userId: number) {
  await expireOutdatedCards(userId);

  const [settings, cards, rewardOptions] = await Promise.all([
    getLoyaltySettings(),
    db
      .select()
      .from(customerLoyaltyCards)
      .where(eq(customerLoyaltyCards.userId, userId))
      .orderBy(asc(customerLoyaltyCards.createdAt)),
    getActiveRewardOptions(),
  ]);

  const completedCards = cards.filter((c) => c.status === "completed");
  const activeCard = cards.find((c) => c.status === "active") ?? null;

  const now = Date.now();
  const daysRemaining =
    activeCard?.expiresAt
      ? Math.max(0, Math.ceil((new Date(activeCard.expiresAt).getTime() - now) / (1000 * 60 * 60 * 24)))
      : null;

  return {
    settings: {
      isActive: settings.isActive,
      requiredStamps: settings.requiredStamps,
      minOrderAmount: settings.minOrderAmount,
      cardValidityDays: settings.cardValidityDays,
    },
    activeCard: activeCard
      ? {
          id: activeCard.id,
          stampsCount: activeCard.stampsCount,
          requiredStamps: activeCard.requiredStampsSnapshot,
          firstStampAt: activeCard.firstStampAt?.toISOString() ?? null,
          expiresAt: activeCard.expiresAt?.toISOString() ?? null,
          daysRemaining,
        }
      : null,
    completedCards: completedCards.map((c) => ({
      id: c.id,
      stampsCount: c.stampsCount,
      requiredStamps: c.requiredStampsSnapshot,
      createdAt: c.createdAt.toISOString(),
    })),
    hasRewardReady: completedCards.length > 0 && rewardOptions.length > 0,
    rewardOptions,
  };
}

/* ---------------- Award Stamps on Order Completion ---------------- */
export async function awardLoyaltyStampsForOrder(orderId: number) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || order.status !== "completed" || !order.userId) {
    return { awarded: 0, reason: "not_eligible_order" };
  }
  if (order.loyaltyStampsAwarded > 0) {
    return { awarded: 0, reason: "already_awarded" };
  }

  const userId: number = order.userId;

  const settings = await getLoyaltySettings();
  if (!settings.isActive) {
    return { awarded: 0, reason: "program_disabled" };
  }

  const itemsInOrder = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  const paidItemIds = [
    ...new Set(
      itemsInOrder
        .filter((oi) => !oi.isLoyaltyReward && oi.itemId !== null)
        .map((oi) => oi.itemId as number)
    ),
  ];

  if (paidItemIds.length === 0) {
    return { awarded: 0, reason: "no_paid_items" };
  }

  const dbMenuItems = await db.select().from(menuItems).where(inArray(menuItems.id, paidItemIds));
  const catIds = [...new Set(dbMenuItems.map((m) => m.categoryId))];
  const dbCategories: CategoryRow[] = catIds.length
    ? await db.select().from(categories).where(inArray(categories.id, catIds))
    : [];

  let eligibleSubtotal = 0;
  let eligibleMealsCount = 0;

  for (const oi of itemsInOrder) {
    if (oi.isLoyaltyReward || !oi.itemId) continue;
    const menuItem = dbMenuItems.find((m) => m.id === oi.itemId);
    if (!menuItem || !menuItem.isLoyaltyEligible) continue;
    const cat = dbCategories.find((c) => c.id === menuItem.categoryId);
    if (!cat || !cat.isLoyaltyEligible) continue;

    eligibleSubtotal += Number(oi.lineTotal) || 0;
    eligibleMealsCount += Math.max(0, Number(oi.quantity) || 0);
  }

  const spendPerStamp = Number(settings.minOrderAmount) || 3;
  if (eligibleMealsCount <= 0 || spendPerStamp <= 0 || eligibleSubtotal < spendPerStamp) {
    return { awarded: 0, reason: "below_minimum_or_excluded" };
  }

  // لكل مبلغ يساوي قيمة الختم (مثلاً 3.000 د.ب) يُضاف ختم واحد (9، 10، 11 = 3 أختام، 12 = 4 أختام)
  const earnedStamps = Math.floor((eligibleSubtotal + 1e-9) / spendPerStamp);
  if (earnedStamps <= 0) {
    return { awarded: 0, reason: "below_minimum_or_excluded" };
  }

  // قفل ذري لمنع احتساب نفس الطلب مرتين في حال التحديث المتزامن
  const lockedOrder = await db
    .update(orders)
    .set({ loyaltyStampsAwarded: earnedStamps })
    .where(and(eq(orders.id, order.id), eq(orders.loyaltyStampsAwarded, 0)))
    .returning({ id: orders.id });

  if (lockedOrder.length === 0) {
    return { awarded: 0, reason: "already_awarded" };
  }

  await expireOutdatedCards(userId);

  const existingActive: LoyaltyCardRow[] = await db
    .select()
    .from(customerLoyaltyCards)
    .where(
      and(
        eq(customerLoyaltyCards.userId, userId),
        eq(customerLoyaltyCards.status, "active")
      )
    )
    .orderBy(asc(customerLoyaltyCards.createdAt))
    .limit(1);

  let currentCard: LoyaltyCardRow | null = existingActive[0] ?? null;
  let remainingStamps: number = earnedStamps;
  const completedCardIds: { id: number; required: number }[] = [];
  const now = new Date();

  while (remainingStamps > 0) {
    if (!currentCard) {
      const inserted: LoyaltyCardRow[] = await db
        .insert(customerLoyaltyCards)
        .values({
          userId,
          stampsCount: 0,
          requiredStampsSnapshot: settings.requiredStamps,
          status: "active",
          firstStampAt: now,
          expiresAt: addDays(now, settings.cardValidityDays),
        })
        .returning();
      currentCard = inserted[0] ?? null;
      if (!currentCard) break;
    }

    const activeCard: LoyaltyCardRow = currentCard;
    const firstStampAt: Date = activeCard.firstStampAt ?? now;
    const expiresAt: Date = activeCard.expiresAt ?? addDays(firstStampAt, settings.cardValidityDays);
    const needed: number = Math.max(1, activeCard.requiredStampsSnapshot - activeCard.stampsCount);
    const toAdd: number = Math.min(remainingStamps, needed);
    const newCount: number = activeCard.stampsCount + toAdd;
    remainingStamps -= toAdd;

    if (newCount >= activeCard.requiredStampsSnapshot) {
      await db
        .update(customerLoyaltyCards)
        .set({
          stampsCount: activeCard.requiredStampsSnapshot,
          status: "completed",
          firstStampAt,
          expiresAt,
        })
        .where(eq(customerLoyaltyCards.id, activeCard.id));

      completedCardIds.push({
        id: activeCard.id,
        required: activeCard.requiredStampsSnapshot,
      });
      // تصفير المتغير لفتح بطاقة جديدة تلقائياً إذا بقيت وجبات زائدة (Rollover)
      currentCard = null;
    } else {
      const updatedRows: LoyaltyCardRow[] = await db
        .update(customerLoyaltyCards)
        .set({
          stampsCount: newCount,
          firstStampAt,
          expiresAt,
        })
        .where(eq(customerLoyaltyCards.id, activeCard.id))
        .returning();
      currentCard = updatedRows[0] ?? null;
    }
  }

  // إرسال رسالة الواتساب فور اكتمال أي بطاقة
  if (completedCardIds.length > 0 && settings.whatsappEnabled) {
    const [customer] = await db
      .select({ fullName: users.fullName, phone: users.phone })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const targetPhone = customer?.phone || order.customerPhone;
    const targetName = customer?.fullName || order.customerName;
    const latestCompleted = completedCardIds[completedCardIds.length - 1];

    const sent = await sendWhatsAppText(
      targetPhone,
      buildCompletedWhatsAppMessage(targetName, latestCompleted.required)
    );

    if (sent) {
      await db
        .update(customerLoyaltyCards)
        .set({ completedNotifiedAt: new Date() })
        .where(
          inArray(
            customerLoyaltyCards.id,
            completedCardIds.map((c) => c.id)
          )
        );
    }
  }

  return {
    awarded: earnedStamps,
    completedCards: completedCardIds.length,
  };
}

/* ---------------- Daily Expiry Reminders (Cron) ---------------- */
export async function processExpiringLoyaltyReminders() {
  await expireOutdatedCards();

  const settings = await getLoyaltySettings();
  if (!settings.isActive || !settings.whatsappEnabled) {
    return { checked: 0, sent: 0, reason: "disabled" };
  }

  const now = new Date();
  const threshold = addDays(now, settings.reminderDaysBefore);

  const dueCards = await db
    .select()
    .from(customerLoyaltyCards)
    .where(
      and(
        eq(customerLoyaltyCards.status, "active"),
        gt(customerLoyaltyCards.stampsCount, 0),
        isNull(customerLoyaltyCards.reminderSentAt),
        gt(customerLoyaltyCards.expiresAt, now),
        lte(customerLoyaltyCards.expiresAt, threshold)
      )
    );

  if (dueCards.length === 0) {
    return { checked: 0, sent: 0 };
  }

  const userIds = [...new Set(dueCards.map((c) => c.userId))];
  const dbUsers = await db
    .select({ id: users.id, fullName: users.fullName, phone: users.phone })
    .from(users)
    .where(inArray(users.id, userIds));

  let sentCount = 0;
  for (const card of dueCards) {
    if (!card.expiresAt) continue;
    const user = dbUsers.find((u) => u.id === card.userId);
    if (!user?.phone) continue;

    const ok = await sendWhatsAppText(
      user.phone,
      buildReminderWhatsAppMessage(
        user.fullName,
        card.stampsCount,
        card.requiredStampsSnapshot,
        card.expiresAt
      )
    );

    if (ok) {
      await db
        .update(customerLoyaltyCards)
        .set({ reminderSentAt: new Date() })
        .where(eq(customerLoyaltyCards.id, card.id));
      sentCount++;
    }
  }

  return { checked: dueCards.length, sent: sentCount };
}