#!/usr/bin/env node
/**
 * Tối ưu hàng loạt ảnh CŨ trong bucket `product-images` của Supabase Storage.
 *
 *   node scripts/optimize-images.js --dry-run   # chỉ in kế hoạch + dung lượng
 *   node scripts/optimize-images.js             # upload thật + cập nhật DB
 *
 * Quy tắc giống luồng upload mới ở `src/lib/productImageOptimize.ts`:
 *   - rộng tối đa 800px (riêng ảnh đang được bảng `banners` dùng: 1600px),
 *   - WebP quality 78, hạ dần quality/thu nhỏ để hướng tới ≤ 100KB,
 *   - kèm thumbnail 400px `<tên>-thumb.webp` (trừ banner),
 *   - tên file MỚI hoàn toàn + cacheControl 31536000 (cache 1 năm).
 *
 * AN TOÀN:
 *   - Không bao giờ xoá ảnh gốc. Danh sách ảnh gốc được ghi ra
 *     scripts/old-images-to-delete.txt để bạn tự kiểm tra rồi xoá sau.
 *   - Upload file mới TRƯỚC, cập nhật DB SAU: lỗi giữa chừng thì ảnh cũ vẫn
 *     còn nguyên và trang vẫn hiển thị bình thường.
 *   - Lỗi ở một file chỉ ghi log rồi đi tiếp, không làm dừng cả script.
 *   - Ảnh không được bảng nào tham chiếu sẽ bị bỏ qua (không tạo file rác).
 *
 * BIẾN MÔI TRƯỜNG (không hard-code key):
 *   SUPABASE_URL (hoặc VITE_SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY (hoặc SERVICE_ROLE_KEY)
 * Script tự đọc .env.local / .env ở thư mục gốc nếu biến chưa được set.
 * TUYỆT ĐỐI không đặt service role key với tiền tố VITE_ — Vite sẽ nhúng nó
 * vào bundle trình duyệt.
 */

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";

const BUCKET = "product-images";
const LIST_PAGE = 100;

const MAIN_MAX_WIDTH = 800;
const BANNER_MAX_WIDTH = 1600;
const THUMB_WIDTH = 400;
const WEBP_QUALITY = 78;
const MIN_QUALITY = 55;
const MIN_WIDTH = 480;
const TARGET_BYTES = 100 * 1024;
const ALREADY_OPTIMIZED_BYTES = 120 * 1024;
const CACHE_CONTROL = "31536000";
const MAX_ATTEMPTS = 6;

/** Bảng/ cột chứa đường dẫn ảnh cần cập nhật. `order_items` CỐ Ý không có mặt:
 *  product_image_url ở đó là snapshot lịch sử của đơn, không được sửa. */
const IMAGE_TABLES = [
  { table: "products", kind: "product" },
  { table: "combos", kind: "product" },
  { table: "categories", kind: "product" },
  { table: "banners", kind: "banner" },
];

const OPTIMIZABLE_EXT = new Set(["webp", "jpg", "jpeg", "png", "avif"]);

const HELP = `
Tối ưu ảnh cũ trong bucket "${BUCKET}" (Supabase Storage)

Cách dùng:
  node scripts/optimize-images.js --dry-run   # xem kế hoạch, không ghi gì
  node scripts/optimize-images.js             # chạy thật

Tuỳ chọn:
  --dry-run        Chỉ tải ảnh về đo dung lượng, in kế hoạch; không upload,
                   không cập nhật DB.
  --limit <n>      Chỉ xử lý n tối đa n ảnh đầu tiên (để chạy thử).
  --help           In hướng dẫn này.

Biến môi trường:
  SUPABASE_URL (hoặc VITE_SUPABASE_URL)
  SUPABASE_SERVICE_ROLE_KEY (hoặc SERVICE_ROLE_KEY)
  Chưa set thì script tự đọc .env.local / .env ở thư mục gốc.
  Không commit key và không đặt tên có tiền tố VITE_.
`.trim();

// ── Tiện ích ────────────────────────────────────────────────────────────────

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "?";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function percentSaved(before, after) {
  if (!before) return "0%";
  return `${Math.round((1 - after / before) * 100)}%`;
}

/** Đọc .env.local / .env kiểu KEY=VALUE, không ghi đè biến đã có sẵn. */
async function loadEnvFiles() {
  for (const name of [".env.local", ".env"]) {
    const full = path.resolve(process.cwd(), name);
    if (!existsSync(full)) continue;
    const text = await readFile(full, "utf8");
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && !(key in process.env)) process.env[key] = value;
    }
  }
}

