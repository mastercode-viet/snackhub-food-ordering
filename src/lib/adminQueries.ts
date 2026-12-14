import { supabase } from "@/lib/supabase";
import type { OrderItemView } from "@/lib/queries";
import type { Tables } from "@/types/database";
import { mondayOf } from "@/lib/format";
import {
  IMAGE_BANNER_MAX_WIDTH,
  IMAGE_MAIN_MAX_WIDTH,
  optimizeProductImage,
} from "@/lib/productImageOptimize";

/**
 * Truy vấn chỉ Admin dùng. Ghi được hay không là do RLS (`is_admin()`) quyết
 * định, không phải do UI — ẩn nút chỉ là tiện, không phải hàng rào.
 */

export type ToppingGroupFull = Tables<"topping_groups"> & {
  topping_items: Tables<"topping_items">[];
};

export async function fetchToppingGroups(): Promise<ToppingGroupFull[]> {
  const { data, error } = await supabase
    .from("topping_groups")
    .select("*, topping_items(*)")
    .order("sort_order");

  if (error) throw error;

  const groups = data as ToppingGroupFull[];
  for (const g of groups) g.topping_items.sort((a, b) => a.sort_order - b.sort_order);
  return groups;
}

export async function createToppingGroup(name: string): Promise<Tables<"topping_groups">> {
  const { data, error } = await supabase
    .from("topping_groups")
    .insert({ name })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function renameToppingGroup(id: string, name: string): Promise<void> {
  const { error } = await supabase.from("topping_groups").update({ name }).eq("id", id);
  if (error) throw error;
}

/** Xoá nhóm kéo theo topping con và các dòng gán (FK cascade). Đơn cũ không đụng tới. */
export async function deleteToppingGroup(id: string): Promise<void> {
  const { error } = await supabase.from("topping_groups").delete().eq("id", id);
  if (error) throw error;
}

export async function createToppingItem(
  groupId: string,
  name: string,
  priceDelta: number,
  sortOrder: number,
): Promise<Tables<"topping_items">> {
  const { data, error } = await supabase
    .from("topping_items")
    .insert({ group_id: groupId, name, price_delta: priceDelta, sort_order: sortOrder })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateToppingItem(
  id: string,
  patch: Partial<Pick<Tables<"topping_items">, "name" | "price_delta" | "is_available">>,
): Promise<void> {
  const { error } = await supabase.from("topping_items").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteToppingItem(id: string): Promise<void> {
  const { error } = await supabase.from("topping_items").delete().eq("id", id);
  if (error) throw error;
}

// ── Biến thể / nhóm lựa chọn của món ─────────────────────────────────────
//
// Mì có nhiều loại (Mì rau củ, Mì trộn xúc xích…) và đồ uống có size M/L:
// đó là `product_option_groups` với price_mode = "replace", mỗi lựa chọn mang
// GIÁ BÁN tuyệt đối. Nhóm "chọn nhiều" (price_mode = "delta") thì cộng thêm.

export type AdminOptionGroup = Tables<"product_option_groups"> & {
  product_options: Tables<"product_options">[];
  /** Nhóm dùng chung: product_id = null, gán cho từng món qua bảng nối. */
  shared?: boolean;
};

function sortOptionGroups(groups: AdminOptionGroup[]): AdminOptionGroup[] {
  for (const group of groups) {
    group.product_options.sort((a, b) => a.sort_order - b.sort_order);
  }
  return groups.sort((a, b) => a.sort_order - b.sort_order);
}

/** Nhóm biến thể DÙNG CHUNG (vd Size M/L) — tạo một lần, gán cho nhiều món. */
export async function fetchSharedOptionGroups(): Promise<AdminOptionGroup[]> {
  const { data, error } = await supabase
    .from("product_option_groups")
    .select("*, product_options(*)")
    .is("product_id", null)
    .order("sort_order")
    .order("name");

  if (error) throw error;
  return sortOptionGroups((data as AdminOptionGroup[]).map((g) => ({ ...g, shared: true })));
}

/** group_id → danh sách product_id đang được gán nhóm dùng chung. */
export async function fetchOptionGroupAssignments(): Promise<Record<string, string[]>> {
  const { data, error } = await supabase
    .from("product_option_group_links")
    .select("product_id, group_id");

  if (error) {
    // Chưa chạy migration nhóm dùng chung: PostgREST trả 42P01 hoặc PGRST205
    // (không thấy bảng trong schema cache). Coi như chưa gán món nào.
    if (
      error.code === "42P01" ||
      error.code === "PGRST205" ||
      /product_option_group_links/i.test(error.message ?? "")
    ) {
      return {};
    }
    throw error;
  }

  const byGroup: Record<string, string[]> = {};
  for (const row of data ?? []) {
    (byGroup[row.group_id] ??= []).push(row.product_id);
  }
  return byGroup;
}

/** Thay toàn bộ danh sách món được gán một nhóm dùng chung. */
export async function setOptionGroupProducts(
  groupId: string,
  productIds: string[],
): Promise<void> {
  const { error: delErr } = await supabase
    .from("product_option_group_links")
    .delete()
    .eq("group_id", groupId);
  if (delErr) throw delErr;

  if (productIds.length === 0) return;

  const { error } = await supabase
    .from("product_option_group_links")
    .insert(productIds.map((product_id) => ({ product_id, group_id: groupId })));
  if (error) throw error;
}

export async function fetchProductOptionGroups(productId: string): Promise<AdminOptionGroup[]> {
  const { data, error } = await supabase
    .from("product_option_groups")
    .select("*, product_options(*)")
    .eq("product_id", productId)
    .order("sort_order");

  if (error) throw error;

  return sortOptionGroups(data as AdminOptionGroup[]);
}

/**
 * Tạo nhóm biến thể.
 * `productId = null` để tạo nhóm DÙNG CHUNG (size M/L cho nhiều món).
 * - "single": khách chọn đúng 1, giá lựa chọn THAY giá gốc (biến thể mì…).
 * - "size": khách chọn đúng 1, giá lựa chọn CỘNG THÊM vào giá gốc — dùng cho
 *   size M/L của đồ uống: M để 0đ, L là phần chênh lệch. Nhờ vậy combo giữ
 *   nguyên giá combo và chỉ cộng phần up-size.
 * - "multi": khách chọn nhiều, giá lựa chọn CỘNG THÊM vào giá gốc.
 */
export async function createOptionGroup(input: {
  /** null = nhóm dùng chung, gán cho món qua bảng nối. */
  productId: string | null;
  name: string;
  mode: "single" | "size" | "multi";
  sortOrder: number;
}): Promise<void> {
  const single = input.mode !== "multi";
  const { error } = await supabase.from("product_option_groups").insert({
    product_id: input.productId,
    name: input.name,
    is_required: single,
    min_select: single ? 1 : 0,
    max_select: single ? 1 : 5,
    quantity_enabled: false,
    price_mode: input.mode === "single" ? "replace" : "delta",
    sort_order: input.sortOrder,
  });
  if (error) throw error;
}

export async function updateOptionGroup(
  id: string,
  patch: Partial<
    Pick<
      Tables<"product_option_groups">,
      "name" | "is_required" | "min_select" | "max_select" | "price_mode" | "quantity_enabled"
    >
  >,
): Promise<void> {
  const { error } = await supabase.from("product_option_groups").update(patch).eq("id", id);
  if (error) throw error;
}

/** Xoá nhóm kéo theo các lựa chọn bên trong (FK cascade). Đơn cũ giữ snapshot. */
export async function deleteOptionGroup(id: string): Promise<void> {
  const { error } = await supabase.from("product_option_groups").delete().eq("id", id);
  if (error) throw error;
}

export async function createOption(input: {
  groupId: string;
  name: string;
  /** Với nhóm "single": giá bán tuyệt đối. Với nhóm "multi": phụ phí. */
  price: number;
  sortOrder: number;
}): Promise<void> {
  const { error } = await supabase.from("product_options").insert({
    group_id: input.groupId,
    name: input.name,
    price_delta: input.price,
    sort_order: input.sortOrder,
    is_available: true,
  });
  if (error) throw error;
}

export async function updateOption(
  id: string,
  patch: Partial<Pick<Tables<"product_options">, "name" | "price_delta" | "is_available">>,
): Promise<void> {
  const { error } = await supabase.from("product_options").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteOption(id: string): Promise<void> {
  const { error } = await supabase.from("product_options").delete().eq("id", id);
  if (error) throw error;
}

export type AdminProduct = Pick<Tables<"products">, "id" | "name" | "base_price">;

export async function fetchAdminProducts(): Promise<AdminProduct[]> {
  const { data, error } = await supabase.from("products").select("id, name, base_price").order("name");
  if (error) throw error;
  return data;
}

/** productIds đang gán cho từng nhóm. */
export async function fetchAssignments(): Promise<Record<string, string[]>> {
  const { data, error } = await supabase
    .from("product_topping_groups")
    .select("product_id, topping_group_id");

  if (error) throw error;

  const byGroup: Record<string, string[]> = {};
  for (const row of data) {
    (byGroup[row.topping_group_id] ??= []).push(row.product_id);
  }
  return byGroup;
}

/** Thay toàn bộ danh sách món của một nhóm. */
export async function setGroupProducts(groupId: string, productIds: string[]): Promise<void> {
  const { error: delErr } = await supabase
    .from("product_topping_groups")
    .delete()
    .eq("topping_group_id", groupId);
  if (delErr) throw delErr;

  if (productIds.length === 0) return;

  const { error } = await supabase
    .from("product_topping_groups")
    .insert(productIds.map((product_id) => ({ product_id, topping_group_id: groupId })));
  if (error) throw error;
}

// ── Đơn hàng ─────────────────────────────────────────────────────────────
//
// Admin đọc thẳng bảng `orders` (policy orders_admin_all), không qua RPC
// get_order_by_code như khách — khách không có quyền SELECT nên mới phải đi
// đường hàm security definer đó.

export type OrderStatus = Tables<"orders">["status"];

export type AdminOrder = Pick<
  Tables<"orders">,
  | "id"
  | "order_code"
  | "status"
  | "payment_method"
  | "payment_status"
  | "customer_name"
  | "customer_phone"
  | "building"
  | "floor"
  | "room"
  | "class_name"
  | "delivery_note"
  | "delivery_method"
  | "desired_delivery_time"
  | "subtotal"
  | "discount_amount"
  | "discount_code"
  | "shipping_fee"
  | "total_amount"
  | "cancel_reason"
  | "cancelled_at"
  | "completed_at"
  | "created_at"
  | "collected_by_staff_id"
  | "assigned_staff_id"
> & {
  order_items: OrderItemView[];
  /**
   * Null nếu chưa thu (payment_status khác 'paid'), hoặc nếu người xem là
   * staff thường và không phải người đã thu — RLS staff_profiles chỉ cho
   * đọc hồ sơ CHÍNH MÌNH, admin mới thấy tên của mọi nhân viên.
   */
  collected_by_staff: Pick<Tables<"staff_profiles">, "id" | "full_name"> | null;
  /** Nhân viên nhận giao — gắn tự động khi đơn chuyển sang 'delivering'. */
  assigned_staff: Pick<Tables<"staff_profiles">, "id" | "full_name"> | null;
};

// orders có 2 FK riêng biệt tới staff_profiles (collected_by_staff_id VÀ
// assigned_staff_id) nên PostgREST bắt buộc chỉ rõ constraint qua "!tên_fk" —
// nếu chỉ ghi "staff_profiles(...)" trần sẽ lỗi "more than one relationship
// found" vì không biết embed theo cột nào.
const ORDER_COLUMNS =
  "id, order_code, status, payment_method, payment_status, customer_name, customer_phone, " +
  "building, floor, room, class_name, delivery_note, delivery_method, desired_delivery_time, subtotal, discount_amount, discount_code, " +
  "shipping_fee, total_amount, cancel_reason, cancelled_at, completed_at, created_at, " +
  "collected_by_staff_id, collected_by_staff:staff_profiles!orders_collected_by_staff_id_fkey(id, full_name), " +
  "assigned_staff_id, assigned_staff:staff_profiles!orders_assigned_staff_id_fkey(id, full_name), " +
  "order_items(id, product_id, product_name, product_image_url, options, combo_id, " +
  "combo_items_snapshot, unit_price, quantity, line_total, item_note)";

export async function fetchAdminOrders(limit = 100): Promise<AdminOrder[]> {
  // 1. Luôn lấy đầy đủ tất cả đơn đang hoạt động (chưa hoàn tất, chưa huỷ)
  // để hàng đợi FIFO không bao giờ bị sót đơn dù có bao nhiêu đơn lịch sử.
  const activeQuery = supabase
    .from("orders")
    .select(ORDER_COLUMNS)
    .in("status", ["pending_confirmation", "preparing", "delivering"])
    .order("created_at", { ascending: true });

  // 2. Lấy thêm các đơn mới nhất (bao gồm cả completed/cancelled gần đây)
  const recentQuery = supabase
    .from("orders")
    .select(ORDER_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);

  const [activeRes, recentRes] = await Promise.all([activeQuery, recentQuery]);
  if (activeRes.error) throw activeRes.error;
  if (recentRes.error) throw recentRes.error;

  const map = new Map<string, AdminOrder>();
  for (const o of (activeRes.data as unknown as AdminOrder[]) ?? []) {
    map.set(o.id, o);
  }
  for (const o of (recentRes.data as unknown as AdminOrder[]) ?? []) {
    map.set(o.id, o);
  }

  return [...map.values()];
}

export type ScheduledOrder = Pick<
  Tables<"orders">,
  | "id"
  | "order_code"
  | "customer_name"
  | "building"
  | "delivery_method"
  | "status"
  | "desired_delivery_time"
  | "payment_method"
  | "payment_status"
>;

/** Đơn hẹn giờ còn chờ xử lý (chưa "Đang giao") — nguồn cho chuông + pop-up cảnh báo giờ hẹn. */
export async function fetchAwaitingScheduledOrders(): Promise<ScheduledOrder[]> {
  const { data, error } = await supabase
    .from("orders")
    .select("id, order_code, customer_name, building, delivery_method, status, desired_delivery_time, payment_method, payment_status")
    .not("desired_delivery_time", "is", null)
    .in("status", ["pending_confirmation", "preparing"])
    .order("desired_delivery_time")
    .limit(100);
  if (error) throw error;
  return data;
}

export const ORDERS_PAGE_SIZE = 20;

/**
 * Một trang đơn cho các tab lịch sử ("Tất cả", "Hoàn tất", "Đã huỷ") — phân trang
 * ở server (range + count) để xem được toàn bộ lịch sử, không bị giới hạn 100 đơn
 * mới nhất như fetchAdminOrders. Tìm kiếm theo mã đơn / tên / SĐT chạy trên toàn
 * bộ đơn, không chỉ trang đang xem.
 */
export async function fetchAdminOrdersPage(opts: {
  page: number;
  status?: Tables<"orders">["status"];
  search?: string;
  /** Toà ("A"…) hoặc "in_store" = chỉ đơn đặt tại quầy. */
  place?: string;
}): Promise<{ rows: AdminOrder[]; total: number }> {
  const from = (opts.page - 1) * ORDERS_PAGE_SIZE;
  let query = supabase
    .from("orders")
    .select(ORDER_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + ORDERS_PAGE_SIZE - 1);

  if (opts.status) query = query.eq("status", opts.status);
  if (opts.place === "in_store") query = query.eq("delivery_method", "in_store");
  else if (opts.place) query = query.eq("building", opts.place);

  // Bỏ ký tự đặc biệt của cú pháp or() PostgREST (dấu phẩy, ngoặc, %, *).
  const q = (opts.search ?? "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim();
  if (q) {
    // Mã đơn gõ thiếu tiền tố / có dấu cách ("9sv3 hrtyzv") vẫn khớp "SH-9SV3HRTYZV".
    const code = q.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^SH/, "");
    const codeFilter = code.length >= 3 ? `,order_code.ilike.%${code}%` : "";
    query = query.or(
      `order_code.ilike.%${q}%,customer_name.ilike.%${q}%,customer_phone.ilike.%${q}%${codeFilter}`,
    );
  }

  const { data, error, count } = await query;
  if (error) throw error;
  return { rows: data as unknown as AdminOrder[], total: count ?? 0 };
}

/** Đếm nhanh đơn "chờ xác nhận" — dùng cho huy hiệu (badge) trên menu Đơn hàng, không kéo cả danh sách. */
export async function fetchPendingOrderCount(): Promise<number> {
  const { count, error } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending_confirmation");

  if (error) throw error;
  return count ?? 0;
}

/**
 * Chỉ set `status`. Trigger orders_stamp_status tự đóng dấu completed_at /
 * cancelled_at — đóng dấu ở client là kiểu gì cũng có ngày lệch giờ máy.
 */
export async function setOrderStatus(id: string, status: OrderStatus): Promise<void> {
  const { error } = await supabase.from("orders").update({ status }).eq("id", id);
  if (error) throw error;
}

export async function cancelOrderAsAdmin(id: string, reason: string): Promise<void> {
  const { error } = await supabase
    .from("orders")
    .update({ status: "cancelled", cancel_reason: reason, cancelled_by: "admin" })
    .eq("id", id);
  if (error) throw error;
}

/**
 * Ghi nhận đã thu tiền (chủ yếu cho COD). paid_at do trigger đóng dấu; với
 * đơn COD, trigger cũng tự gắn collected_by_staff_id = auth.uid() của người
 * gọi (nếu người đó có hồ sơ staff_profiles).
 */
export async function markOrderPaid(id: string): Promise<void> {
  const { error } = await supabase.from("orders").update({ payment_status: "paid" }).eq("id", id);
  if (error) throw error;
}

/**
 * Hoàn tất đơn trong MỘT lần cập nhật, tuỳ chọn ghi nhận thu tiền mặt cùng lúc.
 * Dùng cho đơn "Tại quầy" và nút "Hoàn tất & thu tiền" ngay trên thẻ hàng đợi —
 * trigger orders_stamp_status thấy payment_status = 'paid' ngay trong cùng UPDATE
 * nên cho phép 'completed', và tự gắn collected_by_staff_id.
 */
export async function completeOrder(id: string, collectCash: boolean): Promise<void> {
  const patch = collectCash
    ? { status: "completed" as const, payment_status: "paid" as const }
    : { status: "completed" as const };
  const { error } = await supabase.from("orders").update(patch).eq("id", id);
  if (error) throw error;
}

// ── Thống kê ─────────────────────────────────────────────────────────────
//
// Hai view admin_daily_stats / admin_top_products khai security_invoker=true
// nên chạy theo quyền người gọi: RLS của orders vẫn áp, ai không phải admin
// đọc ra rỗng chứ không thấy doanh thu.

export type DailyStat = {
  day: string;
  total_orders: number;
  completed_orders: number;
  cancelled_orders: number;
  revenue: number;
  total_discount: number;
  avg_order_value: number;
  cod_revenue: number;
  payos_revenue: number;
  sla_breached_orders: number;
  /** Đơn hoàn tất + doanh thu theo hình thức nhận — tổng hai bên = completed_orders / revenue. */
  delivery_orders: number;
  in_store_orders: number;
  delivery_revenue: number;
  in_store_revenue: number;
};

export type TopProduct = { product_name: string; quantity: number; revenue: number };

export type TopCombo = { combo_id: string; combo_name: string; quantity: number; revenue: number };

/** 1 ô trong lưới heatmap Thứ×Giờ. `dow`: 0 = Chủ nhật ... 6 = Thứ 7 (theo Date#getDay()). */
export type HeatmapCell = { dow: number; hour: number; total_orders: number };

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const EMPTY_DAY = {
  total_orders: 0,
  completed_orders: 0,
  cancelled_orders: 0,
  revenue: 0,
  total_discount: 0,
  avg_order_value: 0,
  cod_revenue: 0,
  payos_revenue: 0,
  sla_breached_orders: 0,
  delivery_orders: 0,
  in_store_orders: 0,
  delivery_revenue: 0,
  in_store_revenue: 0,
};

/**
 * View chỉ có dòng cho ngày CÓ đơn. Nếu đổ thẳng ra biểu đồ thì ngày không
 * đơn biến mất và trục ngày thành ra sai — các cột cách đều nhau như thể
 * ngày nào cũng liền ngày nào. Nên dựng đủ dải ngày rồi điền 0 vào chỗ trống.
 *
 * `from`/`to` là chuỗi ISO "YYYY-MM-DD", theo Date Range Picker trên
 * AdminDashboardPage — khác bản cũ chỉ nhận số ngày tính lùi từ hôm nay, bản
 * này cho chọn khoảng bất kỳ trong quá khứ (vd "Tháng trước").
 */
export async function fetchDailyStats(from: string, to: string): Promise<DailyStat[]> {
  const { data, error } = await supabase
    .from("admin_daily_stats")
    .select("*")
    .gte("day", from)
    .lte("day", to)
    .order("day");

  if (error) throw error;

  const byDay = new Map<string, DailyStat>();
  for (const r of data ?? []) {
    byDay.set(r.day as string, {
      day: r.day as string,
      total_orders: Number(r.total_orders),
      completed_orders: Number(r.completed_orders),
      cancelled_orders: Number(r.cancelled_orders),
      revenue: Number(r.revenue),
      total_discount: Number(r.total_discount),
      avg_order_value: Number(r.avg_order_value),
      cod_revenue: Number(r.cod_revenue),
      payos_revenue: Number(r.payos_revenue),
      sla_breached_orders: Number(r.sla_breached_orders),
      delivery_orders: Number(r.delivery_orders),
      in_store_orders: Number(r.in_store_orders),
      delivery_revenue: Number(r.delivery_revenue),
      in_store_revenue: Number(r.in_store_revenue),
    });
  }

  const spine: DailyStat[] = [];
  const cursor = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);

  while (cursor <= end) {
    const key = isoDay(cursor);
    spine.push(byDay.get(key) ?? { day: key, ...EMPTY_DAY });
    cursor.setDate(cursor.getDate() + 1);
  }

  return spine;
}

/** View trả theo từng ngày; gộp lại theo món để ra bảng bán chạy (không cắt giới hạn mặc định). */
export async function fetchTopProducts(from: string, to: string, limit?: number): Promise<TopProduct[]> {
  const { data, error } = await supabase
    .from("admin_top_products")
    .select("product_id, product_name, total_quantity, total_revenue")
    .gte("day", from)
    .lte("day", to)
    .limit(10000);

  if (error) throw error;

  const byId = new Map<string, TopProduct>();
  for (const row of data ?? []) {
    const key = (row.product_id as string) || (row.product_name as string);
    const cur = byId.get(key) ?? { product_name: row.product_name as string, quantity: 0, revenue: 0 };
    cur.quantity += Number(row.total_quantity);
    cur.revenue += Number(row.total_revenue);
    byId.set(key, cur);
  }

  const sorted = [...byId.values()].sort((a, b) => b.quantity - a.quantity);
  return typeof limit === "number" ? sorted.slice(0, limit) : sorted;
}

// ── Thống kê khách (nhận diện theo số điện thoại, chỉ đơn hoàn tất) ────────

export type TopCustomer = {
  customer_phone: string;
  customer_name: string;
  completed_orders: number;
  total_spent: number;
  last_order_at: string;
};

export type CustomerSort = "orders" | "spent";

export async function fetchTopCustomers(from: string, to: string, sort: CustomerSort, limit = 20): Promise<TopCustomer[]> {
  const { data, error } = await supabase.rpc("get_top_customers", { p_from: from, p_to: to, p_sort: sort, p_limit: limit });
  if (error) throw error;
  // numeric về dạng string qua PostgREST — ép lại cho chắc.
  return (data ?? []).map((r) => ({ ...r, completed_orders: Number(r.completed_orders), total_spent: Number(r.total_spent) }));
}

export type CustomerRetention = {
  customers: number;
  repeat_customers: number;
  new_customers: number;
  returning_customers: number;
};

export async function fetchCustomerRetention(from: string, to: string): Promise<CustomerRetention> {
  const { data, error } = await supabase.rpc("get_customer_retention", { p_from: from, p_to: to });
  if (error) throw error;
  const r = data?.[0];
  return {
    customers: Number(r?.customers ?? 0),
    repeat_customers: Number(r?.repeat_customers ?? 0),
    new_customers: Number(r?.new_customers ?? 0),
    returning_customers: Number(r?.returning_customers ?? 0),
  };
}

/** Combo bán chạy — cùng khuôn view day-grain như admin_top_products (không cắt giới hạn mặc định). */
export async function fetchTopCombos(from: string, to: string, limit?: number): Promise<TopCombo[]> {
  const { data, error } = await supabase
    .from("admin_top_combos")
    .select("combo_id, combo_name, total_quantity, total_revenue")
    .gte("day", from)
    .lte("day", to)
    .limit(10000);

  if (error) throw error;

  const byId = new Map<string, TopCombo>();
  for (const row of data ?? []) {
    const id = row.combo_id as string;
    const cur =
      byId.get(id) ?? { combo_id: id, combo_name: row.combo_name as string, quantity: 0, revenue: 0 };
    cur.quantity += Number(row.total_quantity);
    cur.revenue += Number(row.total_revenue);
    byId.set(id, cur);
  }

  const sorted = [...byId.values()].sort((a, b) => b.quantity - a.quantity);
  return typeof limit === "number" ? sorted.slice(0, limit) : sorted;
}

/**
 * Gộp view day-grain (ngày, giờ) thành lưới Thứ×Giờ trong khoảng ngày đang
 * xem. `day` view đã quy đổi về giờ VN nên tính dow trực tiếp từ chuỗi ngày
 * là đúng, không lệch múi giờ trình duyệt.
 */
export async function fetchHeatmap(from: string, to: string): Promise<HeatmapCell[]> {
  const { data, error } = await supabase
    .from("admin_hourly_heatmap")
    .select("day, hour, total_orders")
    .gte("day", from)
    .lte("day", to);

  if (error) throw error;

  const grid = new Map<string, number>();
  for (const row of data ?? []) {
    const day = row.day as string;
    const hour = Number(row.hour);
    const dow = new Date(`${day}T00:00:00`).getDay();
    const key = `${dow}-${hour}`;
    grid.set(key, (grid.get(key) ?? 0) + Number(row.total_orders));
  }

  const cells: HeatmapCell[] = [];
  for (let dow = 0; dow < 7; dow++) {
    for (let hour = 0; hour < 24; hour++) {
      cells.push({ dow, hour, total_orders: grid.get(`${dow}-${hour}`) ?? 0 });
    }
  }
  return cells;
}

export type RevenueBucket = {
  key: string;
  revenue: number;
  completed_orders: number;
  total_orders: number;
};

/**
 * Gộp dữ liệu ngày (từ fetchDailyStats) thành tuần (mốc Thứ 2 đầu tuần) hoặc
 * tháng (YYYY-MM) để vẽ biểu đồ theo Ngày/Tuần/Tháng — fetchDailyStats luôn
 * trả day-grain, việc gộp hiển thị tách riêng để không phải thêm tham số
 * granularity vào tầng fetch.
 */
export function bucketDailyStats(
  daily: DailyStat[],
  granularity: "day" | "week" | "month",
): RevenueBucket[] {
  if (granularity === "day") {
    return daily.map((d) => ({
      key: d.day,
      revenue: d.revenue,
      completed_orders: d.completed_orders,
      total_orders: d.total_orders,
    }));
  }

  const byKey = new Map<string, RevenueBucket>();
  for (const d of daily) {
    const key = granularity === "week" ? mondayOf(d.day) : d.day.slice(0, 7);
    const cur = byKey.get(key) ?? { key, revenue: 0, completed_orders: 0, total_orders: 0 };
    cur.revenue += d.revenue;
    cur.completed_orders += d.completed_orders;
    cur.total_orders += d.total_orders;
    byKey.set(key, cur);
  }

  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

// ── Danh mục ─────────────────────────────────────────────────────────────

export type AdminCategory = Tables<"categories">;

export async function fetchAdminCategories(): Promise<AdminCategory[]> {
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .order("sort_order")
    .order("name");
  if (error) throw error;
  return data;
}

export async function createCategory(input: {
  name: string;
  slug: string;
  icon: string | null;
  image_url: string | null;
  sort_order: number;
}): Promise<void> {
  const { error } = await supabase.from("categories").insert(input);
  if (error) throw error;
}

export async function updateCategory(
  id: string,
  patch: Partial<
    Pick<Tables<"categories">, "name" | "slug" | "icon" | "image_url" | "sort_order" | "is_active">
  >,
): Promise<void> {
  const { error } = await supabase.from("categories").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteCategory(id: string): Promise<void> {
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) throw error;
}

// ── Sản phẩm ─────────────────────────────────────────────────────────────
//
// KHÔNG bao giờ ghi vào products.search_text: đó là cột GENERATED ALWAYS,
// Postgres tự sinh từ name + description (đã lowercase + bỏ dấu). Ghi vào
// là Postgres báo lỗi ngay.

export type AdminProductRow = Tables<"products"> & {
  categories: { name: string } | null;
};

export type ProductFormValues = {
  name: string;
  slug: string;
  description: string | null;
  category_id: string | null;
  base_price: number;
  discount_type: "percent" | "fixed";
  discount_value: number;
  image_url: string | null;
  is_available: boolean;
  is_featured: boolean;
  sort_order: number;
};

export async function fetchAdminProductRows(): Promise<AdminProductRow[]> {
  const { data, error } = await supabase
    .from("products")
    .select("*, categories(name)")
    .order("sort_order")
    .order("name");
  if (error) throw error;
  return data as AdminProductRow[];
}

export async function createProduct(values: ProductFormValues): Promise<void> {
  const { error } = await supabase.from("products").insert(values);
  if (error) throw error;
}

export async function updateProduct(id: string, patch: Partial<ProductFormValues>): Promise<void> {
  const { error } = await supabase.from("products").update(patch).eq("id", id);
  if (error) throw error;
}

/** Postgres 23503 = FK vi phạm — combo_items chặn xoá (ON DELETE RESTRICT) khi món còn nằm trong combo. */
export async function deleteProduct(id: string): Promise<void> {
  const { error } = await supabase.from("products").delete().eq("id", id);
  if (error) {
    if (error.code === "23503") {
      const { data } = await supabase.from("combo_items").select("combos(name)").eq("product_id", id);
      const names = [...new Set((data ?? []).map((r) => r.combos?.name).filter(Boolean))];
      const where = names.length ? `combo ${names.map((n) => `"${n}"`).join(", ")}` : "một combo";
      throw new Error(`Món này đang nằm trong ${where} — gỡ món khỏi combo trước khi xoá.`);
    }
    throw error;
  }
}

/** Thêm/bỏ món khỏi mục trang chủ: Flash Sale (is_flash_sale) hoặc Must Try (is_featured). */
export async function setProductHomeFlag(
  id: string,
  flag: "is_flash_sale" | "is_featured",
  on: boolean,
): Promise<void> {
  const patch = flag === "is_flash_sale" ? { is_flash_sale: on } : { is_featured: on };
  const { error } = await supabase.from("products").update(patch).eq("id", id);
  if (error) throw error;
}

/** Bật/tắt "hết hàng tạm thời" — thao tác dùng nhiều nhất trong ngày. */
export async function setProductAvailability(id: string, isAvailable: boolean): Promise<void> {
  const { error } = await supabase.from("products").update({ is_available: isAvailable }).eq("id", id);
  if (error) throw error;
}

/**
 * Bucket product-images đã có sẵn: public read, ghi/xoá chỉ is_admin(),
 * chỉ nhận webp/jpeg/png/avif. Ảnh được nén ngay trên trình duyệt nên file gốc
 * có thể tới 15MB; giới hạn 3MB của bucket kiểm tra trên file ĐÃ nén.
 */
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
/**
 * Ảnh GỐC được phép lớn hơn giới hạn bucket vì client nén còn ~100KB trước khi
 * upload. Ngưỡng này chỉ để không giải mã file quá nặng trong trình duyệt.
 */
const IMAGE_MAX_INPUT_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES = ["image/webp", "image/jpeg", "image/png", "image/avif"];

/**
 * Cache 1 năm vì MỖI lần upload đều là một tên file mới (uuid) — không bao giờ
 * ghi đè URL cũ, nên trình duyệt giữ ảnh mà không cần tải lại từ Supabase.
 * Đổi ảnh = tên mới, đúng yêu cầu khi cache dài.
 */
const IMAGE_CACHE_CONTROL = "31536000";

function imageExt(mime: string): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  return "webp";
}

async function uploadProductImageFile(path: string, blob: Blob): Promise<void> {
  const { error } = await supabase.storage.from("product-images").upload(path, blob, {
    contentType: blob.type || "image/webp",
    cacheControl: IMAGE_CACHE_CONTROL,
    upsert: false,
  });
  if (error) throw error;
}

/**
 * Tải ảnh lên bucket `product-images` sau khi đã nén ngay tại trình duyệt:
 * rộng tối đa 800px (banner 1600px), WebP q78, kèm thumbnail 400px cùng tên
 * `<uuid>-thumb.webp`. Trả về URL công khai của ẢNH LỚN — trang danh sách tự
 * suy ra URL thumbnail từ đó (xem `thumbUrlFor`).
 */
export async function uploadProductImage(
  file: File,
  options: { variant?: "product" | "banner" } = {},
): Promise<string> {
  if (!IMAGE_TYPES.includes(file.type)) {
    throw new Error("Ảnh phải là WEBP, JPEG, PNG hoặc AVIF.");
  }
  if (file.size > IMAGE_MAX_INPUT_BYTES) {
    throw new Error("Ảnh tối đa 15MB. Chọn ảnh nhẹ hơn nhé.");
  }

  const banner = options.variant === "banner";
  const optimized = await optimizeProductImage(file, {
    maxWidth: banner ? IMAGE_BANNER_MAX_WIDTH : IMAGE_MAIN_MAX_WIDTH,
    withThumb: !banner,
  });

  // Kiểm tra trên file ĐÃ nén, đúng giới hạn của bucket.
  if (optimized.main.size > IMAGE_MAX_BYTES) {
    throw new Error("Không nén được ảnh xuống dưới 3MB. Thử ảnh khác nhé.");
  }

  const base = crypto.randomUUID();
  const ext = imageExt(optimized.main.type);
  const path = `${base}.${ext}`;
  await uploadProductImageFile(path, optimized.main);

  if (optimized.thumb) {
    try {
      await uploadProductImageFile(`${base}-thumb.${ext}`, optimized.thumb);
    } catch (err) {
      // Thiếu thumbnail không được làm hỏng thao tác lưu ảnh: trang danh sách
      // tự rơi về ảnh lớn khi file -thumb không tồn tại.
      console.warn("Không tải được thumbnail, ảnh lớn vẫn dùng được:", err);
    }
  }

  return supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
}

// ── Cài đặt quán ─────────────────────────────────────────────────────────
//
// Bảng chỉ có đúng 1 dòng id=1, không bao giờ thêm/xoá — nên chỉ cấp UPDATE.

export type StoreSettings = Tables<"store_settings">;

export async function fetchSettings(): Promise<StoreSettings> {
  const { data, error } = await supabase.from("store_settings").select("*").eq("id", 1).single();
  if (error) throw error;
  return data;
}

export async function updateSettings(
  patch: Partial<
    Pick<
      StoreSettings,
      | "store_name"
      | "open_time"
      | "close_time"
      | "is_open"
      | "open_override_until"
      | "delivery_payos_enabled"
      | "delivery_cod_enabled"
      | "in_store_payos_enabled"
      | "in_store_cod_enabled"
      | "shipping_fee"
      | "min_order_amount"
      | "store_latitude"
      | "store_longitude"
      | "checkin_radius_m"
      | "show_banners"
      | "show_flash_sale"
      | "show_must_try"
    >
  >,
): Promise<void> {
  const { error } = await supabase.from("store_settings").update(patch).eq("id", 1);
  if (error) throw error;
}

// ── Banner trang chủ ─────────────────────────────────────────────────────

export type AdminBanner = Tables<"banners">;

export type BannerFormValues = {
  image_url: string;
  link_url: string | null;
  sort_order: number;
  is_active: boolean;
};

/** Cả banner đã tắt (policy banners_public_read cho Admin thấy hết). */
export async function fetchAdminBanners(): Promise<AdminBanner[]> {
  const { data, error } = await supabase
    .from("banners")
    .select("*")
    .order("sort_order")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

export async function createBanner(values: BannerFormValues): Promise<void> {
  const { error } = await supabase.from("banners").insert(values);
  if (error) throw error;
}

export async function updateBanner(
  id: string,
  patch: Partial<BannerFormValues>,
): Promise<void> {
  const { error } = await supabase.from("banners").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteBanner(id: string): Promise<void> {
  const { error } = await supabase.from("banners").delete().eq("id", id);
  if (error) throw error;
}

/** Bật/tắt banner — thao tác nhanh ngay trên danh sách, không cần mở form. */
export async function setBannerActive(id: string, isActive: boolean): Promise<void> {
  const { error } = await supabase.from("banners").update({ is_active: isActive }).eq("id", id);
  if (error) throw error;
}

// ── Mã giảm giá (Khuyến mãi) ─────────────────────────────────────────────

export type AdminDiscountCode = Tables<"discount_codes">;

export type DiscountCodeFormValues = {
  code: string;
  description: string | null;
  type: "percent" | "fixed";
  value: number;
  min_order_amount: number;
  max_discount_amount: number | null;
  max_uses: number | null;
  starts_at: string | null;
  expires_at: string | null;
  is_active: boolean;
};

export async function fetchAdminDiscountCodes(): Promise<AdminDiscountCode[]> {
  const { data, error } = await supabase
    .from("discount_codes")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

export async function createDiscountCode(values: DiscountCodeFormValues): Promise<void> {
  const { error } = await supabase.from("discount_codes").insert({
    ...values,
    code: values.code.trim().toUpperCase(),
  });
  if (error) throw error;
}

export async function updateDiscountCode(
  id: string,
  patch: Partial<DiscountCodeFormValues>,
): Promise<void> {
  const formattedPatch = { ...patch };
  if (formattedPatch.code) {
    formattedPatch.code = formattedPatch.code.trim().toUpperCase();
  }
  const { error } = await supabase.from("discount_codes").update(formattedPatch).eq("id", id);
  if (error) throw error;
}

export async function deleteDiscountCode(id: string): Promise<void> {
  const { error } = await supabase.from("discount_codes").delete().eq("id", id);
  if (error) throw error;
}

export async function setDiscountCodeActive(id: string, isActive: boolean): Promise<void> {
  const { error } = await supabase.from("discount_codes").update({ is_active: isActive }).eq("id", id);
  if (error) throw error;
}

// ── Quản lý Combo ────────────────────────────────────────────────────────

export type AdminComboItem = Tables<"combo_items"> & {
  products: Pick<Tables<"products">, "id" | "name" | "base_price" | "image_url" | "is_available"> | null;
};

export type AdminCombo = Tables<"combos"> & {
  combo_items: AdminComboItem[];
};

export type ComboChoiceItem = {
  product_id: string;
  product_name?: string;
  quantity: number;
  sort_order?: number;
};

export type ComboChoiceGroup = {
  id: string;
  name: string;
  min_select: number;
  max_select: number;
  sort_order: number;
  items: ComboChoiceItem[];
};

export type ComboFormValues = {
  name: string;
  slug: string;
  description: string | null;
  price: number;
  image_url: string | null;
  is_available: boolean;
  is_featured: boolean;
  sort_order: number;
  choice_groups: ComboChoiceGroup[];
};

export type ComboItemInput = {
  product_id: string;
  quantity: number;
  sort_order?: number;
};

export async function fetchAdminCombos(): Promise<AdminCombo[]> {
  const { data, error } = await supabase
    .from("combos")
    .select("*, combo_items(*, products(id, name, base_price, image_url, is_available))")
    .order("sort_order")
    .order("created_at", { ascending: false });

  if (error && /choice_groups/i.test(error.message ?? "")) {
    const retry = await supabase
      .from("combos")
      .select("id, name, slug, description, price, image_url, is_available, is_featured, sort_order, created_at, updated_at, combo_items(*, products(id, name, base_price, image_url, is_available))")
      .order("sort_order")
      .order("created_at", { ascending: false });
    if (retry.error) throw retry.error;
    return (retry.data as unknown as AdminCombo[]) ?? [];
  }

  if (error) throw error;
  return data as unknown as AdminCombo[];
}

export async function createCombo(
  combo: ComboFormValues,
  items: ComboItemInput[],
): Promise<void> {
  const payload = { ...combo, choice_groups: combo.choice_groups ?? [] };
  let { data: newCombo, error: comboErr } = await supabase
    .from("combos")
    .insert(payload)
    .select("id")
    .single();

  // Fallback khi DB chua co cot choice_groups (migration chua chay).
  if (comboErr && /choice_groups/i.test(comboErr.message ?? "")) {
    const { choice_groups: _cg, ...rest } = payload;
    const retry = await supabase.from("combos").insert(rest).select("id").single();
    newCombo = retry.data;
    comboErr = retry.error;
  }

  if (comboErr) throw comboErr;

  if (items.length > 0) {
    const { error: itemsErr } = await supabase.from("combo_items").insert(
      items.map((item, idx) => ({
        combo_id: newCombo!.id,
        product_id: item.product_id,
        quantity: item.quantity,
        sort_order: item.sort_order ?? idx,
      })),
    );
    if (itemsErr) throw itemsErr;
  }
}

export async function updateCombo(
  id: string,
  combo: Partial<ComboFormValues>,
  items?: ComboItemInput[],
): Promise<void> {
  const payload = { ...combo, choice_groups: combo.choice_groups ?? [] };
  let { error: comboErr } = await supabase.from("combos").update(payload).eq("id", id);

  // Fallback khi DB chua co cot choice_groups.
  if (comboErr && /choice_groups/i.test(comboErr.message ?? "")) {
    const { choice_groups: _cg, ...rest } = payload;
    const retry = await supabase.from("combos").update(rest).eq("id", id);
    comboErr = retry.error;
  }

  if (comboErr) throw comboErr;

  if (items !== undefined) {
    // Thay thế toàn bộ combo_items của combo
    const { error: delErr } = await supabase.from("combo_items").delete().eq("combo_id", id);
    if (delErr) throw delErr;

    if (items.length > 0) {
      const { error: insErr } = await supabase.from("combo_items").insert(
        items.map((item, idx) => ({
          combo_id: id,
          product_id: item.product_id,
          quantity: item.quantity,
          sort_order: item.sort_order ?? idx,
        })),
      );
      if (insErr) throw insErr;
    }
  }
}

export async function deleteCombo(id: string): Promise<void> {
  // combo_items có FK ON DELETE CASCADE nên xóa combo sẽ tự xóa combo_items
  const { error } = await supabase.from("combos").delete().eq("id", id);
  if (error) throw error;
}

export async function setComboAvailability(id: string, isAvailable: boolean): Promise<void> {
  const { error } = await supabase.from("combos").update({ is_available: isAvailable }).eq("id", id);
  if (error) throw error;
}

export async function setComboFeatured(id: string, isFeatured: boolean): Promise<void> {
  const { error } = await supabase.from("combos").update({ is_featured: isFeatured }).eq("id", id);
  if (error) throw error;
}

