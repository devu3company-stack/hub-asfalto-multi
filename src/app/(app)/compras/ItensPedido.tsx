"use client";
import { useState } from "react";

export type ProdutoOpcao = { id: string; rotulo: string; unidade: string | null; valor: number };
type Linha = { produtoId: string | null; busca: string; descricao: string; unidade: string; quantidade: string; valorUnit: string };

/** Itens do pedido de compra: busca o produto do Omie pelo código ou nome; quantidade e preço. */
export default function ItensPedido({ produtos, iniciais }: { produtos: ProdutoOpcao[]; iniciais: { produtoId: string; quantidade: number }[] }) {
  const linha = (p?: ProdutoOpcao, q = ""): Linha => ({ produtoId: p?.id ?? null, busca: p?.rotulo ?? "", descricao: p?.rotulo.split(" — ").pop() ?? "", unidade: p?.unidade ?? "", quantidade: q, valorUnit: p ? String(p.valor || "") : "" });
  const [linhas, setLinhas] = useState<Linha[]>(() => {
    const ini = iniciais.map((i) => { const p = produtos.find((x) => x.id === i.produtoId); return p ? linha(p, String(i.quantidade || "")) : null; }).filter(Boolean) as Linha[];
    return ini.length ? ini : [linha()];
  });
  const muda = (i: number, l: Partial<Linha>) => setLinhas(linhas.map((x, j) => (j === i ? { ...x, ...l } : x)));
  const escolher = (i: number, busca: string) => {
    const p = produtos.find((x) => x.rotulo === busca);
    muda(i, p ? linha(p, linhas[i].quantidade) : { busca, produtoId: null, descricao: busca });
  };
  const n = (s: string) => Number(s.replace(/\./g, "").replace(",", ".")) || 0;
  const total = linhas.reduce((s, l) => s + n(l.quantidade) * n(l.valorUnit), 0);

  return (
    <div className="flex flex-col gap-3">
      <datalist id="produtos-compra">{produtos.map((p) => <option key={p.id} value={p.rotulo} />)}</datalist>
      <input type="hidden" name="itens" value={JSON.stringify(linhas.map((l) => ({ produtoId: l.produtoId, descricao: l.descricao || l.busca, unidade: l.unidade, quantidade: l.quantidade, valorUnit: l.valorUnit })))} />
      {linhas.map((l, i) => (
        <fieldset key={i} className="grid sm:grid-cols-[1fr_100px_120px_44px] gap-2 items-end p-3 rounded-xl bg-[#F8F7F6]">
          <legend className="sr-only">Item {i + 1}</legend>
          <div>
            <label htmlFor={`it-${i}`} className="label">Produto {i + 1}</label>
            <input id={`it-${i}`} list="produtos-compra" value={l.busca} onChange={(e) => escolher(i, e.target.value)} className="input" placeholder="Código ou nome do produto" autoComplete="off" />
            {l.busca && !l.produtoId && <p className="text-xs text-[#7A5A00] mt-1">Produto fora do cadastro: o pedido fica só no hub até ligar a um produto do Omie.</p>}
          </div>
          <div>
            <label htmlFor={`q-${i}`} className="label">Qtd {l.unidade && <span className="font-normal text-graphite-muted">({l.unidade})</span>}</label>
            <input id={`q-${i}`} value={l.quantidade} onChange={(e) => muda(i, { quantidade: e.target.value })} inputMode="decimal" className="input" />
          </div>
          <div>
            <label htmlFor={`v-${i}`} className="label">Preço unit. (R$)</label>
            <input id={`v-${i}`} value={l.valorUnit} onChange={(e) => muda(i, { valorUnit: e.target.value })} inputMode="decimal" className="input" />
          </div>
          <button type="button" onClick={() => setLinhas(linhas.length > 1 ? linhas.filter((_, j) => j !== i) : [linha()])} aria-label={`Remover item ${i + 1}`} className="w-11 h-11 rounded-lg text-[#A0261C] hover:bg-[#FBEAEA]">✕</button>
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setLinhas([...linhas, linha()])} className="btn-outline h-11">+ Item</button>
        <p className="font-semibold">Total: R$ {total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
      </div>
    </div>
  );
}
