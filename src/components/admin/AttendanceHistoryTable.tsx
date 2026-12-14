import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Image as ImageIcon, ImageOff, MapPin, X } from "lucide-react";
import { useAsync } from "@/hooks/useAsync";
import { useOrderDateRangeParam } from "@/hooks/useOrderDateRangeParam";
import { formatClock, formatDate, toIsoDate } from "@/lib/format";
import {
  ATTENDANCE_PAGE_SIZE,
  fetchAttendanceHistory,
  fetchAttendanceImageUrl,
  type OpenTimeLog,
} from "@/lib/staffQueries";
import OrderDateRangeFilter, { describeOrderDateRange } from "@/components/order/OrderDateRangeFilter";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/Skeleton";

/**
 * Lịch sử điểm danh cho superadmin: giờ vào/ra, toạ độ, ảnh selfie lúc check-in.
 *
 * ẢNH CHỈ TẢI KHI BẤM XEM: ảnh nằm trong bucket private nên mỗi lần hiển thị
 * phải ký một URL mới, và trình duyệt không dùng lại được URL cũ ⇒ tải cả loạt
 * khi mở trang là tốn egress vô ích. Danh sách chỉ hiện nút "xem ảnh".
 *
 * Danh sách phân trang 20 dòng/trang (phân trang ở server) — trước đây kéo tới
 * 500 dòng một lần.
 *
 * Ảnh + toạ độ quá 30 ngày đã bị job purge-attendance-media xoá — dòng vẫn còn
 * (giờ công tính lương), chỉ hiện "Đã xoá sau 30 ngày".
 */
