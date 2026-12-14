import type { ReactNode } from "react";
import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { motion } from "motion/react";
import ProductImage from "@/components/product/ProductImage";
import ProductOptionSheet from "@/components/product/ProductOptionSheet";
import ErrorState from "@/components/ui/ErrorState";
import { ProductRailSkeleton } from "@/components/Skeleton";
import { discountBadgeLabel, discountedPrice, formatVnd } from "@/lib/format";
import type { ProductWithCategory } from "@/lib/queries";

export type RailLayout = "tile" | "wide";
export type RailTone = "plain" | "banner-primary" | "banner-info";

export default function ProductRail({
  title,
  products,
  loading,
  error = null,
  onRetry,
  href,
  layout = "tile",
  tone = "plain",
  subtitle,
  icon,
  headerRight,
  emptyText = "Chưa có món nào ở đây.",
}: {
  title: ReactNode;
  products: ProductWithCategory[] | null;
  loading: boolean;
  error?: Error | null;
  onRetry?: () => void;
  href?: string;
  layout?: RailLayout;
  tone?: RailTone;
  subtitle?: string;
  icon?: ReactNode;
  headerRight?: ReactNode;
  emptyText?: string;
}) {
  // `onBanner` chỉ còn quyết định màu đĩa icon (xem `iconTone` bên dưới) và
  // shadow mặc định của RailCard — dải màu phủ kín section đã bỏ (xem lý do
  // ở phần header bên dưới).
  const onBanner = tone !== "plain";
  // "banner-primary" và "plain" giờ trông giống hệt nhau (cả hai đều dùng
  // đĩa cam) nên chỉ còn một nhánh thật sự khác: info hay không.
  const iconTone = tone === "banner-info" ? "bg-info/10 text-info" : "bg-primary/10 text-primary";

  const [quickAddSlug, setQuickAddSlug] = useState("");

  const body =
    loading && !products ? (
      <ProductRailSkeleton layout={layout} />
    ) : error ? (
      <ErrorState onRetry={onRetry} />
    ) : !products || products.length === 0 ? (
      <p className="px-1 py-6 text-center text-body-sm text-on-surface-variant">{emptyText}</p>
    ) : (
      <ul className="no-scrollbar -mx-1 flex gap-3.5 overflow-x-auto px-1 pb-1.5 scroll-smooth">
        {products.map((p) => (
          <li key={p.id} className="shrink-0">
            <RailCard
              product={p}
              layout={layout}
              onBanner={onBanner}
              onQuickAdd={() => setQuickAddSlug(p.slug)}
            />
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <section className="mt-6 px-margin-mobile md:px-gutter">
      {/*
       * Trước đây "Must Try" và "Ăn Ngon Rẻ" phủ kín section bằng dải màu
       * (bg-info/bg-primary-container) với thẻ kéo đè lên trên (-mt-12) —
       * đúng kiểu "app đồ ăn AI" ồn ào mà cả đợt redesign đang gỡ bỏ, và làm
       * 2/3 khối trên trang chủ đối chọi màu với 1 khối còn lại (Flash Sale)
       * dùng nền trắng. Giờ CẢ BA dùng chung một vỏ card trắng; bản sắc mỗi
       * khối đến từ ĐĨA ICON nhuộm màu nhẹ (cùng khuôn với ErrorState.tsx,
       * StoreStatus.tsx) thay vì cả dải nền — accent hiếm mới có sức nặng.
       */}
      <div className="overflow-hidden rounded-card-lg bg-surface-container-lowest shadow-card border border-outline-variant/40">
        <header className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 border-b border-outline-variant/40">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {icon && (
              <span className={`grid size-8 shrink-0 place-items-center rounded-full ${iconTone}`}>
                {icon}
              </span>
            )}
            <div className="flex items-center gap-2">
              <h2 className="text-headline-sm font-extrabold tracking-tight text-on-surface">{title}</h2>
              {headerRight}
            </div>
            {subtitle && (
              <span className="rounded-full bg-sale px-2.5 py-0.5 text-label-xs font-bold text-on-sale shadow-badge">
                {subtitle}
              </span>
            )}
          </div>

          {href && (
            <Link
              to={href}
              className="flex shrink-0 items-center gap-0.5 text-label-sm font-semibold text-on-surface-variant transition-colors hover:text-primary"
            >
              Xem thêm
              <ChevronRight size={15} strokeWidth={2.5} />
            </Link>
          )}
        </header>

        <div className="p-3.5">{body}</div>
      </div>
      </section>

      {/* Sheet phải nằm TRONG cây JSX trả về — trước đây đặt sau `return` nên
          không bao giờ render và nút "Nhanh thêm" im lặng không làm gì. */}
      {quickAddSlug && (
        <ProductOptionSheet slug={quickAddSlug} onClose={() => setQuickAddSlug("")} />
      )}
    </>
  );
}

function RailCard({
  product,
  layout,
  onBanner,
  onQuickAdd,
}: {
  product: ProductWithCategory;
  layout: RailLayout;
  onBanner: boolean;
  onQuickAdd?: () => void;
}) {
  const hasDiscount = product.discount_value > 0;
  const finalPrice = discountedPrice(product.base_price, product.discount_type, product.discount_value);
  const soldOut = !product.is_available;
  const categoryName = product.categories?.name ?? null;

  const priceBlock = (
    <div className="mt-1.5 flex flex-col">
      <span className={`text-label-lg font-extrabold ${soldOut ? "text-outline" : "text-primary"}`}>
        {formatVnd(finalPrice)}
      </span>
      {hasDiscount && (
        <span className="text-label-xs text-on-surface-variant line-through">
          {formatVnd(product.base_price)}
        </span>
      )}
    </div>
  );

  if (layout === "wide") {
    return (
      <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
        <Link
          to={`/mon/${product.slug}`}
          className="group relative flex w-72 gap-3.5 rounded-card p-2 border border-outline-variant/60 bg-surface-container-lowest shadow-card transition-all hover:shadow-card-hover focus-visible:outline-none"
        >
          <ProductImage
            src={product.image_url}
            alt={product.name}
            fallbackIcon={product.categories?.icon}
            className={`size-20 shrink-0 rounded-card-sm ${soldOut ? "opacity-45 grayscale" : ""}`}
            width={400}
            height={400}
          />

          <div className="flex min-w-0 flex-1 flex-col justify-center">
            <h3 className="line-clamp-2 text-label-md font-semibold leading-tight text-on-surface group-hover:text-primary transition-colors">
              {product.name}
            </h3>

            {categoryName && (
              <span className="mt-1 w-fit rounded-full bg-primary-fixed/80 px-2 py-0.5 text-label-xs font-semibold text-on-primary-fixed">
                {categoryName}
              </span>
            )}

            {priceBlock}

            {!soldOut && onQuickAdd && (
              <motion.button
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.9 }}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickAdd();
                }}
                aria-label={`Nhanh thêm ${product.name} vào giỏ`}
                className="absolute top-2 right-2 z-20 grid size-10 shrink-0 place-items-center rounded-full bg-primary text-on-primary shadow-cta transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <Plus size={18} strokeWidth={2.8} />
              </motion.button>
            )}
          </div>
        </Link>
      </motion.div>
    );
  }

  return (
    <motion.div whileHover={{ y: -3 }} whileTap={{ scale: 0.96 }}>
      <Link
        to={`/mon/${product.slug}`}
        className={`group relative flex w-36 flex-col rounded-card p-2 border border-outline-variant/50 transition-all focus-visible:outline-none ${
          onBanner ? "bg-surface-container-lowest shadow-card" : "bg-surface-container-lowest hover:shadow-card-hover"
        }`}
      >
        <div className="relative overflow-hidden rounded-card-sm bg-surface-container/70">
          <ProductImage
            src={product.image_url}
            alt={product.name}
            fallbackIcon={product.categories?.icon}
            className={`aspect-square w-full ${soldOut ? "opacity-45 grayscale" : ""}`}
            width={400}
            height={400}
            imgClassName="transition-transform duration-500 ease-out group-hover:scale-108"
          />

          {hasDiscount && !soldOut && (
            <span className="absolute right-0 top-0 rounded-bl-card-sm bg-sale px-2 py-0.5 text-label-xs font-extrabold text-on-sale shadow-badge">
              {discountBadgeLabel(product.discount_type, product.discount_value)}
            </span>
          )}

          {soldOut && (
            <span className="absolute left-2 top-2 rounded-full bg-on-surface/80 px-2 py-0.5 text-label-xs text-surface-container-lowest backdrop-blur-md">
              Tạm hết
            </span>
          )}
        </div>

        {categoryName && (
          <p className="mt-2 truncate text-label-xs font-medium text-on-surface-variant">{categoryName}</p>
        )}

        <h3 className="mt-0.5 line-clamp-2 text-label-md font-semibold leading-tight text-on-surface group-hover:text-primary transition-colors">
          {product.name}
        </h3>

        {priceBlock}

        {!soldOut && onQuickAdd && (
          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickAdd();
            }}
            aria-label={`Nhanh thêm ${product.name} vào giỏ`}
            className="absolute top-2 right-2 z-20 grid size-10 shrink-0 place-items-center rounded-full bg-primary text-on-primary shadow-cta transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <Plus size={18} strokeWidth={2.8} />
          </motion.button>
        )}
      </Link>
    </motion.div>
  );
}
