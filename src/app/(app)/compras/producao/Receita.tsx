"use client";
import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import type { FormMsg } from "@/components/ActionForm";
import { receita } from "../actions";

type Produto = { id: string; rotulo: string; unidade: string | null };

function Salvar() { const { pending } = useFormStatus(); return <button className="btn-primary h-11" disabled={pending}>{pending ? "Salvando..." : "Salvar receita"}</button>; }

/** Receita: quanto de cada insumo vai em 1 unidade do asfalto. */
export default function Receita({ produtoId, nome, unidade, produtos, itens }: { produtoId: string; nome: string; unidade: string | null; produtos: Produto[]; itens: { produtoId: string; quantidade: number }[] }) {
  const rot = (id: string) => produtos.find((p) => p.id === id)?.rotulo ?? "";
  const [linhas, setLinhas] = useState(itens.length ? itens.map((i) => ({ busca: rot(i.produtoId), produtoId: i.produtoId, quantidade: String(i.quantidade).replace(".", ",") })) : [{ busca: "", produtoId: "", quantidade: "" }]);
  const [res, acao] = useFormState<FormMsg, FormData>(receita, undefined);
  const muda = (k: number, p: Partial<(typeof linhas)[number]>) => setLinhas(linhas.map((l, j) => (j === k ? { ...l, ...p } : l)));
  return (
    <form action={acao} className="flex flex-col gap-2">
      <input type="hidden" name="produtoId" value={produtoId} />
      <input type="hidden" name="itens" value={JSON.stringify(linhas.filter((l) => l.produtoId).map((l) => ({ produtoId: l.produtoId, quantidade: l.quantidade })))} />
      <p className="text-sm text-graphite">Para fazer <strong>1 {unidade ?? "unidade"}</strong> de {nome}, vai:</p>
      {linhas.map((l, k) => (
        <div key={k} className="grid grid-cols-[1fr_110px_44px] gap-2 items-end">
          <div>
            <label htmlFor={`ri-${produtoId}-${k}`} className="label">Insumo {k + 1}</label>
            <input id={`ri-${produtoId}-${k}`} list="produtos-insumos" value={l.busca} autoComplete="off" className="input"
              onChange={(e) => { const p = produtos.find((x) => x.rotulo === e.target.value); muda(k, { busca: e.target.value, produtoId: p?.id ?? "" }); }} />
          </div>
          <div>
            <label htmlFor={`rq-${produtoId}-${k}`} className="label">Qtd {l.produtoId && produtos.find((p) => p.id === l.produtoId)?.unidade && <span className="font-normal">({produtos.find((p) => p.id === l.produtoId)?.unidade})</span>}</label>
            <input id={`rq-${produtoId}-${k}`} value={l.quantidade} onChange={(e) => muda(k, { quantidade: e.target.value })} inputMode="decimal" className="input" />
          </div>
          <button type="button" aria-label={`Remover insumo ${k + 1}`} onClick={() => setLinhas(linhas.length > 1 ? linhas.filter((_, j) => j !== k) : [{ busca: "", produtoId: "", quantidade: "" }])} className="w-11 h-11 rounded-lg text-[#A0261C] hover:bg-[#FBEAEA]">✕</button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setLinhas([...linhas, { busca: "", produtoId: "", quantidade: "" }])} className="btn-outline h-11">+ Insumo</button>
        <Salvar />
      </div>
      {res && <p role="status" className={`text-sm ${res.ok ? "text-[#1E6B34]" : "text-[#A0261C]"}`}>{res.message}</p>}
    </form>
  );
}
