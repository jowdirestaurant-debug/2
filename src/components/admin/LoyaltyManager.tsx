"use client";

import { useCallback, useEffect, useState } from "react";
import type { Locale } from "@/lib/i18n";

type LoyaltySettings = {
  id: number;
  isActive: boolean;
  requiredStamps: number;
  minOrderAmount: string;
  cardValidityDays: number;
  reminderDaysBefore: number;
  whatsappEnabled: boolean;
};

type RewardRow = {
  id: number;
  itemId: number;
  sizeId: number | null;
  isActive: boolean;
  nameAr: string;
  nameEn: string;
  sizeNameAr: string | null;
  sizeNameEn: string | null;
  price: string;
  itemAvailable: boolean;
};

type CardRow = {
  id: number;
  userId: number;
  customerName: string;
  customerPhone: string;
  stampsCount: number;
  requiredStamps: number;
  status: string;
  firstStampAt: string | null;
  expiresAt: string | null;
  completedNotifiedAt: string | null;
  reminderSentAt: string | null;
  whatsappUrl: string | null;
};

type MenuItemRow = {
  id: number;
  nameAr: string;
  nameEn: string;
  basePrice: string;
  isAvailable: boolean;
};

type SizeRow = {
  id: number;
  itemId: number;
  nameAr: string;
  nameEn: string;
  price: string;
  isAvailable: boolean;
};

