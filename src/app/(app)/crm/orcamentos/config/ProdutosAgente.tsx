"use client";
import { useMemo, useState } from "react";

type P = { id: string; codigo: string | null; descricao: string; unidade: string | null; valorUnit: number; estoque: number | null; semMedidas: boolean };
type Linha = { produtoId: string; rendimentoM2: number; faixas: string; estoqueFixo?: number | null; precos?: string };

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Escolha dos produtos que o agente pode orçar, com rendimento (m² por unidade) e desconto por quantidade. */
export default function ProdutosAgente({ produtos, iniciais }: { produtos: P[]; iniciais: Linha[] }) {
  const [linhas, setLinhas] = useState<Linha[]>(iniciais);
  const [busca, setBusca] = useState("");
  const porId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos]);
  const achados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    if (b.length < 2) return [];
    return produtos.filter((p) => !linhas.some((l) => l.produtoId === p.id) && `${p.codigo ?? ""} ${p.descricao}`.toLowerCase().includes(b)).slice(0, 8);
  }, [busca, produtos, linhas]);

  return (
    <div className="flex flex-col gap-3">
      {linhas.length === 0 && <p className="text-sm text-graphite">Nenhum produto escolhido ainda.</p>}
      {linhas.map((l, i) => {
        const p = porId.get(l.produtoId);
        return (
          <div key={l.produtoId} className="rounded-xl border border-surface-line p-3 flex flex-col gap-2">
            <input type="hidden" name="produtoId" value={l.produtoId} />
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{i + 1}) {p?.descricao ?? "Produto removido do cadastro"}</span>
              {p && <span className="text-xs text-graphite">{p.codigo ? `${p.codigo} · ` : ""}{p.valorUnit ? brl(p.valorUnit) : "sem preço"} / {(p.unidade ?? "un").toLowerCase()} · {p.estoque === null ? "estoque não consultado" : `${p.estoque} em estoque`}</span>}
              <button type="button" onClick={() => setLinhas(linhas.filter((x) => x.produtoId !== l.produtoId))} className="ml-auto text-sm text-[#A0261C] font-semibold min-h-[44px] px-2">Tirar</button>
            </div>
            {p && !p.valorUnit && <p className="text-xs text-[#A0261C]">Sem preço no Omie: os orçamentos deste produto vão sempre para aprovação.</p>}
            {p?.semMedidas && <p className="text-xs text-[#A0261C]">Sem peso e medidas: o frete não é calculado. Complete em Fretes › Produtos.</p>}
            <div>
              <label htmlFor={`precos_${l.produtoId}`} className="label">Tabela de preço por quantidade <span className="font-normal text-graphite-muted">(opcional)</span></label>
              <textarea id={`precos_${l.produtoId}`} name={`precos_${l.produtoId}`} defaultValue={l.precos ?? ""} rows={2} className="input h-auto py-2 text-sm" placeholder="1:69,90; 6:64,90; 11:59,90" />
              <p className="text-xs text-graphite-muted mt-1">A partir de quantas unidades : preço de cada uma. Quando preenchida, vale no lugar do preço do Omie e do desconto em %.</p>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor={`rend_${l.produtoId}`} className="label">Rendimento (m² por {(p?.unidade ?? "unidade").toLowerCase()}) <span className="font-normal text-graphite-muted">(opcional)</span></label>
                <input id={`rend_${l.produtoId}`} name={`rend_${l.produtoId}`} defaultValue={l.rendimentoM2 || ""} inputMode="decimal" className="input" placeholder="Ex.: 0,5" />
                <p className="text-xs text-graphite-muted mt-1">Com isso o cliente pode responder a área em m² e o hub calcula a quantidade.</p>
              </div>
              <div>
                <label htmlFor={`faixas_${l.produtoId}`} className="label">Desconto por quantidade <span className="font-normal text-graphite-muted">(opcional)</span></label>
                <input id={`faixas_${l.produtoId}`} name={`faixas_${l.produtoId}`} defaultValue={l.faixas} className="input" placeholder="Ex.: 20:3, 50:5, 100:8" />
                <p className="text-xs text-graphite-muted mt-1">Quantidade mínima : desconto em %. Ex.: &quot;50:5&quot; = 5% a partir de 50 unidades.</p>
              </div>
              <div>
                <label htmlFor={`est_${l.produtoId}`} className="label">Estoque para o orçamento <span className="font-normal text-graphite-muted">(opcional)</span></label>
                <input id={`est_${l.produtoId}`} name={`est_${l.produtoId}`} defaultValue={l.estoqueFixo ?? ""} inputMode="numeric" className="input" placeholder="Vazio = estoque do Omie" />
                <p className="text-xs text-graphite-muted mt-1">Para produto de fabricação própria. Não muda o estoque no Omie.</p>
              </div>
            </div>
          </div>
        );
      })}
      <div className="relative">
        <label htmlFor="busca-produto" className="label">Adicionar produto</label>
        <input id="busca-produto" value={busca} onChange={(e) => setBusca(e.target.value)} className="input" placeholder="Digite o código ou o nome" autoComplete="off" />
        {achados.length > 0 && (
          <ul className="mt-2 rounded-xl border border-surface-line bg-white divide-y divide-surface-line">
            {achados.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => { setLinhas([...linhas, { produtoId: p.id, rendimentoM2: 0, faixas: "" }]); setBusca(""); }}
                  className="w-full text-left px-3 min-h-[44px] text-sm hover:bg-brand-soft">
                  {p.codigo ? `${p.codigo} · ` : ""}{p.descricao} <span className="text-graphite-muted">· {p.valorUnit ? brl(p.valorUnit) : "sem preço"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
