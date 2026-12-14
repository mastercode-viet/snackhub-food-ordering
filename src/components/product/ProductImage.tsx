import { useThumbFallback } from "@/hooks/useThumbFallback";

/**
 * Ảnh món. Mặc định dùng THUMBNAIL 400px (`<tên>-thumb.webp` do luồng upload
 * và scripts/optimize-images.js tạo ra) để lưới menu/rail/giỏ hàng không tải ảnh
 * lớn. Ảnh cũ chưa có thumbnail thì tự rơi về ảnh lớn đúng một lần, nhờ vậy
 * không có ảnh nào bị vỡ khi chưa chạy script tối ưu.
 *
 * Truyền `thumb={false}` ở nơi cần ảnh lớn: banner quảng cáo và ảnh hero ở
 * trang chi tiết món/combo.
 *
 * Khi chưa có ảnh (hoặc ảnh lỗi) thì hiện icon của danh mục trên nền token —
 * CỐ Ý không dùng ảnh mẫu/stock, để trang không bao giờ hiển thị món bằng một
 * tấm hình không phải của nó.
 */
export default function ProductImage({
  src,
  alt,
  fallbackIcon,
  className = "",
  imgClassName = "",
  thumb = true,
  width,
  height,
}: {
  src: string | null;
  alt: string;
  fallbackIcon?: string | null;
  className?: string;
  imgClassName?: string;
  /** false: dùng thẳng ảnh lớn (banner, ảnh hero trang chi tiết). */
  thumb?: boolean;
  /** Khai báo để trình duyệt giữ chỗ theo đúng tỉ lệ, tránh giật layout. */
  width?: number;
  height?: number;
}) {
  // Thumbnail 400px trước; thiếu file `-thumb` (ảnh cũ chưa tối ưu) thì tự rơi
  // về ảnh gốc. Ảnh gốc cũng lỗi mới hiện icon danh mục.
  const { src: shownSrc, showImage, onError } = useThumbFallback(src, thumb);

  return (
    <div className={`relative overflow-hidden bg-surface-container-low ${className}`}>
      {!showImage ? (
        /* Nền phẳng một màu, không gradient. Chưa món nào có ảnh thật nên khung
           này xuất hiện khắp nơi — gradient ở đây là thứ nhuộm màu cả trang. */
        <div className="grid size-full place-items-center bg-surface-container">
          <span className="select-none text-3xl opacity-40 grayscale" aria-hidden="true">
            {fallbackIcon || "🍽️"}
          </span>
        </div>
      ) : (
        <img
          src={shownSrc!}
          alt={alt}
          loading="lazy"
          decoding="async"
          width={width}
          height={height}
          onError={onError}
          className={`size-full object-cover ${imgClassName}`}
        />
      )}
    </div>
  );
}
