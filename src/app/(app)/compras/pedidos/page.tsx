import Link from "next/link";
import { desc, eq, inArray } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { PageHeader, Badge } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import { STATUS_PEDIDO } from "../status";

export const dynamic = "force-dynamic";
const dia = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

export default async function Pedidos({ searchParams }: { searchParams: { todos?: string } }) {
  const user = await requireModule("compras");
  const P = schema.comprasPedidos, F = schema.fornecedores;
  const lista = await db.select({ p: P, fornecedor: F.nome }).from(P).leftJoin(F, eq(F.id, P.fornecedorId))
    .where(searchParams.todos ? undefined : inArray(P.status, ["aberto", "no_omie", "parcial"])).orderBy(desc(P.createdAt)).limit(200);
  return (
    <>
      <PageHeader title="Pedidos de compra" subtitle="O que foi pedido aos fornecedores e o que já chegou.">
        {can(user.role, "compras", "edit") && <Link href="/compras/pedidos/novo" className="btn-primary h-11">Novo pedido</Link>}
      </PageHeader>
      <ComprasTabs atual="pedidos" admin={can(user.role, "integracoes", "edit")} />
      <div className="flex gap-2">
        <Link href="/compras/pedidos" aria-current={!searchParams.todos ? "page" : undefined} className={`btn-outline h-11 ${!searchParams.todos ? "bg-brand-soft" : ""}`}>Em aberto</Link>
        <Link href="/compras/pedidos?todos=1" aria-current={searchParams.todos ? "page" : undefined} className={`btn-outline h-11 ${searchParams.todos ? "bg-brand-soft" : ""}`}>Todos</Link>
      </div>
      <section className="card">
        {!lista.length ? <p className="text-sm text-graphite-muted">Nenhum pedido.</p> : (
          <ul className="divide-y divide-surface-line">
            {lista.map(({ p, fornecedor }) => {
              const [rot, tom] = STATUS_PEDIDO[p.status] ?? [p.status, "gray"];
              const atrasado = p.previsao && p.previsao.getTime() < Date.now() - 86400_000 && ["no_omie", "aberto", "parcial"].includes(p.status);
              return (
                <li key={p.id}>
                  <Link href={`/compras/pedidos/${p.id}`} className="flex flex-wrap items-center gap-2 py-3 min-h-[44px]">
                    <span className="font-semibold">{fornecedor ?? "Fornecedor"}</span>
                    <span className="text-sm text-graphite">{p.omieNumero ? `nº ${p.omieNumero} · ` : ""}{dia(p.createdAt)} · previsão {dia(p.previsao)} · R$ {p.total.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                    <Badge tone={tom}>{rot}</Badge>
                    {atrasado && <Badge tone="red">Atrasado</Badge>}
                    {p.omieErro && <Badge tone="red">Erro no Omie</Badge>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
