import { Icon } from "@/components/Icons";

/** Petunjuk singkat yang bisa dibuka-tutup, dipakai di halaman admin. */
export default function Guide({ title, steps, open = false }: { title: string; steps: React.ReactNode[]; open?: boolean }) {
  return (
    <details open={open} className="group/guide mt-4 rounded-xl border border-sky-500/30 bg-sky-500/10">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold text-[#0d0c22] [&::-webkit-details-marker]:hidden">
        <Icon name="alert" className="h-4 w-4 shrink-0" />
        {title}
        <Icon name="chevron" className="ml-auto h-4 w-4 shrink-0 transition-transform group-open/guide:rotate-180" />
      </summary>
      <ol className="list-decimal space-y-1.5 pb-4 pl-9 pr-4 text-sm text-gray-600">
        {steps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
    </details>
  );
}
