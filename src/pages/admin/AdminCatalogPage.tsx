import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Coins, ImagePlus, Percent, Plus, Search, Trash2, X } from "lucide-react";
import { useAsync } from "@/hooks/useAsync";
import { discountAmountLabel, discountedPrice, formatVnd } from "@/lib/format";
import { normalizeSearch, toSlug } from "@/lib/text";
import { toast } from "@/store/toast";
import ProductImage from "@/components/product/ProductImage";
import { useThumbFallback } from "@/hooks/useThumbFallback";
import { FormField, LabeledSwitch, MoneyInput, Toggle, inputClass } from "@/components/admin/AdminForm";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/Skeleton";
import { BulkDeleteBar, SelectCheckbox, useBulkSelection } from "@/components/admin/BulkSelect";
import Pagination from "@/components/admin/Pagination";
import {
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  fetchAdminCategories,
  fetchAdminProductRows,
  setProductAvailability,
  updateCategory,
  updateProduct,
  uploadProductImage,
  type AdminCategory,
  type AdminProductRow,
  type ProductFormValues,
} from "@/lib/adminQueries";

type Tab = "products" | "categories";
type RunFn = (action: () => Promise<unknown>, okMessage: string) => Promise<void>;

/** Số dòng mỗi trang ở danh sách: đủ để soát nhanh trên điện thoại, không phải cuộn quá dài. */
const PRODUCTS_PER_PAGE = 12;
const CATEGORIES_PER_PAGE = 12;

