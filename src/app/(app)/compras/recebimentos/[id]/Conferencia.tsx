"use client";
import { useRef, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import type { FormMsg } from "@/components/ActionForm";
import { conferir } from "../../actions";

type Item = { id: string; seq: number; codigo: string | null; descricao: string; unidade: string | null; qtdNota: number; qtdRecebida: number | null; qtdAvaria: number; observacao: string | null; produtoId: string | null };
type Produto = { id: string; rotulo: string; unidade: string | null };
type Estado = { recebida: string; avaria: string; observacao: string; produtoBusca: string; produtoId: string | null };
type Novo = { descricao: string; produtoId: string | null; unidade: string; recebida: string; avaria: string };

const fmt = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/\./g, "").replace(",", ".")));

function Botao({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();
  return <button className="btn-primary h-12 text-base" disabled={pending}>{pending ? "Salvando..." : children}</button>;
}

async function reduzir(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.size < 600_000) return f;
  try {
    const bmp = await createImageBitmap(f);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch { return f; }
}

/** Conferência item a item: quantidade recebida, avaria, ligação com o produto, fotos e localização. */
export default function Conferencia({ id, itens, produtos, observacao, bloqueado }: { id: string; itens: Item[]; produtos: Produto[]; observacao: string | null; bloqueado: boolean }) {
  const rotulo = (pid: string | null) => produtos.find((p) => p.id === pid)?.rotulo ?? "";
  const [estado, setEstado] = useState<Record<string, Estado>>(() => Object.fromEntries(itens.map((i) => [i.id, {
    recebida: fmt(i.qtdRecebida), avaria: i.qtdAvaria ? fmt(i.qtdAvaria) : "", observacao: i.observacao ?? "", produtoBusca: rotulo(i.produtoId), produtoId: i.produtoId,
  }])));
  const [novos, setNovos] = useState<Novo[]>([]);
  const [local, setLocal] = useState<{ lat: number; lng: number } | null>(null);
  const [fotosSel, setFotosSel] = useState(0);
  const [res, acao] = useFormState<FormMsg, FormData>(conferir, undefined);
  const form = useRef<HTMLFormElement>(null);
  const muda = (iid: string, p: Partial<Estado>) => setEstado({ ...estado, [iid]: { ...estado[iid], ...p } });

  const tudoIgual = () => setEstado(Object.fromEntries(itens.map((i) => [i.id, { ...estado[i.id], recebida: fmt(i.qtdNota) }])));
  const pegarLocal = () => navigator.geolocation?.getCurrentPosition((p) => setLocal({ lat: p.coords.latitude, lng: p.coords.longitude }), () => null, { enableHighAccuracy: true, timeout: 10000 });

  const payload = JSON.stringify(itens.map((i) => ({ itemId: i.id, recebida: estado[i.id].recebida, avaria: estado[i.id].avaria, observacao: estado[i.id].observacao || null, produtoId: estado[i.id].produtoId })));
  const conferidos = itens.filter((i) => estado[i.id].recebida.trim() !== "").length;

  if (bloqueado) return null;
  return (
    <form ref={form} action={acao} className="flex flex-col gap-3" onSubmit={() => !local && pegarLocal()}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="itens" value={payload} />
      <input type="hidden" name="novos" value={JSON.stringify(novos)} />
      <input type="hidden" name="lat" value={local?.lat ?? ""} />
      <input type="hidden" name="lng" value={local?.lng ?? ""} />
      <datalist id="produtos-receb">{produtos.map((p) => <option key={p.id} value={p.rotulo} />)}</datalist>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-graphite"><strong>{conferidos}</strong> de {itens.length} itens conferidos</p>
        {itens.length > 0 && <button type="button" onClick={tudoIgual} className="btn-outline h-11">Tudo chegou igual à nota</button>}
      </div>

      <ol className="flex flex-col gap-2">
        {itens.map((i) => {
          const e = estado[i.id];
          const rec = num(e.recebida), av = num(e.avaria) ?? 0;
          const dif = rec === null ? null : rec - i.qtdNota;
          const problema = rec !== null && (Math.abs(dif!) > 1e-6 || av > 0);
          return (
            <li key={i.id} className={`rounded-xl border p-3 flex flex-col gap-2 ${problema ? "border-[#A0261C] bg-[#FFF6F5]" : rec !== null ? "border-[#1E6B34] bg-[#F4FAF5]" : "border-surface-line bg-white"}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold">{i.seq}. {i.descricao}</p>
                <p className="text-sm text-graphite">Nota: <strong>{fmt(i.qtdNota)} {i.unidade}</strong>{i.codigo ? ` · cód. ${i.codigo}` : ""}</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-[140px_140px_1fr] gap-2">
                <div>
                  <label htmlFor={`r-${i.id}`} className="label">Chegou</label>
                  <input id={`r-${i.id}`} value={e.recebida} onChange={(x) => muda(i.id, { recebida: x.target.value })} inputMode="decimal" className="input h-12 text-lg" />
                </div>
                <div>
                  <label htmlFor={`a-${i.id}`} className="label">Avariado</label>
                  <input id={`a-${i.id}`} value={e.avaria} onChange={(x) => muda(i.id, { avaria: x.target.value })} inputMode="decimal" className="input h-12 text-lg" placeholder="0" />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor={`o-${i.id}`} className="label">Observação</label>
                  <input id={`o-${i.id}`} value={e.observacao} onChange={(x) => muda(i.id, { observacao: x.target.value })} className="input h-12" placeholder="Ex.: 2 sacos rasgados" />
                </div>
              </div>
              {problema && (
                <p className="text-sm text-[#A0261C] font-semibold" role="status">
                  {dif! < 0 ? `Faltou ${fmt(-dif!)}` : dif! > 0 ? `Veio ${fmt(dif!)} a mais` : ""}{dif && av ? " · " : ""}{av ? `${fmt(av)} avariado(s)` : ""}
                </p>
              )}
              <details>
                <summary className="text-sm text-graphite cursor-pointer min-h-[44px] flex items-center">Produto no Omie: {e.produtoId ? <strong className="ml-1">{e.produtoBusca}</strong> : <span className="ml-1 text-[#7A5A00]">não ligado</span>}</summary>
                <label htmlFor={`p-${i.id}`} className="label">Ligar ao produto</label>
                <input id={`p-${i.id}`} list="produtos-receb" value={e.produtoBusca} autoComplete="off" className="input"
                  onChange={(x) => { const p = produtos.find((y) => y.rotulo === x.target.value); muda(i.id, { produtoBusca: x.target.value, produtoId: p?.id ?? null }); }} />
              </details>
            </li>
          );
        })}
      </ol>

      {novos.map((n, k) => (
        <fieldset key={k} className="rounded-xl border border-dashed border-surface-line p-3 grid grid-cols-2 sm:grid-cols-[1fr_120px_120px_44px] gap-2 items-end">
          <legend className="text-sm font-semibold px-1">Item a mais {k + 1}</legend>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor={`np-${k}`} className="label">Produto</label>
            <input id={`np-${k}`} list="produtos-receb" value={n.descricao} autoComplete="off" className="input"
              onChange={(x) => { const p = produtos.find((y) => y.rotulo === x.target.value); setNovos(novos.map((y, j) => (j === k ? { ...y, descricao: x.target.value, produtoId: p?.id ?? null, unidade: p?.unidade ?? "" } : y))); }} />
          </div>
          <div><label htmlFor={`nq-${k}`} className="label">Chegou</label><input id={`nq-${k}`} value={n.recebida} inputMode="decimal" className="input" onChange={(x) => setNovos(novos.map((y, j) => (j === k ? { ...y, recebida: x.target.value } : y)))} /></div>
          <div><label htmlFor={`na-${k}`} className="label">Avariado</label><input id={`na-${k}`} value={n.avaria} inputMode="decimal" className="input" onChange={(x) => setNovos(novos.map((y, j) => (j === k ? { ...y, avaria: x.target.value } : y)))} /></div>
          <button type="button" aria-label={`Remover item a mais ${k + 1}`} onClick={() => setNovos(novos.filter((_, j) => j !== k))} className="w-11 h-11 rounded-lg text-[#A0261C] hover:bg-[#FBEAEA]">✕</button>
        </fieldset>
      ))}
      <button type="button" onClick={() => setNovos([...novos, { descricao: "", produtoId: null, unidade: "", recebida: "", avaria: "" }])} className="btn-outline h-11 self-start">+ Item que não está na lista</button>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="fotos" className="label">Fotos (carga, canhoto, avarias)</label>
          <input id="fotos" name="fotos" type="file" accept="image/*" capture="environment" multiple className="text-sm" onChange={async (x) => {
            const input = x.target; pegarLocal();
            const arquivos = [...(input.files ?? [])].slice(0, 12);
            setFotosSel(arquivos.length);
            // Foto de celular tem 4–8 MB: reduz para ~1600 px antes de enviar (cabe no limite e sobe rápido no 4G).
            const dt = new DataTransfer();
            for (const f of arquivos) dt.items.add(await reduzir(f));
            input.files = dt.files;
          }} />
          {fotosSel > 0 && <p className="text-xs text-graphite-muted mt-1">{fotosSel} foto(s) para enviar ao salvar</p>}
        </div>
        <div>
          <label htmlFor="obs-geral" className="label">Observação geral</label>
          <textarea id="obs-geral" name="observacao" defaultValue={observacao ?? ""} rows={2} className="input h-auto py-2" placeholder="Ex.: motorista chegou 14h, carga molhada" />
        </div>
      </div>
      <p className="text-xs text-graphite-muted">{local ? "📍 Localização registrada." : "A localização é pega junto com as fotos (se o celular permitir)."}</p>

      <Botao>Salvar conferência</Botao>
      {res && <p role="status" className={`text-sm font-semibold ${res.ok ? "text-[#1E6B34]" : "text-[#A0261C]"}`}>{res.message}</p>}
    </form>
  );
}