export default function LoyaltyManager({ locale }: { locale: Locale }) {
  const ar = locale === "ar";
  const lbl = (a: string, e: string) => (ar ? a : e);

  const [settings, setSettings] = useState<LoyaltySettings | null>(null);
  const [rewards, setRewards] = useState<RewardRow[]>([]);
  const [cards, setCards] = useState<CardRow[]>([]);
  const [items, setItems] = useState<MenuItemRow[]>([]);
  const [sizes, setSizes] = useState<SizeRow[]>([]);
  const [restaurantWa, setRestaurantWa] = useState("97317774024");

  const [selectedItemId, setSelectedItemId] = useState<number | "">("");
  const [selectedSizeId, setSelectedSizeId] = useState<number | "">("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  const load = useCallback(async () => {
    const [lRes, iRes, sRes] = await Promise.all([
      fetch("/api/admin/loyalty").then((r) => r.json()),
      fetch("/api/admin/items").then((r) => r.json()),
      fetch("/api/admin/sizes").then((r) => r.json()),
    ]);

    if (lRes.settings) setSettings(lRes.settings);
    setRewards(lRes.rewards ?? []);
    setCards(lRes.cards ?? []);
    if (lRes.restaurantWhatsapp) setRestaurantWa(lRes.restaurantWhatsapp);
    setItems(iRes.data ?? []);
    setSizes(sRes.data ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const itemSizes = selectedItemId
    ? sizes.filter((s) => s.itemId === Number(selectedItemId))
    : [];

  const handleItemChange = (val: string) => {
    const id = val ? Number(val) : "";
    setSelectedItemId(id);
    if (id) {
      const szs = sizes.filter((s) => s.itemId === id);
      setSelectedSizeId(szs.length > 0 ? szs[0].id : "");
    } else {
      setSelectedSizeId("");
    }
  };

  const saveSettings = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/loyalty", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isActive: settings.isActive,
          requiredStamps: Number(settings.requiredStamps),
          minOrderAmount: Number(settings.minOrderAmount),
          cardValidityDays: Number(settings.cardValidityDays),
          reminderDaysBefore: Number(settings.reminderDaysBefore),
          whatsappEnabled: settings.whatsappEnabled,
        }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.settings) setSettings(d.settings);
        showToast(lbl("تم حفظ إعدادات الولاء بنجاح ✓", "Loyalty settings saved ✓"));
      }
    } finally {
      setBusy(false);
    }
  };

  const addReward = async () => {
    if (!selectedItemId) return;
    if (itemSizes.length > 0 && !selectedSizeId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/loyalty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemId: Number(selectedItemId),
          sizeId: selectedSizeId ? Number(selectedSizeId) : null,
        }),
      });
      if (res.ok) {
        setSelectedItemId("");
        setSelectedSizeId("");
        await load();
        showToast(lbl("تمت إضافة الطبق لقائمة الوجبات المجانية ✓", "Reward dish added ✓"));
      }
    } finally {
      setBusy(false);
    }
  };

  const removeReward = async (id: number) => {
    if (!confirm(lbl("إزالة هذا الطبق من قائمة الوجبات المجانية؟", "Remove this dish from reward options?"))) return;
    await fetch(`/api/admin/loyalty?id=${id}`, { method: "DELETE" });
    await load();
    showToast(lbl("تمت الإزالة ✓", "Removed ✓"));
  };

  const runReminders = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/loyalty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_reminders" }),
      });
      const d = await res.json();
      if (res.ok && d.result) {
        showToast(
          ar
            ? `تم فحص ${d.result.checked} بطاقة وإرسال ${d.result.sent} تذكير`
            : `Checked ${d.result.checked} cards, sent ${d.result.sent} reminders`
        );
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const openWhatsAppAndMark = async (card: CardRow) => {
    if (!card.whatsappUrl) return;
    window.open(card.whatsappUrl, "_blank", "noopener,noreferrer");
    await fetch("/api/admin/loyalty", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "mark_notified",
        cardId: card.id,
        kind: card.status === "completed" ? "completed" : "reminder",
      }),
    });
    load();
  };

  const statusBadge = (status: string) => {
    switch (status) {
      case "completed":
        return { text: lbl("مكتملة (جاهزة للاستلام)", "Completed (Ready)"), cls: "bg-green-100 text-green-700" };
      case "active":
        return { text: lbl("نشطة", "Active"), cls: "bg-blue-100 text-blue-700" };
      case "redeemed":
        return { text: lbl("تم الاستبدال", "Redeemed"), cls: "bg-amber-100 text-amber-800" };
      case "expired":
        return { text: lbl("منتهية الصلاحية", "Expired"), cls: "bg-red-100 text-red-600" };
      default:
        return { text: status, cls: "bg-black/10 text-black" };
    }
  };

  const filteredCards = statusFilter === "all" ? cards : cards.filter((c) => c.status === statusFilter);
  const input = "w-full border border-black/15 rounded-lg px-3 py-2 text-sm bg-white";

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed top-4 start-1/2 -translate-x-1/2 z-50 bg-green-600 text-white font-bold px-6 py-3 rounded-full shadow-xl">
          {toast}
        </div>
      )}

      {/* 1. إعدادات برنامج الولاء */}
      {settings && (
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="font-extrabold text-lg text-primary-c">
                🎁 {lbl("إعدادات بطاقة ولاء مطعم الجودي", "Jowdi Loyalty Card Settings")}
              </h3>
              <p className="text-xs text-muted-c mt-0.5">
                {lbl(
                  "يُضاف ختم واحد لكل مبلغ محدد في الفاتورة (مثلاً 3.000 د.ب = ختم واحد) على الأصناف المؤهلة فقط. لاستثناء الماء والمشروبات أوقف خيار (مشمول في الولاء) من تبويب القائمة.",
                  "1 stamp is awarded per set spend amount on eligible items only. Exclude water/drinks from the Menu tab."
                )}
              </p>
            </div>
            <button
              onClick={() => setSettings((p) => (p ? { ...p, isActive: !p.isActive } : p))}
              className={`px-4 py-2 rounded-full text-xs font-bold ${
                settings.isActive ? "bg-green-500 text-white" : "bg-red-100 text-red-600"
              }`}
            >
              {settings.isActive ? lbl("البرنامج: مفعل ✓", "Program: Active ✓") : lbl("البرنامج: متوقف", "Program: Paused")}
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="text-xs font-bold text-muted-c block mb-1">
                {lbl("عدد الأختام للوجبة المجانية", "Required Stamps")}
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={settings.requiredStamps}
                onChange={(e) => setSettings((p) => (p ? { ...p, requiredStamps: Number(e.target.value) } : p))}
                className={input}
                dir="ltr"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-muted-c block mb-1">
                {lbl("قيمة الفاتورة لكل ختم واحد (د.ب)", "Spend Per 1 Stamp (BHD)")}
              </label>
              <input
                type="number"
                step="0.100"
                min={0.1}
                value={settings.minOrderAmount}
                onChange={(e) => setSettings((p) => (p ? { ...p, minOrderAmount: e.target.value } : p))}
                className={input}
                dir="ltr"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-muted-c block mb-1">
                {lbl("صلاحية البطاقة من أول ختم (أيام)", "Card Validity (Days)")}
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={settings.cardValidityDays}
                onChange={(e) => setSettings((p) => (p ? { ...p, cardValidityDays: Number(e.target.value) } : p))}
                className={input}
                dir="ltr"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-muted-c block mb-1">
                {lbl("التذكير قبل انتهاء البطاقة (أيام)", "Remind Before Expiry (Days)")}
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={settings.reminderDaysBefore}
                onChange={(e) => setSettings((p) => (p ? { ...p, reminderDaysBefore: Number(e.target.value) } : p))}
                className={input}
                dir="ltr"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-black/10">
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => setSettings((p) => (p ? { ...p, whatsappEnabled: !p.whatsappEnabled } : p))}
                className={`px-4 py-2 rounded-full text-xs font-bold ${
                  settings.whatsappEnabled ? "bg-emerald-600 text-white" : "bg-black/10 text-muted-c"
                }`}
              >
                {settings.whatsappEnabled
                  ? lbl("إرسال واتساب التلقائي (Cloud API): مفعل", "Auto WhatsApp (Cloud API): Enabled")
                  : lbl("إرسال واتساب التلقائي (Cloud API): معطل", "Auto WhatsApp (Cloud API): Disabled")}
              </button>
              <span className="text-xs text-muted-c" dir="ltr">
                WhatsApp: +{restaurantWa}
              </span>
            </div>

            <div className="flex gap-2">
              <button
                onClick={runReminders}
                disabled={busy}
                className="px-4 py-2 rounded-lg text-xs font-bold border border-emerald-600 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
              >
                📩 {lbl("فحص وإرسال التذكيرات الآن", "Run Reminders Now")}
              </button>
              <button
                onClick={saveSettings}
                disabled={busy}
                className="btn-primary px-6 py-2 rounded-lg text-sm font-bold disabled:opacity-50"
              >
                {lbl("حفظ الإعدادات", "Save Settings")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. إدارة الأطباق المجانية */}
      <div className="card p-5 space-y-4">
        <div>
          <h3 className="font-extrabold text-lg text-primary-c">
            🍽️ {lbl("الأطباق المجانية المتاحة للاستبدال", "Free Reward Dishes")}
          </h3>
          <p className="text-xs text-muted-c mt-0.5">
            {lbl(
              "حدد الأطباق (والأحجام) التي تظهر للزبون عند اكتمال أختامه. الوجبة المجانية متاحة للاستلام أو الصالة فقط.",
              "Select dishes (and sizes) customers can claim when completing their card. Pickup & Dine-in only."
            )}
          </p>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 items-end bg-black/[0.03] p-4 rounded-xl border border-black/5">
          <div>
            <label className="text-xs font-bold text-muted-c block mb-1">{lbl("اختر الطبق", "Select Dish")}</label>
            <select
              value={selectedItemId}
              onChange={(e) => handleItemChange(e.target.value)}
              className={input}
            >
              <option value="">{lbl("— اختر طبقاً من القائمة —", "— Choose a dish —")}</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {ar ? it.nameAr : it.nameEn} ({Number(it.basePrice).toFixed(3)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-muted-c block mb-1">{lbl("الحجم (إن وجد)", "Size (if any)")}</label>
            <select
              value={selectedSizeId}
              onChange={(e) => setSelectedSizeId(e.target.value ? Number(e.target.value) : "")}
              disabled={itemSizes.length === 0}
              className={`${input} disabled:bg-black/5 disabled:text-muted-c`}
            >
              {itemSizes.length === 0 ? (
                <option value="">{lbl("سعر واحد (بدون أحجام)", "Single size")}</option>
              ) : (
                itemSizes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {ar ? s.nameAr : s.nameEn} — {Number(s.price).toFixed(3)}
                  </option>
                ))
              )}
            </select>
          </div>

          <button
            onClick={addReward}
            disabled={busy || !selectedItemId || (itemSizes.length > 0 && !selectedSizeId)}
            className="btn-accent py-2.5 px-4 rounded-lg text-sm font-bold disabled:opacity-40"
          >
            + {lbl("إضافة كوجبة مجانية", "Add Reward Dish")}
          </button>
        </div>

        {rewards.length === 0 ? (
          <div className="text-center py-8 text-sm text-muted-c border border-dashed border-black/15 rounded-xl">
            {lbl("لم تتم إضافة أي أطباق مجانية بعد. أضف طبقاً واحداً على الأقل ليظهر للعملاء.", "No reward dishes added yet.")}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {rewards.map((r) => (
              <div
                key={r.id}
                className="border border-black/10 rounded-xl p-3 flex items-center justify-between gap-2 bg-white"
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate">
                    {ar ? r.nameAr : r.nameEn}
                    {(r.sizeNameAr || r.sizeNameEn) && (
                      <span className="text-accent-c"> — {ar ? r.sizeNameAr : r.sizeNameEn}</span>
                    )}
                  </div>
                  <div className="text-xs text-muted-c mt-0.5">
                    {lbl("السعر الأصلي:", "Original:")} {Number(r.price).toFixed(3)} {lbl("د.ب", "BHD")}
                    {!r.itemAvailable && (
                      <span className="text-red-500 font-bold ms-2">({lbl("غير متاح حالياً", "Unavailable")})</span>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => removeReward(r.id)}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 shrink-0"
                >
                  {lbl("إزالة", "Remove")}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. بطاقات العملاء وتذكيرات الواتساب */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-extrabold text-lg text-primary-c">
            🪪 {lbl("بطاقات العملاء المسجلة", "Customer Loyalty Cards")} ({filteredCards.length})
          </h3>
          <div className="flex gap-1.5 flex-wrap">
            {(
              [
                ["all", lbl("الكل", "All")],
                ["completed", lbl("مكتملة", "Completed")],
                ["active", lbl("نشطة", "Active")],
                ["redeemed", lbl("مستبدلة", "Redeemed")],
                ["expired", lbl("منتهية", "Expired")],
              ] as const
            ).map(([val, text]) => (
              <button
                key={val}
                onClick={() => setStatusFilter(val)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                  statusFilter === val ? "btn-primary" : "bg-black/5 text-muted-c hover:bg-black/10"
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/10 text-muted-c text-xs">
                <th className="py-2 text-start">{lbl("العميل", "Customer")}</th>
                <th className="py-2 text-start px-2">{lbl("الهاتف", "Phone")}</th>
                <th className="py-2 text-start px-2">{lbl("الأختام", "Stamps")}</th>
                <th className="py-2 text-start px-2">{lbl("الحالة", "Status")}</th>
                <th className="py-2 text-start px-2">{lbl("تاريخ الانتهاء", "Expires At")}</th>
                <th className="py-2 text-end">{lbl("إشعار واتساب", "WhatsApp")}</th>
              </tr>
            </thead>
            <tbody>
              {filteredCards.map((c) => {
                const badge = statusBadge(c.status);
                const notified =
                  c.status === "completed" ? Boolean(c.completedNotifiedAt) : Boolean(c.reminderSentAt);
                return (
                  <tr key={c.id} className="border-b border-black/5 hover:bg-black/[0.02]">
                    <td className="py-2.5 font-bold">{c.customerName}</td>
                    <td className="py-2.5 px-2" dir="ltr">{c.customerPhone}</td>
                    <td className="py-2.5 px-2 font-extrabold text-primary-c" dir="ltr">
                      {c.stampsCount} / {c.requiredStamps}
                    </td>
                    <td className="py-2.5 px-2">
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${badge.cls}`}>
                        {badge.text}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-xs" dir="ltr">
                      {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString("en-GB") : "—"}
                    </td>
                    <td className="py-2.5 text-end">
                      {c.whatsappUrl ? (
                        <button
                          onClick={() => openWhatsAppAndMark(c)}
                          className={`text-xs font-bold px-3 py-1.5 rounded-full ${
                            notified
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-emerald-600 text-white hover:bg-emerald-700"
                          }`}
                        >
                          {c.status === "completed"
                            ? notified
                              ? lbl("✓ تم إشعار الفوز (إعادة)", "✓ Notified (Resend)")
                              : lbl("💬 إرسال تبشير الوجبة", "💬 Send Reward Msg")
                            : notified
                              ? lbl("✓ تم التذكير (إعادة)", "✓ Reminded (Resend)")
                              : lbl("💬 إرسال تذكير واتساب", "💬 Send Reminder")}
                        </button>
                      ) : (
                        <span className="text-xs text-muted-c">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredCards.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-c">
                    {lbl("لا توجد بطاقات ولاء بعد", "No loyalty cards yet")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}