export default function AdminCatalogPage() {
  const state = useAsync(
    async () => ({
      products: await fetchAdminProductRows(),
      categories: await fetchAdminCategories(),
    }),
    [],
  );

  const [tab, setTab] = useState<Tab>("products");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLElement>(null);

  const run: RunFn = async (action, okMessage) => {
    try {
      await action();
      toast.success(okMessage);
      state.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không lưu được, thử lại nhé.");
    }
  };

  const products = state.data?.products ?? [];
  const categories = state.data?.categories ?? [];

  const visible = useMemo(() => {
    const q = normalizeSearch(query);
    if (!q) return products;
    return products.filter((p) => normalizeSearch(p.name).includes(q));
  }, [products, query]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PRODUCTS_PER_PAGE));
  // Xoá/tìm xong tổng số trang co lại thì kẹp về trang cuối còn dữ liệu.
  const currentPage = Math.min(page, pageCount);
  const pageProducts = useMemo(
    () => visible.slice((currentPage - 1) * PRODUCTS_PER_PAGE, currentPage * PRODUCTS_PER_PAGE),
    [visible, currentPage],
  );

  const selected = products.find((p) => p.id === selectedId) ?? null;
  // Chọn nhiều chỉ tính các dòng trong trang đang xem.
  const bulk = useBulkSelection(pageProducts.map((p) => p.id));

  // Đổi trang thì bỏ chọn cũ — "Chọn tất cả" chỉ có nghĩa trong trang đang xem,
  // giữ tick cũ sẽ khiến thanh xoá báo số lệch với thứ thật sự bị xoá.
  const clearBulk = bulk.clear;
  useEffect(() => {
    clearBulk();
  }, [currentPage, clearBulk]);

  /**
   * Mobile: form sửa nằm DƯỚI danh sách nên bấm một dòng trông như không có gì
   * xảy ra. Cuộn cửa sổ tới form, chừa 12px cho dễ thở.
   *
   * Tự tính toạ độ rồi `window.scrollTo` thay vì `scrollIntoView`: khung `<aside>`
   * luôn nằm sẵn trên trang (lúc chưa chọn thì là ô “Chọn một món để sửa”), nên
   * toạ độ đúng ngay cả khi form chưa kịp render — không phải chờ.
   */
  function scrollToForm() {
    if (!window.matchMedia("(max-width: 1279px)").matches) return;
    const el = formRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: window.scrollY + el.getBoundingClientRect().top - 12,
      behavior: reduce ? "auto" : "smooth",
    });
  }

  // Bấm dòng đã chọn sẵn thì state không đổi nên effect không chạy; các handler
  // bên dưới gọi thẳng `scrollToForm` để lần bấm nào cũng có phản hồi.
  useEffect(() => {
    if (!selectedId && !creating) return;
    requestAnimationFrame(scrollToForm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, creating]);

  return (
    <div className="flex flex-col gap-space-lg">
      <nav className="flex items-center gap-1 text-label-sm text-on-surface-variant">
        Quản lý
        <ChevronRight size={14} strokeWidth={2.2} />
        <span className="text-on-surface">Thực đơn</span>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-card-lg bg-surface-container-lowest p-5 shadow-card">
        <div className="min-w-0">
          <h1 className="text-headline-sm text-on-surface">Quản lý thực đơn</h1>
          <p className="mt-1 max-w-[56ch] text-body-sm text-on-surface-variant">
            Tắt “còn bán” là món biến thành “Tạm hết” bên khách ngay. Xoá món thì đơn cũ vẫn
            giữ nguyên tên và giá đã đặt.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectedId(null);
            setCreating(true);
            setTab("products");
            scrollToForm();
          }}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-card bg-primary-container px-4 text-label-lg text-on-primary-container transition-opacity hover:opacity-90"
        >
          <Plus size={17} strokeWidth={2.4} />
          Thêm món
        </button>
      </header>

      <div className="flex gap-2">
        <TabButton active={tab === "products"} onClick={() => setTab("products")}>
          Món ăn ({products.length})
        </TabButton>
        <TabButton active={tab === "categories"} onClick={() => setTab("categories")}>
          Danh mục ({categories.length})
        </TabButton>
      </div>

      {state.loading ? (
        <Skeleton className="h-64 w-full rounded-card" />
      ) : state.error ? (
        <ErrorState onRetry={state.reload} />
      ) : tab === "categories" ? (
        <CategoryPanel categories={categories} onRun={run} />
      ) : (
        <div className="flex flex-col gap-gutter-mobile xl:flex-row xl:gap-gutter">
          <section
            ref={listRef}
            className="flex min-w-0 flex-1 flex-col gap-space-md rounded-card-lg bg-surface-container-lowest p-4 shadow-card"
          >
            <div className="relative">
              <Search
                size={16}
                strokeWidth={2.2}
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant"
              />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm món theo tên…"
                className="min-h-[44px] w-full rounded-card border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container"
              />
            </div>

            {visible.length === 0 ? (
              <EmptyState icon="🍽️" title="Không có món nào khớp" />
            ) : (
              <>
                <BulkDeleteBar
                  selection={bulk}
                  items={pageProducts}
                  noun="món"
                  nameOf={(p) => p.name}
                  deleteOne={(p) => deleteProduct(p.id)}
                  onDone={() => {
                    setSelectedId(null);
                    state.reload();
                  }}
                />
                <ul className="flex flex-col divide-y divide-outline-variant">
                  {pageProducts.map((p) => (
                    <ProductRow
                      key={p.id}
                      product={p}
                      active={p.id === selectedId}
                      checked={bulk.isSelected(p.id)}
                      onCheck={() => bulk.toggle(p.id)}
                      onSelect={() => {
                        setCreating(false);
                        setSelectedId(p.id);
                        scrollToForm();
                      }}
                      onToggle={() =>
                        void run(
                          () => setProductAvailability(p.id, !p.is_available),
                          p.is_available ? `Đã tắt bán "${p.name}".` : `Đã bật bán lại "${p.name}".`,
                        )
                      }
                    />
                  ))}
                </ul>
                <Pagination
                  page={currentPage}
                  pageSize={PRODUCTS_PER_PAGE}
                  total={visible.length}
                  onChange={(p) => {
                    setPage(p);
                    // Đang đứng ở đáy danh sách; nhảy trang mà không cuộn lên thì
                    // người dùng thấy mấy dòng cuối và tưởng danh sách đứng yên.
                    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  noun="món"
                />
              </>
            )}
          </section>

          <aside ref={formRef} className="w-full shrink-0 xl:w-[400px]">
            {creating ? (
              <ProductForm
                key="new"
                categories={categories}
                onClose={() => setCreating(false)}
                onRun={run}
              />
            ) : selected ? (
              <ProductForm
                key={selected.id}
                product={selected}
                categories={categories}
                onClose={() => setSelectedId(null)}
                onRun={run}
              />
            ) : (
              <div className="rounded-card-lg border border-dashed border-outline-variant p-6 text-center text-body-sm text-on-surface-variant">
                Chọn một món để sửa, hoặc bấm “Thêm món”.
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-[44px] rounded-card px-4 text-label-md transition-colors ${
        active
          ? "bg-primary-container text-on-primary-container"
          : "border border-outline-variant text-on-surface-variant hover:bg-surface-container"
      }`}
    >
      {children}
    </button>
  );
}

function ProductRow({
  product,
  active,
  checked,
  onCheck,
  onSelect,
  onToggle,
}: {
  product: AdminProductRow;
  active: boolean;
  checked: boolean;
  onCheck: () => void;
  onSelect: () => void;
  onToggle: () => void;
}) {
  const meta = [
    product.categories?.name ?? "chưa có danh mục",
    product.is_featured ? "nổi bật" : "",
    product.discount_value > 0
      ? `giảm ${discountAmountLabel(product.discount_type, product.discount_value)}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    // Mobile: tên món chiếm trọn một dòng (tối đa 2 dòng), giá + công tắc
    // xuống hàng dưới. Trước đây giá và công tắc nằm cùng hàng với tên nên
    // tên chỉ còn vài ký tự — không đọc được món nào với món nào.
    <li
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-card px-2 py-2.5 transition-colors ${
        active ? "bg-surface-container" : "hover:bg-surface-container-low"
      }`}
    >
      <div className="flex min-w-0 flex-1 basis-full items-start gap-2 sm:basis-auto sm:items-center sm:gap-3">
        <SelectCheckbox checked={checked} onChange={onCheck} label={`Chọn ${product.name}`} />
        <button
          type="button"
          onClick={onSelect}
          className="flex min-h-[44px] min-w-0 flex-1 items-start gap-3 text-left sm:items-center"
        >
          <ProductImage
            src={product.image_url}
            alt={product.name}
            className="size-11 shrink-0 rounded-card-sm"
            width={400}
            height={400}
          />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 break-words text-body-md text-on-surface">
              {product.name}
            </p>
            <p className="truncate text-label-sm text-on-surface-variant">{meta}</p>
          </div>
        </button>
      </div>

      <div className="flex w-full shrink-0 items-center justify-between gap-2 sm:w-auto sm:justify-end">
        <span className="text-label-md text-primary">{formatVnd(product.base_price)}</span>

        {/* Công tắc còn/hết hàng: thao tác nhiều nhất trong ngày nên để ngay
            ngoài danh sách, không chôn trong form. */}
        <LabeledSwitch
          on={product.is_available}
          onChange={onToggle}
          onLabel="Còn bán"
          offLabel="Tạm hết"
          tone="danger"
        />
      </div>
    </li>
  );
}

function ProductForm({
  product,
  categories,
  onClose,
  onRun,
}: {
  product?: AdminProductRow;
  categories: AdminCategory[];
  onClose: () => void;
  onRun: RunFn;
}) {
  const isNew = !product;
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const [values, setValues] = useState<ProductFormValues>({
    name: product?.name ?? "",
    slug: product?.slug ?? "",
    description: product?.description ?? "",
    category_id: product?.category_id ?? null,
    base_price: product?.base_price ?? 0,
    discount_type: product?.discount_type ?? "percent",
    discount_value: product?.discount_value ?? 0,
    image_url: product?.image_url ?? null,
    is_available: product?.is_available ?? true,
    is_featured: product?.is_featured ?? false,
    sort_order: product?.sort_order ?? 0,
  });

  function set<K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  async function onPickImage(file: File) {
    setUploading(true);
    try {
      const url = await uploadProductImage(file);
      set("image_url", url);
      toast.success("Đã tải ảnh lên.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Tải ảnh thất bại.");
    } finally {
      setUploading(false);
    }
  }

  function submit() {
    const name = values.name.trim();
    if (!name) {
      toast.error("Món phải có tên.");
      return;
    }
    if (!Number.isFinite(values.base_price) || values.base_price < 0) {
      toast.error("Giá không hợp lệ.");
      return;
    }

    const payload: ProductFormValues = {
      ...values,
      name,
      slug: values.slug.trim() || toSlug(name),
      description: values.description?.trim() || null,
    };

    if (isNew) {
      void onRun(() => createProduct(payload), `Đã thêm "${name}".`).then(onClose);
    } else {
      void onRun(() => updateProduct(product!.id, payload), "Đã lưu thay đổi.");
    }
  }

  return (
    <section className="flex flex-col gap-space-md rounded-card-lg bg-surface-container-lowest p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-label-lg text-on-surface">{isNew ? "Thêm món mới" : "Sửa món"}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="inline-flex size-11 items-center justify-center rounded-card text-on-surface-variant transition-colors hover:bg-surface-container"
        >
          <X size={17} strokeWidth={2.4} />
        </button>
      </div>

      <div className="flex items-center gap-3">
        <ProductImage
          src={values.image_url}
          alt={values.name || "Ảnh món"}
          className="size-20 shrink-0 rounded-card-sm"
        />
        <div className="flex flex-col gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/webp,image/jpeg,image/png,image/avif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onPickImage(file);
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-card border border-outline-variant px-3 text-label-md text-on-surface transition-colors hover:bg-surface-container disabled:opacity-50"
          >
            <ImagePlus size={16} strokeWidth={2.2} />
            {uploading ? "Đang tải…" : values.image_url ? "Đổi ảnh" : "Tải ảnh lên"}
          </button>
          <p className="text-label-xs text-on-surface-variant">WEBP/JPG/PNG/AVIF, tối đa 15MB — tự nén khi tải lên</p>
        </div>
      </div>

      <FormField label="Tên món">
        <input
          value={values.name}
          onChange={(e) => {
            const name = e.target.value;
            setValues((v) => ({
              ...v,
              name,
              // Món mới: slug bám theo tên. Món cũ giữ nguyên slug vì đổi là
              // hỏng link khách đã lưu.
              slug: isNew ? toSlug(name) : v.slug,
            }));
          }}
          className={inputClass}
        />
      </FormField>

      <FormField label="Đường dẫn (slug)" hint={isNew ? undefined : "Đổi slug sẽ làm hỏng link cũ"}>
        <input
          value={values.slug}
          onChange={(e) => set("slug", e.target.value)}
          className={inputClass}
        />
      </FormField>

      <FormField label="Mô tả">
        <textarea
          rows={2}
          value={values.description ?? ""}
          onChange={(e) => set("description", e.target.value)}
          className={inputClass}
        />
      </FormField>

      <FormField label="Danh mục">
        <select
          value={values.category_id ?? ""}
          onChange={(e) => set("category_id", e.target.value || null)}
          className={inputClass}
        >
          <option value="">— chưa xếp danh mục —</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.icon ? `${c.icon} ` : ""}
              {c.name}
            </option>
          ))}
        </select>
      </FormField>

      <FormField label="Giá (đ)">
        <MoneyInput value={values.base_price} onChange={(v) => set("base_price", v)} />
      </FormField>

      <div className="flex flex-col gap-1.5">
        <label className="text-label-md text-on-surface">Giảm giá</label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => set("discount_type", "percent")}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-card border text-label-md font-semibold transition-all ${
              values.discount_type === "percent"
                ? "border-primary bg-primary-container text-on-primary-container shadow-sm"
                : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container"
            }`}
          >
            <Percent size={16} strokeWidth={2.4} />
            Theo phần trăm (%)
          </button>
          <button
            type="button"
            onClick={() => set("discount_type", "fixed")}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-card border text-label-md font-semibold transition-all ${
              values.discount_type === "fixed"
                ? "border-primary bg-primary-container text-on-primary-container shadow-sm"
                : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container"
            }`}
          >
            <Coins size={16} strokeWidth={2.4} />
            Số tiền cố định (đ)
          </button>
        </div>
      </div>

      <FormField
        label={values.discount_type === "percent" ? "Mức giảm (%)" : "Số tiền giảm (đ)"}
        hint={
          values.discount_value > 0
            ? `Giá còn ${formatVnd(
                discountedPrice(values.base_price, values.discount_type, values.discount_value),
              )}`
            : "Để 0 = không giảm"
        }
      >
        {values.discount_type === "percent" ? (
          <input
            inputMode="numeric"
            value={String(values.discount_value)}
            onChange={(e) =>
              set("discount_value", Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0))
            }
            className={inputClass}
          />
        ) : (
          <MoneyInput value={values.discount_value} onChange={(v) => set("discount_value", v)} />
        )}
      </FormField>

      <FormField label="Thứ tự hiển thị" hint="Số nhỏ hiện trước">
        <input
          inputMode="numeric"
          value={String(values.sort_order)}
          onChange={(e) => set("sort_order", Number(e.target.value.replace(/\D/g, "")) || 0)}
          className={inputClass}
        />
      </FormField>

      <div className="flex flex-col gap-2">
        <Toggle
          label="Còn bán"
          hint="Tắt là khách thấy “Tạm hết”"
          on={values.is_available}
          onChange={(v) => set("is_available", v)}
        />
        <Toggle
          label="Món nổi bật"
          hint="Hiện ở dải “Must Try” trang chủ"
          on={values.is_featured}
          onChange={(v) => set("is_featured", v)}
        />
      </div>

      <button
        type="button"
        onClick={submit}
        className="min-h-[44px] rounded-card bg-inverse-surface px-4 text-label-lg text-inverse-on-surface"
      >
        {isNew ? "Thêm món" : "Lưu thay đổi"}
      </button>

      {!isNew && (
        <button
          type="button"
          onClick={() => {
            if (!confirm(`Xoá "${product!.name}" khỏi thực đơn?\n\nĐơn cũ vẫn giữ nguyên tên và giá đã đặt.`)) return;
            onClose();
            void onRun(() => deleteProduct(product!.id), "Đã xoá món.");
          }}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-card border border-outline-variant text-label-md text-error transition-colors hover:bg-error-container"
        >
          <Trash2 size={16} strokeWidth={2.2} />
          Xoá món này
        </button>
      )}
    </section>
  );
}

/**
 * Badge tròn dùng chung: vừa là preview (ảnh nếu có, không thì icon emoji),
 * vừa là nút bấm để mở file picker tải ảnh — không cần thêm ô "chọn ảnh"
 * riêng, bấm thẳng lên badge là đủ, hợp không gian hẹp của form/hàng danh mục.
 */
function CategoryImageBadge({
  imageUrl,
  icon,
  uploading,
  onPick,
}: {
  imageUrl: string | null;
  icon: string | null;
  uploading: boolean;
  onPick: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  // Ảnh danh mục mới có thumbnail 400px; ảnh cũ chưa chạy script tối ưu thì
  // `-thumb` trả 404 — rơi về ẢNH GỐC, không để badge mất ảnh/emoji.
  const { src, showImage, onError } = useThumbFallback(imageUrl);

  return (
    <button
      type="button"
      onClick={() => fileRef.current?.click()}
      disabled={uploading}
      title="Bấm để tải ảnh danh mục"
      aria-label={imageUrl ? "Đổi ảnh danh mục" : "Tải ảnh cho danh mục"}
      className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full border border-outline-variant bg-surface-container text-xl transition-opacity hover:opacity-80 disabled:opacity-50"
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/webp,image/jpeg,image/png,image/avif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onPick(file);
        }}
      />
      {showImage ? (
        <img
          src={src!}
          alt=""
          loading="lazy"
          decoding="async"
          onError={onError}
          className="size-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{icon || "🍽️"}</span>
      )}
    </button>
  );
}

function CategoryPanel({ categories, onRun }: { categories: AdminCategory[]; onRun: RunFn }) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [page, setPage] = useState(1);

  // Cùng kiểu phân trang với tab Món ăn. Xoá danh mục làm tổng trang co lại
  // thì kẹp về trang cuối còn dữ liệu.
  const pageCount = Math.max(1, Math.ceil(categories.length / CATEGORIES_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const pageCategories = categories.slice(
    (currentPage - 1) * CATEGORIES_PER_PAGE,
    currentPage * CATEGORIES_PER_PAGE,
  );

  async function onPickImage(file: File) {
    setUploading(true);
    try {
      setImageUrl(await uploadProductImage(file));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Tải ảnh thất bại.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="flex flex-col gap-space-md rounded-card-lg bg-surface-container-lowest p-4 shadow-card">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          setName("");
          setIcon("");
          setImageUrl(null);
          void onRun(
            () =>
              createCategory({
                name: n,
                slug: toSlug(n),
                icon: icon.trim() || null,
                image_url: imageUrl,
                sort_order: categories.length + 1,
              }),
            `Đã thêm danh mục "${n}".`,
          );
        }}
      >
        <CategoryImageBadge
          imageUrl={imageUrl}
          icon={icon || null}
          uploading={uploading}
          onPick={onPickImage}
        />
        <input
          value={icon}
          onChange={(e) => setIcon(e.target.value)}
          placeholder="🍜"
          aria-label="Biểu tượng danh mục (dùng khi chưa có ảnh)"
          className="min-h-[44px] w-14 rounded-card border border-outline-variant bg-surface-container-lowest px-2 text-center text-body-md focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container"
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Tên danh mục mới"
          className="min-h-[44px] min-w-0 flex-1 rounded-card border border-outline-variant bg-surface-container-lowest px-3 text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container"
        />
        <button
          type="submit"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-card bg-primary-container px-4 text-label-md text-on-primary-container"
        >
          <Plus size={16} strokeWidth={2.4} />
          Thêm
        </button>
      </form>

      <ul className="flex flex-col divide-y divide-outline-variant">
        {pageCategories.map((c) => (
          <CategoryRow key={c.id} category={c} onRun={onRun} />
        ))}
      </ul>

      <Pagination
        page={currentPage}
        pageSize={CATEGORIES_PER_PAGE}
        total={categories.length}
        onChange={setPage}
        noun="danh mục"
        alwaysShow
      />
    </section>
  );
}

function CategoryRow({ category: c, onRun }: { category: AdminCategory; onRun: RunFn }) {
  const [uploading, setUploading] = useState(false);

  async function onPickImage(file: File) {
    setUploading(true);
    try {
      const url = await uploadProductImage(file);
      void onRun(() => updateCategory(c.id, { image_url: url }), "Đã cập nhật ảnh danh mục.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Tải ảnh thất bại.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <li className="flex items-center gap-3 py-2.5">
      <CategoryImageBadge imageUrl={c.image_url} icon={c.icon} uploading={uploading} onPick={onPickImage} />

      <input
        defaultValue={c.name}
        onBlur={(e) => {
          const next = e.target.value.trim();
          if (!next || next === c.name) {
            e.target.value = c.name;
            return;
          }
          void onRun(() => updateCategory(c.id, { name: next }), "Đã đổi tên danh mục.");
        }}
        className="min-h-[44px] min-w-0 flex-1 rounded-card border border-outline-variant bg-surface-container-lowest px-3 text-body-md text-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container"
      />

      <LabeledSwitch
        on={c.is_active}
        onChange={() =>
          void onRun(
            () => updateCategory(c.id, { is_active: !c.is_active }),
            c.is_active ? "Đã ẩn danh mục." : "Đã hiện lại danh mục.",
          )
        }
        onLabel="Đang hiện"
        offLabel="Đang ẩn"
      />

      <button
        type="button"
        onClick={() => {
          if (!confirm(`Xoá danh mục "${c.name}"?`)) return;
          void onRun(() => deleteCategory(c.id), "Đã xoá danh mục.");
        }}
        aria-label={`Xoá ${c.name}`}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-card text-error transition-colors hover:bg-error-container"
      >
        <Trash2 size={16} strokeWidth={2.2} />
      </button>
    </li>
  );
}
