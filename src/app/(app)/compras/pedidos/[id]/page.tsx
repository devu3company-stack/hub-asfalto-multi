import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { PageHeader, Badge } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import { STATUS_PEDIDO } from "../../status";
import { cancelarPedido, pedidoAoOmie } from "../../actions";

export const dynamic = "force-dynamic";
const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const dia = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

export default async function Pedido({ params, searchParams }: { params: { id: string }; searchParams: { aviso?: string } }) {
  const user = await requireModule("compras");
  const editor = can(user.role, "compras", "edit");
  const p = await db.query.comprasPedidos.findFirst({ where: eq(schema.comprasPedidos.id, params.id) });
  if (!p) notFound();
  const [forn, itens, recs] = await Promise.all([
    p.fornecedorId ? db.query.fornecedores.findFirst({ where: eq(schema.fornecedores.id, p.fornecedorId) }) : null,
    db.query.comprasItens.findMany({ where: eq(schema.comprasItens.pedidoId, p.id), orderBy: asc(schema.comprasItens.descricao) }),
    db.query.recebimentos.findMany({ where: eq(schema.recebimentos.pedidoId, p.id), orderBy: desc(schema.recebimentos.createdAt) }),
  ]);
  const [rot, tom] = STATUS_PEDIDO[p.status] ?? [p.status, "gray"];
  return (
    <>
      <PageHeader title={`Pedido de compra${p.omieNumero ? ` nº ${p.omieNumero}` : ""}`} subtitle={`${forn?.nome ?? "Fornecedor"} · criado em ${dia(p.createdAt)} · previsão ${dia(p.previsao)}`}>
        <Link href="/compras/pedidos" className="btn-outline h-11">Voltar</Link>
      </PageHeader>
      <ComprasTabs atual="pedidos" admin={can(user.role, "integracoes", "edit")} />
      <div className="flex flex-wrap items-center gap-2"><Badge tone={tom}>{rot}</Badge>{forn?.telefone && <span className="text-sm text-graphite">Fornecedor: {forn.telefone}</span>}</div>
      {(searchParams.aviso || p.omieErro) && (
        <p role="alert" className="card text-sm bg-[#FBEAEA] text-[#A0261C]">O pedido foi salvo no hub, mas o Omie não aceitou: {p.omieErro ?? searchParams.aviso}</p>
      )}
      <section className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-graphite"><th className="py-2 pr-3">Item</th><th className="pr-3">Pedido</th><th className="pr-3">Recebido</th><th className="pr-3">Preço</th><th>Total</th></tr></thead>
          <tbody className="divide-y divide-surface-line">
            {itens.map((i) => (
              <tr key={i.id}>
                <td className="py-2 pr-3">{i.descricao}{!i.produtoId && <span className="block text-xs text-[#7A5A00]">fora do cadastro do Omie</span>}</td>
                <td className="pr-3">{n(i.quantidade)} {i.unidade}</td>
                <td className={`pr-3 ${i.recebido >= i.quantidade ? "text-[#1E6B34] font-semibold" : ""}`}>{n(i.recebido)}</td>
                <td className="pr-3">R$ {i.valorUnit.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
                <td>R$ {(i.quantidade * i.valorUnit).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={4} className="pt-3 text-right font-semibold pr-3">Total</td><td className="pt-3 font-semibold">R$ {p.total.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td></tr></tfoot>
        </table>
        {p.observacao && <p className="text-sm text-graphite mt-3">Obs.: {p.observacao}</p>}
      </section>
      {editor && p.status !== "cancelado" && (
        <div className="flex flex-wrap gap-3">
          {!p.omieId && <ActionForm action={pedidoAoOmie} label={p.omieErro ? "Tentar de novo no Omie" : "Criar no Omie"} busy="Enviando..."><input type="hidden" name="id" value={p.id} /></ActionForm>}
          {p.status !== "recebido" && <Link href={`/compras/recebimentos/novo?pedido=${p.id}`} className="btn-primary h-11">Receber este pedido</Link>}
          {p.status !== "recebido" && <form action={cancelarPedido}><input type="hidden" name="id" value={p.id} /><button className="btn-outline h-11 text-[#A0261C]">Cancelar no hub</button></form>}
        </div>
      )}
      {p.omieId && p.status === "cancelado" && <p className="text-sm text-graphite">Cancelado só no hub: encerre também no Omie (Compras › Pedido de compra).</p>}
      {recs.length > 0 && (
        <section className="card">
          <h2 className="font-display font-bold text-lg mb-2">Recebimentos deste pedido</h2>
          <ul className="divide-y divide-surface-line">{recs.map((r) => <li key={r.id}><Link href={`/compras/recebimentos/${r.id}`} className="block py-3 min-h-[44px]">{r.nfNumero ? `NF ${r.nfNumero}` : "Sem nota"} · {dia(r.createdAt)} · {r.status}</Link></li>)}</ul>
        </section>
      )}
    </>
  );
}
