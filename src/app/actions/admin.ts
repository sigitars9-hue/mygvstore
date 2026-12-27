"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin as db } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { r2 } from "@/lib/r2";
import { catOf } from "@/lib/utils";
type R = { ok?: boolean; error?: string };

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
const cdn = () => (process.env.R2_PUBLIC_URL ?? "").replace(/\/$/, "");
const urlOk = (u: string) => !u || u.startsWith("/") || (!!cdn() && u.startsWith(cdn() + "/"));
const publish = () => revalidatePath("/", "layout");
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const waNum = (v: string) => {
  const d = v.replace(/\D/g, "");
  return d.startsWith("0") ? "62" + d.slice(1) : d;
};

/* ---------- Auth ---------- */
export async function signIn(fd: FormData): Promise<{ error: string } | undefined> {
  const sb = await createClient();
  const { error } = await sb.auth.signInWithPassword({
    email: String(fd.get("email")), password: String(fd.get("password")),
  });
  if (error) return { error: "Email atau password salah" };
  redirect("/admin");
}

export async function signOut() {
  const sb = await createClient();
  await sb.auth.signOut();
  redirect("/admin/login");
}
/* ---------- Limited Offers ---------- */
function offerFields(fd: FormData) {
  const image_url = str(fd, "image_url");
  if (!image_url) return { error: "Unggah gambar dulu" } as const;
  if (!urlOk(image_url)) return { error: "URL gambar tidak valid" } as const;
  const rawEnd = str(fd, "ends_at");
const ends = rawEnd ? new Date(rawEnd) : null;
if (ends && isNaN(ends.getTime())) return { error: "Tanggal berakhir tidak valid" } as const;
  return {
values: {
  image_url,
  alt: str(fd, "alt"),
  label: str(fd, "label").slice(0, 24) || null,
  href: str(fd, "href") || null,
  sort: Math.round(Number(fd.get("sort"))) || 0,
  is_active: fd.get("is_active") === "on",
  ends_at: ends ? ends.toISOString() : null,
},
  } as const;
}

export async function addOffer(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = offerFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("offers").insert(f.values);
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function saveOffer(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = offerFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("offers").update(f.values).eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function deleteOffer(fd: FormData): Promise<R> {
  await requireAdmin();
  const { error } = await db.from("offers").delete().eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}
/* ---------- Upload ke R2 ---------- */
const EXT: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" };

export async function presignUpload(
  folder: string, type: string
): Promise<{ uploadUrl: string; publicUrl: string } | { error: string }> {
  await requireAdmin();
  const ext = EXT[type];
  if (!ext || !/^[a-z0-9-]{1,30}$/.test(folder)) return { error: "Format gambar tidak didukung" };
  if (!process.env.R2_BUCKET || !cdn()) return { error: "R2 belum dikonfigurasi di .env" };
  const key = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const uploadUrl = await getSignedUrl(
    r2,
    new PutObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key, ContentType: type }),
    { expiresIn: 120 }
  );
  return { uploadUrl, publicUrl: `${cdn()}/${key}` };
}

/* ---------- Game ---------- */
export async function addGame(fd: FormData): Promise<R> {
  await requireAdmin();
  const name = str(fd, "name");
  if (!name) return { error: "Nama game wajib diisi" };
  const slug = slugify(str(fd, "slug") || name);
  if (!slug) return { error: "Slug tidak valid" };
  const { data: last } = await db.from("games").select("sort").order("sort", { ascending: false }).limit(1);
  const { error } = await db.from("games").insert({
    name, slug, sort: (last?.[0]?.sort ?? 0) + 1, is_soon: fd.get("is_soon") === "on",
  });
  if (error) return { error: error.code === "23505" ? "Slug sudah dipakai game lain" : error.message };
  publish();
  return { ok: true };
}

