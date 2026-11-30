"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Locale } from "@/lib/i18n";
import MenuCatalogModal, {
  type CatalogCategory,
  type CatalogItem,
  type CatalogSize,
} from "@/components/MenuCatalogModal";

export default function CatalogViewClient({
  locale,
  categories,
  items,
  sizes,
}: {
  locale: Locale;
  categories: CatalogCategory[];
  items: CatalogItem[];
  sizes: CatalogSize[];
}) {
  const [open, setOpen] = useState(true);
  const router = useRouter();

  const handleClose = () => {
    setOpen(false);
    router.push("/");
  };

  return (
    <main className="min-h-screen bg-surface">
      <MenuCatalogModal
        open={open}
        onClose={handleClose}
        locale={locale}
        categories={categories}
        items={items}
        sizes={sizes}
      />
    </main>
  );
}