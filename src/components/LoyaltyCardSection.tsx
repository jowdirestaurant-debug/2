"use client";

import type { Locale } from "@/lib/i18n";

export type LoyaltyRewardOption = {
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

export type LoyaltyData = {
  loggedIn: boolean;
  settings: {
    isActive: boolean;
    requiredStamps: number;
    minOrderAmount: string;
    cardValidityDays: number;
  };
  activeCard: {
    id: number;
    stampsCount: number;
    requiredStamps: number;
    firstStampAt: string | null;
    expiresAt: string | null;
    daysRemaining: number | null;
  } | null;
  completedCards: {
    id: number;
    stampsCount: number;
    requiredStamps: number;
    createdAt: string;
  }[];
  hasRewardReady: boolean;
  rewardOptions: LoyaltyRewardOption[];
};

function formatSpendValue(raw: string): string {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return "3";
  return Number.isInteger(num) ? String(num) : num.toFixed(3).replace(/\.?0+$/, "");
}

function formatDate(iso: string, ar: boolean) {
  return new Intl.DateTimeFormat(ar ? "ar-BH" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

/** ختم جودي الدائري بحجم متوازن للجوال والكمبيوتر */
function JowdiStamp({ filled, index, isLast }: { filled: boolean; index: number; isLast: boolean }) {
  if (filled) {
    return (
      <div className="flex items-center justify-center shrink-0">
        <div
          className="w-11 h-11 sm:w-12 sm:h-12 md:w-[52px] md:h-[52px] rounded-full border-2 border-primary-c bg-primary-c/[0.08] p-0.5 flex items-center justify-center -rotate-6 shadow-sm select-none"
          style={{ boxShadow: "inset 0 0 0 1px rgba(184,115,51,0.35)" }}
        >
          <div className="w-full h-full rounded-full border border-dashed border-accent-c flex flex-col items-center justify-center leading-none">
            <span className="text-[5.5px] text-accent-c tracking-widest">★ ★ ★</span>
            <span className="font-black text-primary-c text-[10.5px] sm:text-xs my-0.5">
              جودي
            </span>
            <span className="text-[6px] font-extrabold uppercase tracking-[0.14em] text-accent-c">
              JOWDI
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center shrink-0">
      <div
        className={`w-11 h-11 sm:w-12 sm:h-12 md:w-[52px] md:h-[52px] rounded-full border-[1.5px] border-dashed flex flex-col items-center justify-center select-none ${
          isLast
            ? "border-accent-c/75 bg-accent-c/[0.06] text-accent-c"
            : "border-black/15 bg-black/[0.02] text-muted-c"
        }`}
      >
        {isLast ? (
          <>
            <span className="text-sm leading-none">🎁</span>
            <span className="text-[8.5px] font-bold mt-0.5">{index}</span>
          </>
        ) : (
          <>
            <span className="text-[10.5px] sm:text-xs font-extrabold opacity-65">{index}</span>
            <span className="text-[6.5px] font-bold uppercase tracking-wider opacity-40">JOWDI</span>
          </>
        )}
      </div>
    </div>
  );
}

export function LoyaltyCardSection({
  locale,
  loyalty,
  hasRewardInCart,
  onOpenRewardPicker,
}: {
  locale: Locale;
  loyalty: LoyaltyData | null;
  hasRewardInCart: boolean;
  onOpenRewardPicker: () => void;
}) {
  const ar = locale === "ar";
  if (!loyalty || !loyalty.settings.isActive) return null;

  const currency = ar ? "دينار" : "BHD";
  const requiredStamps = loyalty.activeCard?.requiredStamps || loyalty.settings.requiredStamps || 9;
  const spendLabel = formatSpendValue(loyalty.settings.minOrderAmount);
  const stampsCount = loyalty.hasRewardReady
    ? requiredStamps
    : loyalty.activeCard?.stampsCount ?? 0;
  const remaining = Math.max(0, requiredStamps - stampsCount);
  const progressPct = Math.min(100, Math.round((stampsCount / Math.max(1, requiredStamps)) * 100));

  return (
    <section id="loyalty" className="max-w-3xl mx-auto px-3 sm:px-4 pt-6 pb-1">
      <div className="card overflow-hidden border border-accent-c/30 shadow-md">
        {/* رأس البطاقة المدمج */}
        <div
          className="px-3.5 sm:px-4 py-2.5 text-white flex items-center justify-between gap-2"
          style={{
            background: "linear-gradient(135deg, var(--primary-dark) 0%, var(--primary) 60%, var(--accent) 100%)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-full bg-white/15 border border-white/25 flex items-center justify-center text-base shrink-0">
              🎁
            </span>
            <div className="min-w-0">
              <h2 className="font-extrabold text-sm sm:text-base leading-tight truncate">
                {ar ? "بطاقة ولاء مطعم الجودي" : "Jowdi Loyalty Stamp Card"}
              </h2>
              <p className="text-[10.5px] sm:text-[11px] text-white/85 truncate">
                {ar
                  ? `ختم لكل ${spendLabel} ${currency} · ${requiredStamps} أختام = وجبة مجانية`
                  : `1 stamp per ${spendLabel} ${currency} · ${requiredStamps} stamps = Free Meal`}
              </p>
            </div>
          </div>

          {loyalty.loggedIn ? (
            <div className="flex items-center gap-1.5 shrink-0">
              {loyalty.completedCards.length > 0 && (
                <button
                  type="button"
                  onClick={onOpenRewardPicker}
                  className="bg-amber-300 text-black text-[11px] font-extrabold px-3 py-1 rounded-full hover:bg-amber-200 transition"
                >
                  🎉 {ar ? "استلم الوجبة" : "Claim"}
                </button>
              )}
              <span className="bg-white/20 text-white text-xs font-extrabold px-2.5 py-1 rounded-full" dir="ltr">
                {stampsCount}/{requiredStamps}
              </span>
            </div>
          ) : (
            <a
              href="/login"
              className="bg-white text-primary-c hover:bg-white/90 px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-extrabold shadow transition shrink-0"
            >
              {ar ? "سجّل الدخول" : "Login"}
            </a>
          )}
        </div>

        {/* جسم البطاقة المدمج والمتجاوب */}
        <div className="p-3 sm:p-4 space-y-2.5">
          {loyalty.loggedIn && loyalty.hasRewardReady && (
            <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-extrabold text-amber-900">
                🎉 {ar
                  ? "اكتملت بطاقتك! اختر وجبتك المجانية الآن — الوجبة المجانية لا تشمل طلبات التوصيل."
                  : "Card complete! Pick your free meal now — excludes delivery orders."}
              </span>
              <button
                type="button"
                onClick={onOpenRewardPicker}
                className="btn-accent px-3.5 py-1 rounded-full text-[11px] font-extrabold"
              >
                {hasRewardInCart ? (ar ? "تغيير الوجبة" : "Change") : (ar ? "اختيار الوجبة" : "Pick Meal")}
              </button>
            </div>
          )}

          {/* صف الأختام: سطر متناسق في الكمبيوتر ومرن في الجوال */}
          <div className="flex items-center justify-start sm:justify-center gap-1.5 sm:gap-2 overflow-x-auto pb-1">
            {Array.from({ length: requiredStamps }, (_, idx) => (
              <JowdiStamp
                key={idx}
                index={idx + 1}
                filled={idx < stampsCount}
                isLast={idx === requiredStamps - 1}
              />
            ))}
          </div>

          <div className="w-full h-1.5 rounded-full bg-black/10 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%`, background: "var(--accent)" }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] sm:text-xs">
            <div className="font-bold text-primary-c">
              {!loyalty.loggedIn
                ? ar
                  ? `سجّل الدخول لحسابك لتجمع ختم جودي مع كل ${spendLabel} ${currency} تنفقها`
                  : `Sign in to earn a Jowdi stamp for every ${spendLabel} ${currency} you spend`
                : loyalty.hasRewardReady
                  ? ar
                    ? "بطاقتك مكتملة وجاهزة للاستبدال!"
                    : "Your card is complete!"
                  : ar
                    ? `متبقي ${remaining} أختام للحصول على وجبتك المجانية`
                    : `${remaining} stamp(s) left for your free meal`}
            </div>

            <div className="text-[10.5px] sm:text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-black/5 text-primary-c">
              {loyalty.loggedIn && loyalty.activeCard?.expiresAt ? (
                <>
                  ⏳ {ar ? "ينتهي:" : "Expires:"} <span>{formatDate(loyalty.activeCard.expiresAt, ar)}</span>
                  {loyalty.activeCard.daysRemaining !== null && (
                    <span className="text-accent-c ms-1">
                      ({ar ? `${loyalty.activeCard.daysRemaining} يوم` : `${loyalty.activeCard.daysRemaining}d`})
                    </span>
                  )}
                </>
              ) : (
                <>
                  ⏳{" "}
                  {ar
                    ? `صلاحية ${loyalty.settings.cardValidityDays} يوماً من أول ختم`
                    : `Valid ${loyalty.settings.cardValidityDays}d from first stamp`}
                </>
              )}
            </div>
          </div>

          <div className="text-[10px] sm:text-[10.5px] text-muted-c border-t border-black/5 pt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
            <span>
              • {ar
                ? `ختم لكل ${spendLabel} ${currency} عند الطلب من الموقع`
                : `1 stamp per ${spendLabel} ${currency} on website orders`}
            </span>
            <span>• {ar ? "لا يشمل الماء والمشروبات" : "Excludes water & drinks"}</span>
            <span>• {ar ? "الوجبة المجانية لا تشمل طلبات التوصيل" : "Free meal excludes delivery orders"}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/** نافذة اختيار الوجبة المجانية عند اكتمال البطاقة */
export function RewardPickerModal({
  open,
  locale,
  rewards,
  requiredStamps,
  onSelect,
  onClose,
}: {
  open: boolean;
  locale: Locale;
  rewards: LoyaltyRewardOption[];
  requiredStamps: number;
  onSelect: (reward: LoyaltyRewardOption) => void;
  onClose: () => void;
}) {
  if (!open) return null;
  const ar = locale === "ar";
  const currency = ar ? "د.ب" : "BHD";

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="card w-full max-w-2xl max-h-[85vh] overflow-y-auto p-5 sm:p-6 bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-black/10">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold bg-amber-100 text-amber-800 px-3 py-1 rounded-full mb-2">
              🎉 {ar ? `اكتملت ${requiredStamps}/${requiredStamps} أختام جودي!` : `${requiredStamps}/${requiredStamps} Jowdi Stamps Complete!`}
            </div>
            <h3 className="text-lg sm:text-xl font-extrabold text-primary-c">
              {ar ? "اختر وجبتك المجانية الآن" : "Choose Your Free Meal Now"}
            </h3>
            <p className="text-xs text-muted-c mt-1">
              {ar
                ? "يمكنك طلبها لوحدها بسعر 0.000 د.ب — الوجبة المجانية لا تشمل طلبات التوصيل."
                : "Order it on its own for 0.000 BHD — free meal excludes delivery orders."}
            </p>
          </div>
          <button onClick={onClose} className="text-muted-c hover:text-red-500 text-xl font-bold">
            ✕
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 mt-5">
          {rewards.map((r) => (
            <div
              key={r.rewardId}
              className="border border-black/10 rounded-xl p-3 flex items-center gap-3 hover:border-accent-c transition bg-white"
            >
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-lg bg-black/5 overflow-hidden flex items-center justify-center text-2xl shrink-0">
                {r.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.imageUrl} alt={ar ? r.nameAr : r.nameEn} className="w-full h-full object-cover" />
                ) : (
                  "🍽️"
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-extrabold text-sm text-primary-c truncate">
                  {ar ? r.nameAr : r.nameEn}
                </div>
                {(r.sizeNameAr || r.sizeNameEn) && (
                  <div className="text-xs font-bold text-accent-c">
                    {ar ? r.sizeNameAr : r.sizeNameEn}
                  </div>
                )}
                <div className="text-xs mt-1 flex items-center gap-2 flex-wrap">
                  <span className="line-through text-muted-c">
                    {Number(r.originalPrice).toFixed(3)} {currency}
                  </span>
                  <span className="font-extrabold text-green-600">
                    0.000 {currency} ({ar ? "مجاناً" : "FREE"})
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelect(r)}
                className="btn-primary px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0"
              >
                {ar ? "اختيار" : "Select"}
              </button>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full mt-5 py-2.5 rounded-xl bg-black/5 text-sm font-bold text-muted-c hover:bg-black/10"
        >
          {ar ? "لاحقاً" : "Later"}
        </button>
      </div>
    </div>
  );
}