export async function saveGame(fd: FormData): Promise<R> {
  await requireAdmin();
  const name = str(fd, "name");
  const icon = str(fd, "icon_url");
  if (!name) return { error: "Nama game wajib diisi" };
  if (!urlOk(icon)) return { error: "URL gambar tidak valid" };
  const cs_wa = waNum(str(fd, "cs_wa"));
  if (cs_wa && !/^\d{9,15}$/.test(cs_wa)) return { error: "Nomor WhatsApp CS tidak valid" };
  const { error } = await db.from("games").update({
    name,
    icon_url: icon || null,
    cs_name: str(fd, "cs_name") || null,
    cs_wa: cs_wa || null,
    badges: str(fd, "badges").split(",").map((s) => s.trim()).filter(Boolean),
    is_soon: fd.get("is_soon") === "on",
  }).eq("slug", str(fd, "slug"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function deleteGame(fd: FormData): Promise<R> {
  await requireAdmin();
  const id = str(fd, "id");
  const { count } = await db.from("jokis").select("*", { count: "exact", head: true }).eq("game_id", id);
  if (count) return { error: "Game masih punya joki. Hapus jokinya dulu." };
  const { error } = await db.from("games").delete().eq("id", id);
  if (error) return { error: error.message };
  publish();
  redirect("/admin/games");
}

export async function saveCategories(fd: FormData): Promise<R> {
  await requireAdmin();
  const names = fd.getAll("cat_name").map(String);
  const imgs = fd.getAll("cat_img").map(String);
  const shows = fd.getAll("cat_show").map(String);
  const hidden: string[] = [];
  const categories: string[] = [];
  const category_images: Record<string, string> = {};
  for (let i = 0; i < names.length; i++) {
    const n = names[i].trim();
    if (!n || categories.includes(n)) continue; // nama kosong = hapus
    categories.push(n);
    if (shows[i] === "0") hidden.push(n);
    const u = (imgs[i] ?? "").trim();
    if (!urlOk(u)) return { error: "URL gambar tidak valid" };
    if (u) category_images[n] = u;
  }
  const { data: g, error } = await db.from("games").update({ categories, category_images })
    .eq("slug", str(fd, "slug")).select("id").single();
  if (error) return { error: error.message };
  // daftar kartu yang disembunyikan disimpan di site_settings (tanpa kolom baru)
  const saved = await db.from("site_settings").upsert({ key: `hidden_cats:${g.id}`, value: hidden });
  if (saved.error) return { error: saved.error.message };
  publish();
  return { ok: true };
}

/* ---------- Joki ---------- */
function jokiFields(fd: FormData) {
  const name = str(fd, "name");
  if (!name) return { error: "Nama joki wajib diisi" } as const;
  return {
    values: {
      name,
      badge: str(fd, "badge") || null,
      bio: str(fd, "bio") || null,
      response_minutes: Math.max(1, Math.round(Number(fd.get("response_minutes"))) || 60),
      projects_done: Math.max(0, Math.round(Number(fd.get("projects_done"))) || 0),
      is_active: fd.get("is_active") === "on",
    },
  } as const;
}

export async function addJoki(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = jokiFields(fd);
  if ("error" in f) return { error: f.error };
  const { data: g } = await db.from("games").select("id,slug").eq("slug", str(fd, "game_slug")).single();
  if (!g) return { error: "Game tidak ditemukan" };
  const { error } = await db.from("jokis").insert({
    ...f.values,
    game_id: g.id,
    slug: `${g.slug}-${slugify(f.values.name)}-${crypto.randomUUID().slice(0, 4)}`,
  });
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function saveJoki(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = jokiFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("jokis").update(f.values).eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function deleteJoki(fd: FormData): Promise<R> {
  await requireAdmin();
  const { error } = await db.from("jokis").delete().eq("id", str(fd, "id"));
  if (error) {
    return {
      error: error.code === "23503"
        ? "Joki ini masih punya layanan. Hapus layanannya dulu, atau nonaktifkan joki."
        : error.message,
    };
  }
  publish();
  return { ok: true };
}

/* ---------- Layanan & harga ---------- */
function serviceFields(fd: FormData) {
  const name = str(fd, "name");
  const price = Math.round(Number(fd.get("price")));
  const image = str(fd, "image_url");
  if (!name) return { error: "Nama layanan wajib diisi" } as const;
  if (!Number.isFinite(price) || price < 0) return { error: "Harga tidak valid" } as const;
    const rawOrig = str(fd, "original_price");
  const original = rawOrig ? Math.round(Number(rawOrig)) : null;
  if (original !== null && (!Number.isFinite(original) || original <= price))
    return { error: "Harga normal harus lebih besar dari harga promo" } as const;
  if (!str(fd, "joki_id")) return { error: "Pilih joki" } as const;
    const rawMax = str(fd, "max_qty");
  const maxQty = rawMax ? Math.round(Number(rawMax)) : null;
  if (maxQty !== null && (!Number.isFinite(maxQty) || maxQty < 1 || maxQty > 99))
    return { error: "Batas pembelian harus antara 1 dan 99" } as const;
  if (!urlOk(image)) return { error: "URL gambar tidak valid" } as const;

  const labels = fd.getAll("opt_label").map(String);
  const types = fd.getAll("opt_type").map(String);
  const extras = fd.getAll("opt_extra").map(String);
  const reqs = fd.getAll("opt_req").map(String);
  const options: { label: string; type: "choice" | "text"; required: boolean; choices?: string[]; hint?: string }[] = [];
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i].trim();
    if (!label) continue; // label kosong = hapus
    const extra = (extras[i] ?? "").trim();
    const required = reqs[i] !== "0";
    if (types[i] === "text") {
      options.push({ label, type: "text", required, hint: extra });
    } else {
      const choices = extra.split(",").map((s) => s.trim()).filter(Boolean);
      if (choices.length < 2) return { error: `Pilihan "${label}" minimal 2 opsi, pisahkan dengan koma` } as const;
      options.push({ label, type: "choice", required, choices });
    }
  }

  return {
    values: {
      name,
      price,
      image_url: image || null,
      options,
      description: str(fd, "description") || null,
      unit: str(fd, "unit") || "per paket",
      duration: str(fd, "duration") || null,
      joki_id: str(fd, "joki_id"),
      
            sub_category: str(fd, "sub_category") || null,
      category: str(fd, "category") || null,
            sort: Math.round(Number(fd.get("sort"))) || 0,
      includes: lines(fd.get("includes")),
      is_active: fd.get("is_active") === "on",
      original_price: original,
       max_qty: maxQty,
    },
  } as const;
}

export async function saveService(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = serviceFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("services").update(f.values).eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}
export async function moveService(fd: FormData): Promise<R> {
  await requireAdmin();
  const ids = str(fd, "ids").split(",").filter(Boolean);
  const id = str(fd, "id");
  const dir = str(fd, "dir");
  const base = Math.round(Number(fd.get("base"))) || 0;

  const i = ids.indexOf(id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return { error: "Tidak bisa dipindah" };

  [ids[i], ids[j]] = [ids[j], ids[i]];

  // Beri ulang angka urut seluruh kategori sesuai urutan baru
  const res = await Promise.all(
    ids.map((x, n) => db.from("services").update({ sort: base + n * 10 }).eq("id", x))
  );
  const failed = res.find((r) => r.error);
  if (failed?.error) return { error: failed.error.message };

  publish();
  return { ok: true };
}
export async function renameServiceCategory(fd: FormData): Promise<R> {
  await requireAdmin();
  const slug = str(fd, "game_slug");
  const oldName = str(fd, "old");
  const newName = str(fd, "new");
  if (!newName) return { error: "Nama kategori baru wajib diisi" };
  if (newName === oldName) return { error: "Nama kategori belum diubah" };

  const { data: g } = await db.from("games").select("id,service_cat_images").eq("slug", slug).single();
  if (!g) return { error: "Game tidak ditemukan" };
  const { data: jk } = await db.from("jokis").select("id").eq("game_id", g.id);
  const { data: svc } = await db.from("services").select("id,name,category").in("joki_id", (jk ?? []).map((j) => j.id));

  const targets = (svc ?? []).filter((s) => catOf(s) === oldName);
  if (!targets.length) return { error: "Kategori tidak ditemukan" };

  const res = await Promise.all(
    targets.map((s) =>
      db.from("services").update({
        category: newName,
        // nama berawalan "Kategori lama - ..." ikut diganti supaya tetap rapi
        name: s.name.startsWith(oldName + " - ") ? newName + " - " + s.name.slice(oldName.length + 3) : s.name,
      }).eq("id", s.id)
    )
  );
  const failed = res.find((r) => r.error);
  if (failed?.error) return { error: failed.error.message };

  // gambar kategori ikut pindah ke nama baru
  const imgs: Record<string, string> = { ...(g.service_cat_images ?? {}) };
  if (imgs[oldName]) {
    if (!imgs[newName]) imgs[newName] = imgs[oldName];
    delete imgs[oldName];
    await db.from("games").update({ service_cat_images: imgs }).eq("id", g.id);
  }

  publish();
  return { ok: true };
}
export async function deleteServiceCategory(fd: FormData): Promise<R> {
  await requireAdmin();
  const slug = str(fd, "game_slug");
  const name = str(fd, "name");
  if (!name) return { error: "Kategori tidak valid" };

  const { data: g } = await db.from("games").select("id,service_cat_images").eq("slug", slug).single();
  if (!g) return { error: "Game tidak ditemukan" };
  const { data: jk } = await db.from("jokis").select("id").eq("game_id", g.id);
  const { data: svc } = await db.from("services").select("id,name,category").in("joki_id", (jk ?? []).map((j) => j.id));

  const targets = (svc ?? []).filter((s) => catOf(s) === name);
  if (!targets.length) return { error: "Kategori tidak ditemukan" };

  for (const s of targets) {
    const { error } = await db.from("services").delete().eq("id", s.id);
    if (error) {
      // sudah pernah dipesan/diulas: nonaktifkan saja
      if (error.code === "23503") {
        const off = await db.from("services").update({ is_active: false }).eq("id", s.id);
        if (off.error) return { error: off.error.message };
      } else {
        return { error: error.message };
      }
    }
  }

  // hapus gambar kategori
  const imgs: Record<string, string> = { ...(g.service_cat_images ?? {}) };
  if (imgs[name]) {
    delete imgs[name];
    await db.from("games").update({ service_cat_images: imgs }).eq("id", g.id);
  }

  publish();
  return { ok: true };
}
/* ---------- Gambar Kategori Layanan ---------- */
export async function saveServiceCats(fd: FormData): Promise<R> {
  await requireAdmin();
  const slug = str(fd, "slug");
  if (!slug) return { error: "Slug game tidak valid" };

  const names = fd.getAll("sc_name").map(String);
  const imgs = fd.getAll("sc_img").map(String);
  const service_cat_images: Record<string, string> = {};

  for (let i = 0; i < names.length; i++) {
    const n = names[i].trim();
    if (!n) continue;
    const u = (imgs[i] ?? "").trim();
    if (!urlOk(u)) return { error: "URL gambar tidak valid" };
    if (u) service_cat_images[n] = u;
  }

  const { error } = await db
    .from("games")
    .update({ service_cat_images })
    .eq("slug", slug);

  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function addService(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = serviceFields(fd);
  if ("error" in f) return { error: f.error };

  const { data: g } = await db.from("games").select("id,slug").eq("slug", str(fd, "game_slug")).single();
  if (!g) return { error: "Game tidak ditemukan" };
  const { data: jk } = await db.from("jokis").select("id").eq("game_id", g.id);
  const { data: sib } = await db.from("services").select("game").in("joki_id", (jk ?? []).map((j) => j.id)).limit(1);

  const { error } = await db.from("services").insert({
    ...f.values,
    game: sib?.[0]?.game ?? g.slug,
    slug: `${g.slug}-${slugify(f.values.name)}-${crypto.randomUUID().slice(0, 4)}`,
  });
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}
export async function duplicateService(fd: FormData): Promise<R> {
  await requireAdmin();
  const { data: src } = await db.from("services").select("*").eq("id", str(fd, "id")).single();
  if (!src) return { error: "Layanan tidak ditemukan" };

  // buang kolom yang dibuat otomatis oleh database
  const { id: _id, created_at: _c, updated_at: _u, ...rest } = src;

  // slug lama berakhiran 4 karakter acak, ganti dengan yang baru
  const base = String(src.slug ?? "").replace(/-[a-z0-9]{4}$/, "") || slugify(src.name);

  const { error } = await db.from("services").insert({
    ...rest,
    name: `${src.name} (salinan)`,
    is_active: false, // salinan jadi draf dulu, supaya tidak tampil sebelum diedit
    slug: `${base}-${crypto.randomUUID().slice(0, 4)}`,
    sort: (src.sort ?? 0) + 1, // tepat di bawah layanan asli
  });
  if (error) return { error: error.message };

  publish();
  return { ok: true };
}
export async function deleteService(fd: FormData): Promise<R> {
  await requireAdmin();
  const { error } = await db.from("services").delete().eq("id", str(fd, "id"));
  if (error) {
    return {
      error: error.code === "23503"
        ? "Layanan ini sudah pernah dipesan atau diulas. Nonaktifkan saja."
        : error.message,
    };
  }
  publish();
  return { ok: true };
}

/* ---------- Draf satu game utuh ---------- */
export async function setGameStatus(fd: FormData): Promise<R> {
  await requireAdmin();
  const key = `hidden_game:${str(fd, "id")}`;
  const { error } = str(fd, "show") === "1"
    ? await db.from("site_settings").delete().eq("key", key)
    : await db.from("site_settings").upsert({ key, value: true });
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

/* ---------- Tampil / Draf (satu layanan atau satu kategori sekaligus) ---------- */
export async function setServiceStatus(fd: FormData): Promise<R> {
  await requireAdmin();
  const ids = str(fd, "ids").split(",").filter(Boolean);
  if (!ids.length) return { error: "Layanan tidak ditemukan" };
  const { error } = await db.from("services").update({ is_active: str(fd, "show") === "1" }).in("id", ids);
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

/* ---------- Banner ---------- */
function bannerFields(fd: FormData) {
  const image_url = str(fd, "image_url");
  if (!image_url) return { error: "Unggah gambar banner dulu" } as const;
  if (!urlOk(image_url)) return { error: "URL gambar tidak valid" } as const;
  return {
    values: {
      image_url,
      alt: str(fd, "alt"),
      href: str(fd, "href") || "/",
      sort: Math.round(Number(fd.get("sort"))) || 0,
      is_active: fd.get("is_active") === "on",
    },
  } as const;
}

export async function addBanner(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = bannerFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("banners").insert(f.values);
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function saveBanner(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = bannerFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("banners").update(f.values).eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function deleteBanner(fd: FormData): Promise<R> {
  await requireAdmin();
  const { error } = await db.from("banners").delete().eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

/* ---------- Testimoni ---------- */
function testiFields(fd: FormData) {
  const username = str(fd, "username").replace(/^@/, "");
  const body = str(fd, "body");
  if (!username || !body) return { error: "Username dan isi komentar wajib diisi" } as const;
  return {
    values: {
      username, body,
      sort: Math.round(Number(fd.get("sort"))) || 0,
      is_active: fd.get("is_active") === "on",
    },
  } as const;
}

export async function addTestimonial(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = testiFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("testimonials").insert(f.values);
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function saveTestimonial(fd: FormData): Promise<R> {
  await requireAdmin();
  const f = testiFields(fd);
  if ("error" in f) return { error: f.error };
  const { error } = await db.from("testimonials").update(f.values).eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

export async function deleteTestimonial(fd: FormData): Promise<R> {
  await requireAdmin();
  const { error } = await db.from("testimonials").delete().eq("id", str(fd, "id"));
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}

/* ---------- Syarat & Ketentuan ---------- */
export async function saveTerms(fd: FormData): Promise<R> {
  await requireAdmin();
  const titles = fd.getAll("t_title").map(String);
  const bodies = fd.getAll("t_body").map(String);
  const value = titles
    .map((t, i) => ({ title: t.trim(), body: (bodies[i] ?? "").trim() }))
    .filter((x) => x.title); // judul kosong = hapus
  const { error } = await db.from("site_settings").upsert({ key: "terms", value });
  if (error) return { error: error.message };
  publish();
  return { ok: true };
}