function parseArgs(argv) {
  const opts = { dryRun: false, limit: Infinity, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--limit") {
      const raw = Number(argv[++i]);
      if (Number.isFinite(raw) && raw > 0) opts.limit = Math.floor(raw);
    } else if (arg.startsWith("--limit=")) {
      const raw = Number(arg.slice("--limit=".length));
      if (Number.isFinite(raw) && raw > 0) opts.limit = Math.floor(raw);
    } else {
      console.warn(`Bỏ qua tham số không rõ: ${arg}`);
    }
  }
  return opts;
}

/** Path trong bucket từ URL công khai (hoặc trả nguyên chuỗi nếu đã là path). */
function objectPathFromUrl(value) {
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) return value.replace(/^\/+/, "");
  const marker = `/object/public/${BUCKET}/`;
  const at = value.indexOf(marker);
  if (at === -1) return null;
  try {
    return decodeURIComponent(value.slice(at + marker.length).split("?")[0]);
  } catch {
    return value.slice(at + marker.length).split("?")[0];
  }
}

// ── Nén ảnh (dùng chung cho ảnh chính và thumbnail) ─────────────────────────

async function encodeWebp(input, width, quality) {
  const { data, info } = await sharp(input)
    .rotate() // áp EXIF orientation
    .resize({ width, withoutEnlargement: true }) // không phóng to ảnh nhỏ
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * Hạ quality trước, vẫn quá 100KB mới thu nhỏ thêm — cùng chiến lược với
 * module nén phía client để ảnh cũ và ảnh mới trông nhất quán.
 */
async function optimizeBuffer(input, { maxWidth = MAIN_MAX_WIDTH } = {}) {
  const meta = await sharp(input).rotate().metadata();
  const sourceWidth = meta.width ?? maxWidth;
  let width = Math.min(sourceWidth, maxWidth);
  let quality = WEBP_QUALITY;
  let best = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const out = await encodeWebp(input, width, quality);
    if (!best || out.data.length < best.data.length) best = out;
    if (out.data.length <= TARGET_BYTES) return best;

    if (quality > MIN_QUALITY) quality = Math.max(MIN_QUALITY, quality - 8);
    else if (width > MIN_WIDTH) width = Math.max(MIN_WIDTH, Math.round(width * 0.85));
    else break;
  }

  return best;
}

// ── Supabase helpers ────────────────────────────────────────────────────────

