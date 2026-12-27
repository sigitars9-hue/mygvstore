import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { supabaseAdmin as db } from "@/lib/supabase/admin";
import { Icon, type IconName } from "@/components/Icons";
import AdminShell from "@/components/admin/AdminShell";
import { PageHeader } from "@/components/admin/AdminKit";
import Guide from "@/components/admin/Guide";
import { card } from "@/components/admin/ui";
import { LinkSpinner, LinkFade } from "@/components/LinkPending";

export default async function AdminHome() {
  await requireAdmin();
  const head = { count: "exact", head: true } as const;
  const [g, s, j, b, t, o] = await Promise.all([
    db.from("games").select("*", head),
    db.from("services").select("*", head).eq("is_active", true),
    db.from("jokis").select("*", head).eq("is_active", true),
    db.from("banners").select("*", head).eq("is_active", true),
    db.from("testimonials").select("*", head).eq("is_active", true),
    db.from("offers").select("*", head).eq("is_active", true),
  ]);
  const r2ok = !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET && process.env.R2_PUBLIC_URL);

  const d = await db.from("services").select("*", head).eq("is_active", false);
  const tasks: { href: string; icon: IconName; title: string; desc: string }[] = [
    { href: "/admin/pricelist", icon: "coin", title: "Ubah harga atau sembunyikan layanan", desc: "Menu Layanan & Harga. Pilih game, buka kategori, pilih layanan." },
    { href: "/admin/games", icon: "list", title: "Tambah game, joki, atau kartu beranda", desc: "Menu Game & Joki. Ikon, CS, dan kotak bergambar di beranda." },
    { href: "/admin/banners", icon: "image", title: "Ganti banner halaman utama", desc: `Menu Banner. ${b.count ?? 0} banner sedang tampil.` },
    { href: "/admin/offer", icon: "image", title: "Pasang promo berbatas waktu", desc: `Menu Limited Offers. ${o.count ?? 0} promo aktif.` },
    { href: "/admin/testimoni", icon: "star", title: "Kelola komentar pelanggan", desc: `Menu Testimoni. ${t.count ?? 0} komentar tampil.` },
    { href: "/admin/terms", icon: "receipt", title: "Ubah syarat dan ketentuan", desc: "Menu S&K." },
  ];

  return (
    <AdminShell active="home">
      <PageHeader title="Dashboard" desc="Kelola isi situs tanpa menyentuh kode.">
        <Link href="/" target="_blank"
          className="group flex items-center gap-2 rounded-full bg-[#0d0c22] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-pink-500 hover:shadow-lg hover:shadow-pink-500/30">
          Lihat situs
          <Icon name="external" className="h-4 w-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </Link>
      </PageHeader>

      {!r2ok && (
        <div className="animate-fade-up mt-6 flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-800">
          <Icon name="alert" className="mt-0.5 h-5 w-5 shrink-0" />
          Variabel R2 di .env belum lengkap, jadi upload gambar belum bisa dipakai.
        </div>
      )}

      <Guide open title="Baru jadi admin? Mulai dari sini" steps={[
        <>Buat game di <b>Game & Joki</b>.</>,
        <>Buka game itu, lalu tambahkan minimal satu <b>joki</b>.</>,
        <>Tambahkan layanan dan harganya di <b>Layanan & Harga</b>. Kalau belum siap, simpan sebagai draf.</>,
        <>Cek hasilnya lewat <b>Lihat situs</b>. Perubahan yang disimpan langsung berlaku.</>,
      ]} />

      <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-gray-200 bg-gray-200 sm:grid-cols-4">
        {[["Game", g.count], ["Joki aktif", j.count], ["Layanan tampil", s.count], ["Layanan draf", d.count]].map(([label, n]) => (
          <div key={label as string} className="bg-white px-4 py-3">
            <dt className="text-xs text-gray-500">{label}</dt>
            <dd className="mt-0.5 text-lg font-semibold text-[#0d0c22]">{n ?? 0}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-8 text-lg font-bold text-[#0d0c22]">Mau melakukan apa?</h2>
      <div className={`${card} mt-3 divide-y divide-gray-100 !p-0`}>
        {tasks.map((c) => (
          <Link key={c.href} href={c.href} className="group flex items-center gap-4 px-4 py-3.5 transition hover:bg-gray-50">
            <LinkFade className="flex min-w-0 flex-1 items-center gap-4">
              <Icon name={c.icon} className="h-5 w-5 shrink-0 text-gray-500" />
              <span className="min-w-0">
                <b className="block text-[15px] text-[#0d0c22]">{c.title}</b>
                <span className="block text-sm text-gray-500">{c.desc}</span>
              </span>
            </LinkFade>
            <LinkSpinner><Icon name="right" className="h-4 w-4 shrink-0 text-gray-400" /></LinkSpinner>
          </Link>
        ))}
      </div>
    </AdminShell>
  );
}