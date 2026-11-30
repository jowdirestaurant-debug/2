import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  loyaltySettings,
  loyaltyRewardItems,
  customerLoyaltyCards,
  menuItems,
  itemSizes,
  users,
} from "@/db/schema";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { getSessionStaff } from "@/lib/auth";
import {
  getLoyaltySettings,
  expireOutdatedCards,
  processExpiringLoyaltyReminders,
  buildCompletedWhatsAppMessage,
  buildReminderWhatsAppMessage,
} from "@/lib/loyalty";

export const dynamic = "force-dynamic";

const RESTAURANT_WHATSAPP = "97317774024";

function normalizePhoneForWa(phone: string): string {
  const digits = phone.replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.length === 8) return `973${digits}`;
  return digits;
}

async function requireManager() {
  const member = await getSessionStaff();
  if (!member || member.role === "staff") return null;
  return member;
}

export async function GET() {
  const member = await requireManager();
  if (!member) return NextResponse.json({ error: "unauthorized" }, { status: 403 });

  try {
    await expireOutdatedCards();

    const [settings, rewardRows, cardRows] = await Promise.all([
      getLoyaltySettings(),
      db.select().from(loyaltyRewardItems).orderBy(asc(loyaltyRewardItems.id)),
      db
        .select()
        .from(customerLoyaltyCards)
        .orderBy(desc(customerLoyaltyCards.id))
        .limit(100),
    ]);

    const rewardItemIds = [...new Set(rewardRows.map((r) => r.itemId))];
    const rewardSizeIds = rewardRows.map((r) => r.sizeId).filter((id): id is number => id !== null);
    const cardUserIds = [...new Set(cardRows.map((c) => c.userId))];

    const [dbItems, dbSizes, dbUsers] = await Promise.all([
      rewardItemIds.length ? db.select().from(menuItems).where(inArray(menuItems.id, rewardItemIds)) : Promise.resolve([]),
      rewardSizeIds.length ? db.select().from(itemSizes).where(inArray(itemSizes.id, rewardSizeIds)) : Promise.resolve([]),
      cardUserIds.length
        ? db
            .select({ id: users.id, fullName: users.fullName, phone: users.phone, email: users.email })
            .from(users)
            .where(inArray(users.id, cardUserIds))
        : Promise.resolve([]),
    ]);

    const rewards = rewardRows.map((r) => {
      const item = dbItems.find((i) => i.id === r.itemId);
      const size = r.sizeId ? dbSizes.find((s) => s.id === r.sizeId) : null;
      return {
        id: r.id,
        itemId: r.itemId,
        sizeId: r.sizeId,
        isActive: r.isActive,
        nameAr: item?.nameAr ?? "—",
        nameEn: item?.nameEn ?? "—",
        sizeNameAr: size?.nameAr ?? null,
        sizeNameEn: size?.nameEn ?? null,
        price: size ? size.price : item?.basePrice ?? "0.000",
        itemAvailable: item?.isAvailable ?? false,
      };
    });

    const cards = cardRows.map((c) => {
      const u = dbUsers.find((usr) => usr.id === c.userId);
      const waPhone = u?.phone ? normalizePhoneForWa(u.phone) : "";
      let whatsappUrl: string | null = null;

      if (waPhone && u) {
        if (c.status === "completed") {
          const msg = buildCompletedWhatsAppMessage(u.fullName, c.requiredStampsSnapshot);
          whatsappUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`;
        } else if (c.status === "active" && c.stampsCount > 0 && c.expiresAt) {
          const msg = buildReminderWhatsAppMessage(
            u.fullName,
            c.stampsCount,
            c.requiredStampsSnapshot,
            new Date(c.expiresAt)
          );
          whatsappUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`;
        }
      }

      return {
        id: c.id,
        userId: c.userId,
        customerName: u?.fullName ?? "—",
        customerPhone: u?.phone ?? "—",
        stampsCount: c.stampsCount,
        requiredStamps: c.requiredStampsSnapshot,
        status: c.status,
        firstStampAt: c.firstStampAt,
        expiresAt: c.expiresAt,
        completedNotifiedAt: c.completedNotifiedAt,
        reminderSentAt: c.reminderSentAt,
        whatsappUrl,
      };
    });

    return NextResponse.json({
      settings,
      rewards,
      cards,
      restaurantWhatsapp: RESTAURANT_WHATSAPP,
    });
  } catch (e) {
    console.error("[admin:loyalty:get]", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const member = await requireManager();
  if (!member) return NextResponse.json({ error: "unauthorized" }, { status: 403 });

  try {
    const body = await req.json();
    const current = await getLoyaltySettings();

    const requiredStamps =
      body.requiredStamps !== undefined
        ? Math.max(1, Math.min(50, Number(body.requiredStamps) || 9))
        : current.requiredStamps;

    const minOrderAmount =
      body.minOrderAmount !== undefined
        ? Math.max(0, Number(body.minOrderAmount) || 0).toFixed(3)
        : current.minOrderAmount;

    const cardValidityDays =
      body.cardValidityDays !== undefined
        ? Math.max(1, Math.min(365, Number(body.cardValidityDays) || 60))
        : current.cardValidityDays;

    const reminderDaysBefore =
      body.reminderDaysBefore !== undefined
        ? Math.max(1, Math.min(60, Number(body.reminderDaysBefore) || 7))
        : current.reminderDaysBefore;

    const isActive = body.isActive !== undefined ? Boolean(body.isActive) : current.isActive;
    const whatsappEnabled =
      body.whatsappEnabled !== undefined ? Boolean(body.whatsappEnabled) : current.whatsappEnabled;

    const [updated] = await db
      .update(loyaltySettings)
      .set({
        isActive,
        requiredStamps,
        minOrderAmount,
        cardValidityDays,
        reminderDaysBefore,
        whatsappEnabled,
        updatedAt: new Date(),
      })
      .where(eq(loyaltySettings.id, current.id))
      .returning();

    return NextResponse.json({ ok: true, settings: updated });
  } catch (e) {
    console.error("[admin:loyalty:patch]", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const member = await requireManager();
  if (!member) return NextResponse.json({ error: "unauthorized" }, { status: 403 });

  try {
    const body = await req.json();

    // تشغيل تذكيرات الواتساب التلقائية يدوياً من لوحة التحكم
    if (body.action === "run_reminders") {
      const result = await processExpiringLoyaltyReminders();
      return NextResponse.json({ ok: true, result });
    }

    // تسجيل إرسال إشعار واتساب يدوي لبطاقة محددة
    if (body.action === "mark_notified" && body.cardId) {
      const cardId = Number(body.cardId);
      const kind = body.kind === "completed" ? "completed" : "reminder";
      await db
        .update(customerLoyaltyCards)
        .set(kind === "completed" ? { completedNotifiedAt: new Date() } : { reminderSentAt: new Date() })
        .where(eq(customerLoyaltyCards.id, cardId));
      return NextResponse.json({ ok: true });
    }

    // إضافة طبق (مع حجم اختياري) إلى قائمة الوجبات المجانية
    const itemId = Number(body.itemId);
    const sizeId = body.sizeId ? Number(body.sizeId) : null;

    if (!itemId) {
      return NextResponse.json({ error: "item_required" }, { status: 400 });
    }

    const existing = await db
      .select()
      .from(loyaltyRewardItems)
      .where(
        sizeId
          ? and(eq(loyaltyRewardItems.itemId, itemId), eq(loyaltyRewardItems.sizeId, sizeId))
          : and(eq(loyaltyRewardItems.itemId, itemId), isNull(loyaltyRewardItems.sizeId))
      )
      .limit(1);

    if (existing[0]) {
      const [reactivated] = await db
        .update(loyaltyRewardItems)
        .set({ isActive: true })
        .where(eq(loyaltyRewardItems.id, existing[0].id))
        .returning();
      return NextResponse.json({ ok: true, reward: reactivated });
    }

    const [created] = await db
      .insert(loyaltyRewardItems)
      .values({
        itemId,
        sizeId,
        isActive: true,
      })
      .returning();

    return NextResponse.json({ ok: true, reward: created });
  } catch (e) {
    console.error("[admin:loyalty:post]", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const member = await requireManager();
  if (!member) return NextResponse.json({ error: "unauthorized" }, { status: 403 });

  try {
    const id = Number(new URL(req.url).searchParams.get("id"));
    if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

    await db.delete(loyaltyRewardItems).where(eq(loyaltyRewardItems.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[admin:loyalty:delete]", e);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}