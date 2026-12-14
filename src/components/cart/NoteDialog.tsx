import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

/** Khớp giới hạn của `item_note` trong `functions/_shared/schemas.ts` (200). */
const NOTE_MAX = 200;

/**
 * Hộp thoại nhỏ để nhập ghi chú cho một dòng giỏ hàng.
 *
 * Mobile: trượt lên từ mép dưới. Từ md trở lên: hộp nhỏ giữa màn. Cùng khuôn
 * với ProductOptionSheet để hai loại popup trong app không đá nhau.
 */
export default function NoteDialog({
  itemName,
  initialNote,
  onSave,
  onClose,
}: {
  itemName: string;
  initialNote: string | null;
  onSave: (note: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initialNote ?? "");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    // Chờ panel trượt xong mới focus để trình duyệt mobile không cuộn trang.
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 120);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      window.clearTimeout(timer);
    };
  }, [onClose]);

  function handleSave() {
    onSave(value);
    onClose();
  }

  const motionProps = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : { initial: { y: "100%" }, animate: { y: 0 }, exit: { y: "100%" } };

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="note-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-[80] bg-on-surface/40 backdrop-blur-sm"
      />
      <motion.div
        key="note-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="note-dialog-title"
        {...motionProps}
        transition={{ type: "spring", stiffness: 420, damping: 36 }}
        className="fixed inset-x-0 bottom-0 z-[81] rounded-t-sheet bg-surface-container-lowest p-5 pb-safe shadow-sheet md:inset-0 md:m-auto md:h-fit md:max-w-md md:rounded-sheet"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="note-dialog-title" className="text-headline-sm font-bold text-on-surface">
              Ghi chú món
            </h2>
            <p className="mt-0.5 truncate text-body-sm text-on-surface-variant">{itemName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="grid size-11 shrink-0 place-items-center rounded-full border border-outline-variant text-on-surface transition-colors hover:bg-surface-container"
          >
            <X size={18} strokeWidth={2.4} />
          </button>
        </div>

        <label htmlFor="note-dialog-input" className="mt-4 block text-label-sm font-semibold text-on-surface">
          Bạn muốn dặn gì cho món này?
        </label>
        <textarea
          id="note-dialog-input"
          ref={textareaRef}
          value={value}
          maxLength={NOTE_MAX}
          rows={3}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Ít cay, không hành, để riêng sốt..."
          className="mt-1.5 w-full resize-none rounded-card border border-outline-variant bg-surface-container-lowest px-3.5 py-3 text-body-md text-on-surface outline-none transition-colors placeholder:text-on-surface-variant/70 focus:border-primary focus:ring-1 focus:ring-primary"
        />
        <div className="mt-1 flex items-center justify-between gap-3">
          <span className="text-label-xs text-on-surface-variant">
            Quán sẽ đọc ghi chú này khi làm món.
          </span>
          <span className="shrink-0 text-label-xs tabular-nums text-on-surface-variant">
            {value.length}/{NOTE_MAX}
          </span>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] flex-1 rounded-full bg-surface-container-high px-5 text-label-lg font-semibold text-on-surface transition-colors hover:bg-surface-container"
          >
            Huỷ
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="min-h-[48px] flex-[1.4] rounded-full bg-inverse-surface px-5 text-label-lg font-bold text-inverse-on-surface shadow-cta transition-transform active:scale-95"
          >
            Lưu ghi chú
          </button>
        </div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}
