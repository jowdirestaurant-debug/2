import { cookies } from "next/headers";
import { db } from "@/db";
import { categories, menuItems, itemSizes } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import { normalizeLocale } from "@/lib/i18n";
import CatalogViewClient from "./CatalogViewClient";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const cookieStore = await cookies();
  const rawLocale = cookieStore.get("locale")?.value ?? cookieStore.get("lang")?.value ?? "ar";
  const locale = normalizeLocale(rawLocale);

  const [cats, items, sizes] = await Promise.all([
    db.select().from(categories).where(eq(categories.isActive, true)).orderBy(asc(categories.sortOrder), asc(categories.id)),
    db.select().from(menuItems).where(eq(menuItems.isAvailable, true)).orderBy(asc(menuItems.sortOrder), asc(menuItems.id)),
    db.select().from(itemSizes).where(eq(itemSizes.isAvailable, true)).orderBy(asc(itemSizes.sortOrder), asc(itemSizes.id)),
  ]);

  return (
    <CatalogViewClient
      locale={locale}
      categories={cats}
      items={items}
      sizes={sizes}
    />
  );
}