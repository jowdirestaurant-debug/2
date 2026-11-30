"use client";

import { useMemo, useState } from "react";
import type { Locale } from "@/lib/i18n";

export type CatalogSize = {
  id: number;
  itemId: number;
  nameAr: string;
  nameEn: string;
  price: string;
  discountPercent: string;
  isAvailable: boolean;
  sortOrder: number;
};

export type CatalogItem = {
  id: number;
  categoryId: number;
  nameAr: string;
  nameEn: string;
  descriptionAr: string | null;
  descriptionEn: string | null;
  imageUrl: string | null;
  basePrice: string;
  discountPercent: string;
  isAvailable: boolean;
  sortOrder: number;
};

export type CatalogCategory = {
  id: number;
  nameAr: string;
  nameEn: string;
  imageUrl?: string | null;
  isActive: boolean;
  sortOrder: number;
};

function calcFinalPrice(priceStr: string, discStr: string): number {
  const base = Number(priceStr) || 0;
  const disc = Number(discStr) || 0;
  const finalVal = disc > 0 ? base * (1 - disc / 100) : base;
  return Math.round(finalVal * 1000) / 1000;
}

export default function MenuCatalogModal({
  open,
  onClose,
  locale,
  categories,
  items,
  sizes,
}: {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  categories: CatalogCategory[];
  items: CatalogItem[];
  sizes: CatalogSize[];
}) {
  const ar = locale === "ar";
  const currency = ar ? "د.ب" : "BHD";
  const [selectedCatId, setSelectedCatId] = useState<number | "all">("all");

  const activeCategories = useMemo(
    () =>
      [...categories]
        .filter((c) => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id),
    [categories]
  );

  const visibleItems = useMemo(() => {
    return [...items]
      .filter((it) => it.isAvailable)
      .filter((it) => (selectedCatId === "all" ? true : it.categoryId === selectedCatId))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }, [items, selectedCatId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden bg-surface shadow-2xl border border-black/10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* رأس النافذة */}
        <div
          className="px-4 sm:px-6 py-3.5 text-white flex items-center justify-between gap-3 shrink-0"
          style={{
            background: "linear-gradient(135deg, var(--primary-dark) 0%, var(--primary) 65%, var(--accent) 100%)",
          }}
        >
          <div>
            <h3 className="font-extrabold text-base sm:text-lg leading-tight">
              {ar ? "قائمة الطعام — عرض الأسعار والأحجام" : "Menu Catalog — Prices & Sizes"}
            </h3>
            <p className="text-[11px] text-white/85 mt-0.5">
              {ar ? "وضع تصفح فقط دون إمكانية الطلب" : "Browse-only view without ordering"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ar ? "إغلاق" : "Close"}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-sm font-bold transition"
          >
            ✕
          </button>
        </div>

        {/* شريط تصفية الأقسام */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-black/10 bg-black/[0.02] flex items-center gap-2 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setSelectedCatId("all")}
            className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap transition ${
              selectedCatId === "all"
                ? "btn-primary text-white"
                : "bg-white border border-black/10 text-muted-c hover:text-primary-c"
            }`}
          >
            {ar ? "الكل" : "All"}
          </button>
          {activeCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCatId(cat.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap transition ${
                selectedCatId === cat.id
                  ? "btn-primary text-white"
                  : "bg-white border border-black/10 text-muted-c hover:text-primary-c"
              }`}
            >
              {ar ? cat.nameAr : cat.nameEn}
            </button>
          ))}
        </div>

        {/* قائمة الأطباق والصور والأحجام */}
        <div className="p-4 sm:p-6 overflow-y-auto grid sm:grid-cols-2 gap-3.5">
          {visibleItems.map((item) => {
            const itemSizes = sizes
              .filter((s) => s.itemId === item.id && s.isAvailable)
              .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
            const desc = ar ? item.descriptionAr : item.descriptionEn;
            const baseFinal = calcFinalPrice(item.basePrice, item.discountPercent);
            const hasBaseDisc = Number(item.discountPercent) > 0;

            return (
              <div
                key={item.id}
                className="border border-black/10 rounded-xl p-3 bg-white flex gap-3 items-start"
              >
                <div className="w-20 h-20 rounded-lg bg-black/5 overflow-hidden flex items-center justify-center text-2xl shrink-0">
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageUrl}
                      alt={ar ? item.nameAr : item.nameEn}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    "🍽️"
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="font-extrabold text-sm text-primary-c leading-snug">
                    {ar ? item.nameAr : item.nameEn}
                  </div>
                  {desc && (
                    <p className="text-[11px] text-muted-c line-clamp-2 mt-0.5 leading-relaxed">
                      {desc}
                    </p>
                  )}

                  {itemSizes.length > 0 ? (
                    <div className="mt-2 space-y-1">
                      {itemSizes.map((sz) => {
                        const szFinal = calcFinalPrice(sz.price, sz.discountPercent);
                        const hasSzDisc = Number(sz.discountPercent) > 0;
                        return (
                          <div
                            key={sz.id}
                            className="flex items-center justify-between text-xs bg-black/[0.03] px-2.5 py-1 rounded-lg"
                          >
                            <span className="font-bold text-primary-c">
                              {ar ? sz.nameAr : sz.nameEn}
                            </span>
                            <span className="font-extrabold text-accent-c" dir="ltr">
                              {hasSzDisc && (
                                <span className="line-through text-[10px] text-muted-c me-1.5 font-normal">
                                  {Number(sz.price).toFixed(3)}
                                </span>
                              )}
                              {szFinal.toFixed(3)} {currency}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center gap-2 text-xs font-extrabold text-accent-c" dir="ltr">
                      {hasBaseDisc && (
                        <span className="line-through text-[11px] text-muted-c font-normal">
                          {Number(item.basePrice).toFixed(3)}
                        </span>
                      )}
                      <span>
                        {baseFinal.toFixed(3)} {currency}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {visibleItems.length === 0 && (
            <div className="sm:col-span-2 text-center py-10 text-sm text-muted-c">
              {ar ? "لا توجد أطباق متاحة في هذا القسم حالياً." : "No available items in this category."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}