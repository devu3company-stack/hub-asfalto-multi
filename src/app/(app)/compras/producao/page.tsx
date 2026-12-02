import { desc, inArray } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { configCompras } from "@/lib/compras";
import { PageHeader, Badge } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import Receita from "./Receita";
import { opcoesProdutos } from "../opcoes";
import { STATUS_OMIE } from "../status";
import { apontar, reenviarProducao } from "../actions";

export const dynamic = "force-dynamic";
const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const dia = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export default async function Producao() {
  const user = await requireModule("compras");
  const editor = can(user.role, "compras", "edit");
  const [produtos, receitas, historico, cfg] = await Promise.all([
    opcoesProdutos("asfaltomulti"),
    db.query.receitas.findMany(),
    db.query.producoes.findMany({ orderBy: desc(schema.producoes.data), limit: 60 }),
    configCompras(),
  ]);
  // Produtos fabricados = os que têm receita, mais os que têm "asfalto" no nome (para começar).
  const comReceita = new Set(receitas.map((r) => r.produtoId));
  const fabricados = produtos.filter((p) => comReceita.has(p.id) || /asfalto/i.test(p.rotulo));
  const nomes = historico.length ? await db.query.produtos.findMany({ where: inArray(schema.produtos.id, [...new Set(historico.map((h) => h.produtoId))]), columns: { id: true, descricao: true, unidade: true } }) : [];
  const nome = (id: string) => nomes.find((x) => x.id === id);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

  return (
    <>
      <PageHeader title="Produção do asfalto" subtitle="Aponte o que foi fabricado. Os insumos usados saem do estoque pela receita." />
      <ComprasTabs atual="producao" admin={can(user.role, "integracoes", "edit")} />
      {!cfg.producaoNoOmie && (
        <p className="card text-sm bg-[#FFF8E6]">A produção está sendo registrada <strong>só no hub</strong>. Para movimentar o estoque no Omie (entrada do asfalto e saída dos insumos), ligue em Compras › Configurações depois de combinar os motivos com a contabilidade.</p>
      )}
      <datalist id="produtos-insumos">{produtos.map((p) => <option key={p.id} value={p.rotulo} />)}</datalist>

      {editor && (
        <section className="card flex flex-col gap-3">
          <h2 className="font-display font-bold text-lg">Apontar produção</h2>
          <ActionForm action={apontar} label="Registrar produção" busy="Registrando..." reset>
            <div className="grid sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="produtoId" className="label">Produto fabricado</label>
                <select id="produtoId" name="produtoId" required defaultValue={fabricados[0]?.id ?? ""} className="input">
                  {fabricados.map((p) => <option key={p.id} value={p.id}>{p.rotulo}{comReceita.has(p.id) ? "" : " (sem receita)"}</option>)}
                  {!fabricados.length && <option value="" disabled>Nenhum produto com &quot;asfalto&quot; no nome</option>}
                </select>
              </div>
              <div><label htmlFor="quantidade" className="label">Quantidade produzida</label><input id="quantidade" name="quantidade" required inputMode="decimal" className="input h-12 text-lg" /></div>
              <div><label htmlFor="data" className="label">Data</label><input id="data" name="data" type="date" defaultValue={hoje} className="input" /></div>
              <div><label htmlFor="lote" className="label">Lote <span className="font-normal text-graphite-muted">(opcional)</span></label><input id="lote" name="lote" className="input" /></div>
              <div className="sm:col-span-3"><label htmlFor="obs-prod" className="label">Observação</label><input id="obs-prod" name="observacao" className="input" /></div>
            </div>
          </ActionForm>
        </section>
      )}

      <section className="card flex flex-col gap-3">
        <h2 className="font-display font-bold text-lg">Receitas</h2>
        <p className="text-sm text-graphite">Diga uma vez quanto de cada insumo (CAP, agregado, aditivo, saco...) vai em cada unidade. Depois, a cada apontamento, o hub calcula o consumo sozinho.</p>
        <div className="grid lg:grid-cols-2 gap-4">
          {fabricados.map((p) => (
            <div key={p.id} className="rounded-xl border border-surface-line p-3">
              <h3 className="font-semibold mb-2">{p.rotulo}</h3>
              {editor ? <Receita produtoId={p.id} nome={p.rotulo} unidade={p.unidade} produtos={produtos} itens={receitas.find((r) => r.produtoId === p.id)?.itens ?? []} />
                : <ul className="text-sm">{(receitas.find((r) => r.produtoId === p.id)?.itens ?? []).map((i) => <li key={i.produtoId}>{produtos.find((x) => x.id === i.produtoId)?.rotulo}: {n(i.quantidade)}</li>)}</ul>}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="font-display font-bold text-lg mb-2">Últimas produções</h2>
        {!historico.length ? <p className="text-sm text-graphite-muted">Nada apontado ainda.</p> : (
          <ul className="divide-y divide-surface-line">
            {historico.map((h) => {
              const [rot, tom] = STATUS_OMIE[h.omieStatus] ?? [h.omieStatus, "gray"];
              const pr = nome(h.produtoId);
              return (
                <li key={h.id} className="py-3 flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{dia(h.data)} · {n(h.quantidade)} {pr?.unidade} de {pr?.descricao}</span>
                    {h.lote && <span className="text-sm text-graphite">lote {h.lote}</span>}
                    <Badge tone={tom}>{rot}</Badge>
                    {editor && h.omieStatus === "erro" && <form action={reenviarProducao}><input type="hidden" name="id" value={h.id} /><button className="btn-outline h-9 px-3 text-sm">Tentar de novo</button></form>}
                  </div>
                  {h.insumos.length > 0 && <p className="text-xs text-graphite">Consumo: {h.insumos.map((i) => `${i.descricao} ${n(i.quantidade)}`).join(" · ")}</p>}
                  {h.omieErro && <p className="text-xs text-[#A0261C]">{h.omieErro}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