async function listBucketFiles(db) {
  const files = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await db.storage.from(BUCKET).list("", {
      limit: LIST_PAGE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    const page = (data ?? []).filter((f) => f.id && !f.name.startsWith("."));
    files.push(...page);
    if ((data ?? []).length < LIST_PAGE) break;
  }
  return files;
}

/**
 * Đọc mọi dòng có ảnh trong 4 bảng, dựng map path → các dòng tham chiếu.
 * Nhờ vậy biết ảnh nào đang dùng, ảnh nào là banner, và cập nhật đúng dòng.
 */
async function loadImageReferences(db) {
  const refsByPath = new Map();

  for (const { table, kind } of IMAGE_TABLES) {
    const { data, error } = await db.from(table).select("id, image_url").not("image_url", "is", null);
    if (error) throw new Error(`Không đọc được bảng ${table}: ${error.message}`);

    for (const row of data ?? []) {
      const objectPath = objectPathFromUrl(row.image_url);
      if (!objectPath) continue;
      const list = refsByPath.get(objectPath) ?? [];
      list.push({ table, id: row.id, kind });
      refsByPath.set(objectPath, list);
    }
  }

  return refsByPath;
}

function publicUrlFor(db, objectPath) {
  return db.storage.from(BUCKET).getPublicUrl(objectPath).data.publicUrl;
}

// ── Chương trình chính ─────────────────────────────────────────────────────

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }

  await loadEnvFiles();

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    console.error(
      [
        "Thiếu cấu hình Supabase.",
        "  - SUPABASE_URL (hoặc VITE_SUPABASE_URL)",
        "  - SUPABASE_SERVICE_ROLE_KEY (hoặc SERVICE_ROLE_KEY)",
        "",
        "Thêm hai biến này vào .env.local (file đã nằm trong .gitignore) rồi chạy lại.",
        "KHÔNG đặt service role key với tiền tố VITE_.",
      ].join("\n"),
    );
    process.exitCode = 1;
    return;
  }

  if (process.env.VITE_SUPABASE_SERVICE_ROLE_KEY) {
    console.warn(
      "CẢNH BÁO: đang tồn tại biến VITE_SUPABASE_SERVICE_ROLE_KEY. Vite nhúng MỌI biến VITE_* vào bundle trình duyệt — hãy xoá/đổi tên biến đó ngay.",
    );
  }

  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const mode = opts.dryRun ? "DRY-RUN (không ghi gì)" : "CHẠY THẬT";
  console.log(`Chế độ: ${mode} · bucket: ${BUCKET}\n`);

  const references = await loadImageReferences(db);
  const allFiles = await listBucketFiles(db);
  const queue = allFiles.slice(0, Number.isFinite(opts.limit) ? opts.limit : allFiles.length);

  console.log(`Tìm thấy ${allFiles.length} file trong bucket, xử lý tối đa ${queue.length}.\n`);

  const stats = {
    optimized: 0,
    skipped: 0,
    unreferenced: 0,
    failed: 0,
    bytesBefore: 0,
    bytesAfter: 0,
    thumbBytes: 0,
    dbUpdates: 0,
  };
  const oldPaths = [];
  const failures = [];

  for (let index = 0; index < queue.length; index++) {
    const file = queue[index];
    const prefix = `[${String(index + 1).padStart(2, " ")}/${queue.length}] ${file.name}`;

    try {
      const ext = (file.name.split(".").pop() ?? "").toLowerCase();
      const size = Number(file.metadata?.size ?? 0);

      if (file.name.includes("-thumb.")) {
        stats.skipped++;
        console.log(`${prefix} · bỏ qua (thumbnail do script/luồng upload tạo)`);
        continue;
      }
      if (!OPTIMIZABLE_EXT.has(ext)) {
        stats.skipped++;
        console.log(`${prefix} · bỏ qua (không phải ảnh hỗ trợ)`);
        continue;
      }
      if (ext === "webp" && size > 0 && size <= ALREADY_OPTIMIZED_BYTES) {
        stats.skipped++;
        console.log(`${prefix} · bỏ qua (đã tối ưu: ${formatBytes(size)})`);
        continue;
      }

      const refs = references.get(file.name) ?? [];
      if (refs.length === 0) {
        stats.unreferenced++;
        console.log(`${prefix} · bỏ qua (không dòng DB nào dùng ảnh này)`);
        continue;
      }

      const isBanner = refs.some((r) => r.kind === "banner");
      const maxWidth = isBanner ? BANNER_MAX_WIDTH : MAIN_MAX_WIDTH;

      const { data: blob, error: downloadError } = await db.storage.from(BUCKET).download(file.name);
      if (downloadError || !blob) {
        throw new Error(`tải ảnh lỗi: ${downloadError?.message ?? "không có dữ liệu"}`);
      }
      const original = Buffer.from(await blob.arrayBuffer());
      const beforeBytes = original.length;

      const main = await optimizeBuffer(original, { maxWidth });
      const thumb = isBanner ? null : await encodeWebp(original, THUMB_WIDTH, WEBP_QUALITY);

      const base = `opt-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
      const mainPath = `${base}.webp`;
      const thumbPath = `${base}-thumb.webp`;

      stats.bytesBefore += beforeBytes;
      stats.bytesAfter += main.data.length;
      stats.thumbBytes += thumb ? thumb.data.length : 0;

      const refLabels = summarizeRefs(refs);
      const saving = percentSaved(beforeBytes, main.data.length);
      const thumbNote = thumb ? ` + thumb ${formatBytes(thumb.data.length)}` : " + không thumb (banner)";

      if (opts.dryRun) {
        stats.optimized++;
        console.log(
          `${prefix} ${formatBytes(beforeBytes)} → ${formatBytes(main.data.length)} (-${saving})` +
            `${thumbNote} · ${isBanner ? "banner " : ""}${refLabels} → SẼ ghi ${mainPath}`,
        );
        continue;
      }

      const { error: mainUploadError } = await db.storage.from(BUCKET).upload(mainPath, main.data, {
        contentType: "image/webp",
        cacheControl: CACHE_CONTROL,
        upsert: false,
      });
      if (mainUploadError) throw new Error(`upload ảnh chính lỗi: ${mainUploadError.message}`);

      let thumbUploadFailed = false;
      if (thumb) {
        const { error: thumbUploadError } = await db.storage.from(BUCKET).upload(thumbPath, thumb.data, {
          contentType: "image/webp",
          cacheControl: CACHE_CONTROL,
          upsert: false,
        });
        if (thumbUploadError) {
          thumbUploadFailed = true;
          console.warn(`${prefix} · CẢNH BÁO: upload thumbnail lỗi: ${thumbUploadError.message}`);
        }
      }

      const newUrl = publicUrlFor(db, mainPath);
      let updated = 0;
      for (const ref of refs) {
        const { error: updateError } = await db
          .from(ref.table)
          .update({ image_url: newUrl })
          .eq("id", ref.id);
        if (updateError) {
          throw new Error(`cập nhật ${ref.table}#${ref.id} lỗi: ${updateError.message}`);
        }
        updated++;
      }

      stats.optimized++;
      stats.dbUpdates += updated;
      oldPaths.push(file.name);

      console.log(
        `${prefix} ${formatBytes(beforeBytes)} → ${formatBytes(main.data.length)} (-${saving})` +
          `${thumbNote}${thumbUploadFailed ? " [thiếu thumb]" : ""} · cập nhật ${refLabels} → ${mainPath}`,
      );
    } catch (err) {
      stats.failed++;
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ path: file.name, message });
      console.error(`${prefix} · LỖI: ${message} (bỏ qua, chạy tiếp)`);
    }
  }

  printSummary({ stats, oldPaths, failures, opts });

  if (!opts.dryRun && oldPaths.length > 0) {
    const outFile = path.resolve(process.cwd(), "scripts/old-images-to-delete.txt");
    const body = [
      `# Ảnh GỐC đã được thay bằng bản WebP tối ưu lúc ${new Date().toISOString()}`,
      `# Kiểm tra kỹ giao diện (menu, chi tiết món, giỏ hàng, banner, admin) rồi mới xoá.`,
      `# Chưa có ảnh nào bị xoá tự động. Xoá trong Supabase Dashboard → Storage → ${BUCKET}.`,
      ...oldPaths,
      "",
    ].join("\n");
    await writeFile(outFile, body, "utf8");
    console.log(`\nDanh sách ảnh gốc để tự xoá: ${path.relative(process.cwd(), outFile)}`);
  }
}

