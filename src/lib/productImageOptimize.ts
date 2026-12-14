/**
 * Nén ảnh TRƯỚC khi upload lên bucket `product-images` — chạy ngay trong trình
 * duyệt bằng Canvas để không phải thêm server/dependency nào.
 *
 * Quy tắc (theo yêu cầu giảm egress Supabase):
 *   - Ảnh món/combo/danh mục: rộng tối đa 800px, KHÔNG phóng to ảnh nhỏ.
 *   - Banner quảng cáo: rộng tối đa 1600px (hiển thị full-width nên cần nét hơn).
 *   - Luôn xuất WebP chất lượng 78 (trình duyệt không encode được WebP thì rơi
 *     về JPEG cùng kích thước), hạ dần quality rồi thu nhỏ thêm để hướng tới
 *     mục tiêu ≤ 100KB/ảnh.
 *   - Kèm một thumbnail rộng 400px để lưới menu/giỏ hàng dùng thay cho ảnh lớn.
 *
 * Ảnh upload lên Storage được đặt tên mới mỗi lần (uuid) và cache 1 năm, nên
 * thumbnail cũng phải là FILE RIÊNG: `<uuid>-thumb.webp` nằm cạnh `<uuid>.webp`.
 * Nhờ vậy không cần thêm cột DB — xem `thumbUrlFor()` ở bước sửa frontend.
 */

export const IMAGE_MAIN_MAX_WIDTH = 800;
export const IMAGE_BANNER_MAX_WIDTH = 1600;
export const IMAGE_THUMB_WIDTH = 400;

const WEBP_QUALITY = 0.78;
const MIN_QUALITY = 0.55;
const TARGET_BYTES = 100 * 1024;
const MIN_WIDTH = 480;

export type OptimizedImage = {
  /** Ảnh chính (≤ maxWidth, WebP q78, cố gắng ≤ 100KB). */
  main: Blob;
  /** Thumbnail 400px — null khi gọi với `withThumb: false` (banner). */
  thumb: Blob | null;
};

type Drawable = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

let webpSupported: boolean | null = null;

function supportsWebp(): boolean {
  if (webpSupported !== null) return webpSupported;
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  webpSupported = canvas.toDataURL("image/webp").startsWith("data:image/webp");
  return webpSupported;
}

/** Giữ đúng tỉ lệ, chỉ thu nhỏ — không bao giờ phóng to ảnh nhỏ hơn maxWidth. */
function fitWidth(sourceWidth: number, sourceHeight: number, maxWidth: number) {
  const scale = Math.min(1, maxWidth / sourceWidth);
  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

async function loadDrawable(file: Blob): Promise<Drawable> {
  // createImageBitmap tôn trọng EXIF orientation và giải mã ngoài main thread;
  // trình duyệt cũ không có thì rơi về <img>.
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Ảnh hỏng hoặc định dạng trình duyệt không giải mã được — thử đường <img>.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Không đọc được ảnh này. Thử ảnh JPG/PNG/WebP khác nhé."));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Không nén được ảnh, thử ảnh khác nhé."))),
      type,
      quality,
    );
  });
}

/** Vẽ ảnh về đúng bề rộng rồi encode; trả kèm kích thước thật của file xuất ra. */
async function render(
  img: Drawable,
  width: number,
  quality: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const fitted = fitWidth(img.width, img.height, width);
  const canvas = document.createElement("canvas");
  canvas.width = fitted.width;
  canvas.height = fitted.height;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Trình duyệt không hỗ trợ nén ảnh.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img.source, 0, 0, fitted.width, fitted.height);

  const type = supportsWebp() ? "image/webp" : "image/jpeg";
  return { blob: await canvasToBlob(canvas, type, quality), ...fitted };
}

/**
 * Hạ quality trước, vẫn quá 100KB mới thu nhỏ thêm — giữ ảnh nét hơn so với
 * thu nhỏ ngay từ đầu. Dừng ở ngưỡng an toàn để không biến ảnh thành vỡ hạt.
 */
async function compressToTarget(img: Drawable, maxWidth: number) {
  let width = Math.min(img.width, maxWidth);
  let quality = WEBP_QUALITY;
  let best: { blob: Blob; width: number; height: number } | null = null;

  for (let attempt = 0; attempt < 6; attempt++) {
    const out = await render(img, width, quality);
    if (!best || out.blob.size < best.blob.size) best = out;
    if (out.blob.size <= TARGET_BYTES) return out;

    if (quality > MIN_QUALITY) quality = Math.max(MIN_QUALITY, quality - 0.08);
    else if (width > MIN_WIDTH) width = Math.max(MIN_WIDTH, Math.round(width * 0.85));
    else break;
  }

  return best!;
}

/**
 * URL thumbnail 400px cho một ảnh đã upload theo quy ước `<tên>-thumb.webp`
 * (cùng quy ước với luồng upload và scripts/optimize-images.js). Trả null nếu
 * URL không phải ảnh hỗ trợ — nơi gọi tự fallback về ảnh gốc.
 */
export function thumbUrlFor(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(/\.(webp|jpe?g|png|avif)(\?.*)?$/i);
  if (!match) return null;
  if (/-thumb\.(webp|jpe?g|png|avif)(\?.*)?$/i.test(url)) return url;
  return url.replace(/\.(webp|jpe?g|png|avif)(\?.*)?$/i, `-thumb.${match[1]}${match[2] ?? ""}`);
}

export async function optimizeProductImage(
  file: File,
  options: { maxWidth?: number; withThumb?: boolean } = {},
): Promise<OptimizedImage> {
  const img = await loadDrawable(file);
  try {
    const main = await compressToTarget(img, options.maxWidth ?? IMAGE_MAIN_MAX_WIDTH);
    const thumb =
      options.withThumb === false ? null : await render(img, IMAGE_THUMB_WIDTH, WEBP_QUALITY);

    return { main: main.blob, thumb: thumb?.blob ?? null };
  } finally {
    img.release();
  }
}
