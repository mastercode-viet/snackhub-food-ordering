import { useEffect, useState } from "react";
import { thumbUrlFor } from "@/lib/productImageOptimize";

/**
 * Chọn ảnh để hiển thị: thumbnail 400px trước, ảnh GỐC khi thumbnail không có.
 *
 * Ảnh cũ chưa chạy script tối ưu không có file `-thumb` ⇒ trình duyệt nhận 404
 * rồi mới tải ảnh gốc. Chỉ khi ảnh gốc cũng lỗi mới coi là "không có ảnh".
 * Truyền `thumb = false` ở nơi cần ảnh lớn (banner, ảnh hero trang chi tiết).
 *
 * Gom một chỗ vì trước đây ProductImage, CategoryPills và badge ảnh danh mục
 * mỗi nơi tự viết lại cùng một máy trạng thái.
 */
export function useThumbFallback(url: string | null | undefined, thumb = true) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [failed, setFailed] = useState(false);

  // Đổi ảnh (lọc danh mục, đổi món, upload ảnh mới…) thì thử lại từ thumbnail,
  // không giữ trạng thái "ảnh này lỗi" của ảnh trước.
  useEffect(() => {
    setThumbFailed(false);
    setFailed(false);
  }, [url]);

  const thumbSrc = thumb && !thumbFailed ? thumbUrlFor(url) : null;
  const src = thumbSrc ?? url ?? null;

  return {
    src,
    showImage: !!src && !failed,
    onError: () => {
      if (thumbSrc) setThumbFailed(true);
      else setFailed(true);
    },
  };
}
