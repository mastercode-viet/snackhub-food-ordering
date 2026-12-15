import { Store, Truck } from "lucide-react";
import { useIsInStore, useOrderModeStore } from "@/store/orderMode";

/**
 * Dải báo khách đang ở chế độ "Đặt tại quầy" (quét QR ở quầy) + nút thoát về giao hàng.
 *
 * Cố ý NỔI hơn các dải khác: chế độ này đổi cách đặt (không giao, không SĐT, không phí giao),
 * khách không nhận ra thì sẽ ngồi chờ giao tận chỗ. Nền cam nung (mảng màu hành động) + chữ
 * trắng 5.2:1 đạt AA; icon nằm trong chip trắng có quầng thở nhẹ để mắt dừng lại. Quầng chỉ
 * chạy khi máy không bật "giảm chuyển động" (motion-safe).
 *
 * Bố cục: mobile xếp dọc (icon + tiêu đề + mô tả một khối, toggle xuống hàng dưới và trải
 * đều hai bên); từ md trở lên mới xếp ngang như cũ.
 */
export default function InStoreBanner() {
  const inStore = useIsInStore();
  const setMode = useOrderModeStore((s) => s.setMode);

  if (inStore) {
    return (
      <div className="mx-margin-mobile mt-3 rounded-card bg-primary-container px-4 py-3.5 text-on-primary-container shadow-badge md:mx-gutter">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="relative grid size-10 shrink-0 place-items-center">
              <span
                aria-hidden="true"
                className="absolute -inset-1 rounded-full bg-surface-container-lowest/30 motion-safe:animate-pulse"
              />
              <span className="relative grid size-10 place-items-center rounded-full bg-surface-container-lowest text-primary">
                <Store size={20} strokeWidth={2.4} />
              </span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-label-lg font-bold leading-snug">
                Bạn đang đặt tại quầy
              </p>
              <p className="mt-0.5 text-body-sm leading-snug">
                Đặt xong, đưa mã đơn cho nhân viên.
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Hình thức đặt hàng"
            className="grid w-full shrink-0 grid-cols-2 gap-1 rounded-full border border-surface-container-lowest/40 bg-surface-container-lowest/20 p-1 md:w-auto"
          >
            <button
              type="button"
              onClick={() => setMode("delivery")}
              aria-pressed={!inStore}
              className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-label-sm font-bold transition ${
                !inStore
                  ? "bg-surface-container-lowest text-primary shadow-card"
                  : "text-on-primary-container hover:bg-surface-container-lowest/40"
              }`}
            >
              <Truck size={14} strokeWidth={2.4} />
              Giao hàng
            </button>
            <button
              type="button"
              onClick={() => setMode("in_store")}
              aria-pressed={inStore}
              className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-label-sm font-bold transition ${
                inStore
                  ? "bg-surface-container-lowest text-primary shadow-card"
                  : "text-on-primary-container hover:bg-surface-container-lowest/40"
              }`}
            >
              <Store size={14} strokeWidth={2.4} />
              Tại quán
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-margin-mobile mt-2 flex items-center justify-end md:mx-gutter">
      <div
        role="group"
        aria-label="Hình thức đặt hàng"
        className="flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest p-1 shadow-card"
      >
        <button
          type="button"
          onClick={() => setMode("delivery")}
          aria-pressed={!inStore}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-label-sm font-semibold transition ${
            !inStore
              ? "bg-secondary text-on-secondary shadow-card"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Truck size={14} strokeWidth={2.4} />
          Giao hàng
        </button>
        <button
          type="button"
          onClick={() => setMode("in_store")}
          aria-pressed={inStore}
          className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-label-sm font-semibold transition ${
            inStore
              ? "bg-primary text-on-primary shadow-card"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Store size={14} strokeWidth={2.4} />
          Tại quán
        </button>
      </div>
    </div>
  );
}