function summarizeRefs(refs) {
  const byTable = new Map();
  for (const ref of refs) byTable.set(ref.table, (byTable.get(ref.table) ?? 0) + 1);
  return [...byTable.entries()].map(([table, count]) => `${table}×${count}`).join(", ");
}

function printSummary({ stats, oldPaths, failures, opts }) {
  const savedBytes = stats.bytesBefore - stats.bytesAfter;
  console.log("\n──────── TỔNG KẾT ────────");
  console.log(`${opts.dryRun ? "Sẽ tối ưu" : "Đã tối ưu"}: ${stats.optimized} ảnh`);
  if (stats.bytesBefore > 0) {
    console.log(
      `Dung lượng ảnh chính: ${formatBytes(stats.bytesBefore)} → ${formatBytes(stats.bytesAfter)} ` +
        `(-${percentSaved(stats.bytesBefore, stats.bytesAfter)}, tiết kiệm ${formatBytes(savedBytes)})`,
    );
  }
  if (stats.thumbBytes > 0) console.log(`Thumbnail mới: ${formatBytes(stats.thumbBytes)}`);
  console.log(`Bỏ qua: ${stats.skipped} · không được tham chiếu: ${stats.unreferenced}`);
  if (!opts.dryRun) console.log(`Cập nhật DB: ${stats.dbUpdates} dòng`);
  console.log(`Lỗi: ${stats.failed}`);
  if (failures.length > 0) {
    for (const f of failures) console.log(`  ✗ ${f.path}: ${f.message}`);
  }
  if (opts.dryRun) {
    console.log("\nĐây là DRY-RUN: chưa upload file nào, chưa sửa DB, chưa xoá gì.");
  } else if (oldPaths.length > 0) {
    console.log("\nẢnh gốc vẫn còn nguyên trên Storage — script KHÔNG xoá. Xem file danh sách ở trên.");
  }
}

main().catch((err) => {
  console.error("\nScript dừng vì lỗi không phục hồi được:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
