"use client";
import type { Campo } from "@/lib/automacoes/definicoes";

/** Campo de um gatilho ou de um passo (usado na visão em regras e no fluxo). */
export default function CampoInput({ c, valor, onChange, etapas, lojas, idBase }: { c: Campo; valor: unknown; onChange: (v: unknown) => void; etapas: string[]; lojas: { id: string; nome: string }[]; idBase: string }) {
  const id = `${idBase}-${c.k}`;
  const v = valor ?? c.padrao ?? "";
  const rot = <label htmlFor={id} className="label">{c.rotulo}</label>;
  switch (c.tipo) {
    case "textarea":
      return <div className="sm:col-span-2">{rot}<textarea id={id} rows={4} value={String(v)} onChange={(e) => onChange(e.target.value)} className="input h-auto py-2" /></div>;
    case "palavras":
      return <div className="sm:col-span-2">{rot}<textarea id={id} rows={4} value={((v as string[]) || []).join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} className="input h-auto py-2" />
        {c.ajuda && <p className="text-xs text-graphite-muted mt-1">{c.ajuda}</p>}</div>;
    case "numero":
      return <div>{rot}<input id={id} inputMode="numeric" value={String(v)} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value.replace(",", ".")) || 0)} className="input" /></div>;
    case "bool":
      return <label className="flex items-center gap-2 text-sm min-h-[44px] sm:col-span-2"><input id={id} type="checkbox" checked={!!v} onChange={(e) => onChange(e.target.checked)} className="w-5 h-5 accent-[#E87722]" />{c.rotulo}</label>;
    case "etapa":
      return <div>{rot}<select id={id} value={String(v)} onChange={(e) => onChange(e.target.value)} className="input"><option value="">—</option>{etapas.map((x) => <option key={x}>{x}</option>)}</select></div>;
    case "loja":
      return <div>{rot}<select id={id} value={String(v)} onChange={(e) => onChange(e.target.value)} className="input"><option value="">Todas</option>{lojas.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}</select></div>;
    case "select":
      return <div>{rot}<select id={id} value={String(v)} onChange={(e) => onChange(e.target.value)} className="input"><option value="">—</option>{c.opcoes?.map((o) => <option key={o.v} value={o.v}>{o.r}</option>)}</select></div>;
    default:
      return <div>{rot}<input id={id} value={String(v)} onChange={(e) => onChange(e.target.value)} className="input" /></div>;
  }
}