export default function AttendanceHistoryTable() {
  const today = toIsoDate(new Date());
  const [rangeParam, setRange] = useOrderDateRangeParam();
  const range = rangeParam ?? { from: today, to: today };
  const rangeKey = range === "all" ? "all" : `${range.from}_${range.to}`;

  const [page, setPage] = useState(1);
  // Đổi khoảng ngày thì quay về trang 1, tránh đứng ở trang 7 của kết quả mới.
  useEffect(() => setPage(1), [rangeKey]);

  const logs = useAsync(() => fetchAttendanceHistory({ range, page }), [rangeKey, page]);
  const rows = logs.data?.rows ?? [];
  const total = logs.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / ATTENDANCE_PAGE_SIZE));

  // Xoá lượt điểm danh có thể làm trang đang xem vượt quá tổng số trang.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const [preview, setPreview] = useState<{
    log: OpenTimeLog;
    url: string | null;
    loading: boolean;
  } | null>(null);

  /** Ký URL đúng MỘT ảnh của dòng được bấm, rồi mới tải ảnh đó. */
  async function openPreview(log: OpenTimeLog) {
    if (!log.image_url) {
      setPreview({ log, url: null, loading: false });
      return;
    }

    setPreview({ log, url: null, loading: true });
    try {
      const url = await fetchAttendanceImageUrl(log.image_url);
      // Admin có thể đã bấm sang ảnh khác trong lúc chờ: chỉ cập nhật nếu vẫn
      // đang xem đúng dòng này.
      setPreview((cur) => (cur && cur.log.id === log.id ? { ...cur, url, loading: false } : cur));
    } catch {
      setPreview((cur) => (cur && cur.log.id === log.id ? { ...cur, loading: false } : cur));
    }
  }

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPreview(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview]);

  return (
    <section className="flex flex-col gap-space-md rounded-card-lg bg-surface-container-lowest p-5 shadow-card">
      <div className="flex flex-col gap-1">
        <h2 className="text-headline-sm text-on-surface">Lịch sử điểm danh</h2>
        <p className="text-body-sm text-on-surface-variant">
          Ảnh và toạ độ được giữ 30 ngày, giờ công giữ vĩnh viễn để tính lương. Ảnh chỉ tải khi bấm xem.
        </p>
      </div>

      <OrderDateRangeFilter value={range} onChange={setRange} />

      {logs.loading ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 rounded-card" />
          ))}
        </div>
      ) : logs.error ? (
        <ErrorState onRetry={logs.reload} />
      ) : rows.length === 0 ? (
        <EmptyState icon="🕒" title="Chưa có lượt điểm danh" description={`Không có check-in nào trong: ${describeOrderDateRange(range)}.`} />
      ) : (
        <>
          {/* Mobile: dạng thẻ */}
          <ul className="flex flex-col gap-2 md:hidden">
            {rows.map((log) => (
              <li key={log.id} className="flex items-center gap-3 rounded-card border border-outline-variant p-3">
                <Photo log={log} onOpen={() => void openPreview(log)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-label-lg font-semibold text-on-surface">{log.staff?.full_name ?? "—"}</p>
                  <p className="text-label-sm text-on-surface-variant">
                    {formatDate(log.check_in_at)} · {formatClock(log.check_in_at)}
                    {" → "}
                    {log.check_out_at ? formatClock(log.check_out_at) : "đang làm"}
                  </p>
                  <Coordinates log={log} />
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop: dạng bảng */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-body-sm">
              <thead>
                <tr className="border-b border-outline-variant text-label-sm text-on-surface-variant">
                  <th className="py-2 pr-3 font-semibold">Ảnh</th>
                  <th className="py-2 pr-3 font-semibold">Nhân viên</th>
                  <th className="py-2 pr-3 font-semibold">Ngày</th>
                  <th className="py-2 pr-3 font-semibold">Vào</th>
                  <th className="py-2 pr-3 font-semibold">Ra</th>
                  <th className="py-2 font-semibold">Toạ độ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((log) => (
                  <tr key={log.id} className="border-b border-outline-variant last:border-0">
                    <td className="py-2 pr-3">
                      <Photo log={log} onOpen={() => void openPreview(log)} />
                    </td>
                    <td className="py-2 pr-3 text-label-lg font-semibold text-on-surface">{log.staff?.full_name ?? "—"}</td>
                    <td className="py-2 pr-3 text-on-surface">{formatDate(log.check_in_at)}</td>
                    <td className="py-2 pr-3 text-on-surface">{formatClock(log.check_in_at)}</td>
                    <td className="py-2 pr-3 text-on-surface">
                      {log.check_out_at ? formatClock(log.check_out_at) : <span className="text-secondary">Đang làm</span>}
                    </td>
                    <td className="py-2">
                      <Coordinates log={log} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {total > ATTENDANCE_PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3">
              <p className="text-label-sm text-on-surface-variant">
                Trang {page}/{totalPages} · {total} lượt điểm danh
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  aria-label="Trang trước"
                  className="grid size-9 place-items-center rounded-full border border-outline-variant text-on-surface transition-colors hover:bg-surface-container disabled:opacity-40"
                >
                  <ChevronLeft size={16} strokeWidth={2.4} />
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  aria-label="Trang sau"
                  className="grid size-9 place-items-center rounded-full border border-outline-variant text-on-surface transition-colors hover:bg-surface-container disabled:opacity-40"
                >
                  <ChevronRight size={16} strokeWidth={2.4} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Ảnh check-in của ${preview.log.staff?.full_name ?? "nhân viên"}`}
          className="fixed inset-0 z-50 grid place-items-center bg-inverse-surface/70 p-4"
          onClick={() => setPreview(null)}
        >
          <figure
            className="relative w-full max-w-md overflow-hidden rounded-sheet bg-surface-container-lowest shadow-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            {preview.loading ? (
              <Skeleton className="aspect-[3/4] w-full rounded-none" />
            ) : preview.url ? (
              <img
                src={preview.url}
                alt=""
                width={480}
                height={640}
                loading="lazy"
                decoding="async"
                className="aspect-[3/4] w-full object-cover"
              />
            ) : (
              <div className="grid aspect-[3/4] w-full place-items-center bg-surface-container p-6 text-center text-body-sm text-on-surface-variant">
                Không có ảnh (check-in cũ hoặc đã xoá sau 30 ngày).
              </div>
            )}
            <figcaption className="p-4 text-body-sm text-on-surface">
              <strong>{preview.log.staff?.full_name ?? "—"}</strong> · {formatDate(preview.log.check_in_at)}{" "}
              {formatClock(preview.log.check_in_at)}
            </figcaption>
            <button
              type="button"
              onClick={() => setPreview(null)}
              aria-label="Đóng"
              className="absolute right-3 top-3 grid size-10 place-items-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface"
            >
              <X size={18} strokeWidth={2.2} />
            </button>
          </figure>
        </div>
      )}
    </section>
  );
}

/**
 * Nút xem ảnh — KHÔNG render <img> để trang không tải ảnh nào khi mới mở.
 * Bấm vào mới ký URL và tải đúng ảnh của dòng đó.
 */
function Photo({ log, onOpen }: { log: OpenTimeLog; onOpen: () => void }) {
  if (!log.image_url) {
    return (
      <span
        className="grid size-12 shrink-0 place-items-center rounded-card-sm bg-surface-container text-on-surface-variant"
        title="Không có ảnh (check-in cũ hoặc đã xoá sau 30 ngày)"
      >
        <ImageOff size={18} strokeWidth={2} />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Xem ảnh check-in của ${log.staff?.full_name ?? "nhân viên"}`}
      title="Bấm để tải ảnh check-in"
      className="grid size-12 shrink-0 place-items-center rounded-card-sm border border-outline-variant bg-surface-container-low text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
    >
      <ImageIcon size={18} strokeWidth={2} />
    </button>
  );
}

function Coordinates({ log }: { log: OpenTimeLog }) {
  if (log.latitude == null || log.longitude == null) {
    return <span className="text-label-sm text-on-surface-variant">Không có toạ độ</span>;
  }
  const label = `${log.latitude.toFixed(5)}, ${log.longitude.toFixed(5)}`;
  return (
    <a
      href={`https://www.google.com/maps?q=${log.latitude},${log.longitude}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-label-sm text-on-surface underline decoration-outline-variant underline-offset-2"
    >
      <MapPin size={12} strokeWidth={2.2} className="shrink-0" />
      {label}
    </a>
  );
}
