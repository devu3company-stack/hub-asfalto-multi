import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { PageHeader, Badge } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import { STATUS_OMIE, STATUS_RECEB } from "../status";

export const dynamic = "force-dynamic";
const quando = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

export default async function Recebimentos({ searchParams }: { searchParams: { todos?: string } }) {
  const user = await requireModule("compras");
  const R = schema.recebimentos;
  const lista = await db.query.recebimentos.findMany({
    where: searchParams.todos ? undefined : inArray(R.status, ["conferindo", "divergente"]), orderBy: desc(R.createdAt), limit: 200,
  });
  return (
    <>
      <PageHeader title="Recebimento de mercadoria" subtitle="Conferência, divergências e liberação para o estoque.">
        {can(user.role, "compras", "edit") && <Link href="/compras/recebimentos/novo" className="btn-primary h-11">Receber mercadoria</Link>}
      </PageHeader>
      <ComprasTabs atual="recebimentos" admin={can(user.role, "integracoes", "edit")} />
      <div className="flex gap-2">
        <Link href="/compras/recebimentos" aria-current={!searchParams.todos ? "page" : undefined} className={`btn-outline h-11 ${!searchParams.todos ? "bg-brand-soft" : ""}`}>Pendentes</Link>
        <Link href="/compras/recebimentos?todos=1" aria-current={searchParams.todos ? "page" : undefined} className={`btn-outline h-11 ${searchParams.todos ? "bg-brand-soft" : ""}`}>Todos</Link>
      </div>
      <section className="card">
        {!lista.length ? <p className="text-sm text-graphite-muted">Nada pendente.</p> : (
          <ul className="divide-y divide-surface-line">
            {lista.map((r) => {
              const [rot, tom] = STATUS_RECEB[r.status] ?? [r.status, "gray"];
              const [rotO, tomO] = STATUS_OMIE[r.omieStatus] ?? [r.omieStatus, "gray"];
              return (
                <li key={r.id}>
                  <Link href={`/compras/recebimentos/${r.id}`} className="flex flex-wrap items-center gap-2 py-3 min-h-[44px]">
                    <span className="font-semibold">{r.fornecedorNome ?? "Fornecedor não identificado"}</span>
                    <span className="text-sm text-graphite">{r.nfNumero ? `NF ${r.nfNumero}` : "sem nota"} · {quando(r.createdAt)}{r.nfValor ? ` · R$ ${r.nfValor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : ""}</span>
                    <Badge tone={tom}>{rot}</Badge>
                    {r.status === "liberado" && <Badge tone={tomO}>{rotO}</Badge>}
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
