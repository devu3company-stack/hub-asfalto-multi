import Link from "next/link";
import { desc, inArray } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { abaixoDoMinimo } from "@/lib/compras";
import { PageHeader, Badge, Stat } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import { salvarMinimo } from "./actions";

export const dynamic = "force-dynamic";
const n = (v: number | null) => (v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const dia = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }) : "—");

export default async function Compras() {
  const user = await requireModule("compras");
  const editor = can(user.role, "compras", "edit");
  const R = schema.recebimentos, P = schema.comprasPedidos;
  const [pendentes, pedidos, baixos] = await Promise.all([
    db.query.recebimentos.findMany({ where: inArray(R.status, ["conferindo", "divergente"]), orderBy: desc(R.createdAt), limit: 20 }),
    db.query.comprasPedidos.findMany({ where: inArray(P.status, ["aberto", "no_omie", "parcial"]), orderBy: desc(P.createdAt), limit: 50 }),
    abaixoDoMinimo(),
  ]);
  const divergentes = pendentes.filter((r) => r.status === "divergente");
  const atrasados = pedidos.filter((p) => p.previsao && p.previsao.getTime() < Date.now() - 86400_000);

  return (
    <>
      <PageHeader title="Compras e recebimento" subtitle="Pedidos de compra, entrada de mercadoria, produção do asfalto e estoque mínimo. Tudo vai para o Omie." />
      <ComprasTabs atual="inicio" admin={can(user.role, "integracoes", "edit")} />

      {editor && (
        <div className="grid sm:grid-cols-3 gap-3">
          <Link href="/compras/recebimentos/novo" className="btn-primary h-16 text-base justify-center">📦 Receber mercadoria</Link>
          <Link href="/compras/producao" className="btn-outline h-16 text-base justify-center">🏭 Apontar produção</Link>
          <Link href="/compras/pedidos/novo" className="btn-outline h-16 text-base justify-center">🧾 Novo pedido de compra</Link>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Para conferir" value={String(pendentes.length - divergentes.length)} tone={pendentes.length ? "orange" : "default"} />
        <Stat label="Com divergência" value={String(divergentes.length)} tone={divergentes.length ? "red" : "default"} />
        <Stat label="Pedidos em aberto" value={String(pedidos.length)} hint={atrasados.length ? `${atrasados.length} atrasado(s)` : undefined} />
        <Stat label="Abaixo do mínimo" value={String(baixos.length)} tone={baixos.length ? "red" : "green"} />
      </div>

      {pendentes.length > 0 && (
        <section className="card flex flex-col gap-2">
          <h2 className="font-display font-bold text-lg">Recebimentos esperando você</h2>
          <ul className="divide-y divide-surface-line">
            {pendentes.map((r) => (
              <li key={r.id}>
                <Link href={`/compras/recebimentos/${r.id}`} className="flex flex-wrap items-center gap-2 py-3 min-h-[44px]">
                  <span className="font-semibold">{r.fornecedorNome ?? "Fornecedor não identificado"}</span>
                  <span className="text-sm text-graphite">{r.nfNumero ? `NF ${r.nfNumero}` : "sem nota"} · {dia(r.createdAt)}</span>
                  {r.status === "divergente" ? <Badge tone="red">Divergência</Badge> : <Badge tone="orange">Conferir</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-bold text-lg">Estoque baixo</h2>
          {baixos.length > 0 && editor && (
            <Link href={`/compras/pedidos/novo?produtos=${baixos.map((b) => `${b.id}:${b.sugestao}`).join(",")}`} className="btn-primary h-11">Fazer pedido com estes itens</Link>
          )}
        </div>
        <p className="text-sm text-graphite">Produtos no estoque mínimo ou abaixo, pelo saldo do Omie. Defina o mínimo de cada insumo e do asfalto em <Link href="/estoque" className="underline font-semibold text-brand-text">Estoque</Link> ou aqui embaixo. O aviso no WhatsApp sai uma vez por dia por produto.</p>
        {!baixos.length ? <p className="text-sm text-[#1E6B34]">Nada abaixo do mínimo agora. 👍</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-graphite"><th className="py-2 pr-3">Produto</th><th className="pr-3">Saldo</th><th className="pr-3">Mínimo</th><th className="pr-3">Sugestão</th></tr></thead>
              <tbody className="divide-y divide-surface-line">
                {baixos.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-3">{p.descricao}{p.codigo && <span className="text-graphite-muted"> · {p.codigo}</span>}</td>
                    <td className={`pr-3 font-semibold ${(p.estoque ?? 0) <= 0 ? "text-[#A0261C]" : ""}`}>{n(p.estoque)} {p.unidade}</td>
                    <td className="pr-3">
                      {editor ? (
                        <ActionForm action={salvarMinimo} label="Salvar" className="flex items-center gap-2">
                          <input type="hidden" name="produtoId" value={p.id} />
                          <input name="minimo" defaultValue={p.estoqueMinimo} inputMode="decimal" aria-label={`Mínimo de ${p.descricao}`} className="input w-24 h-10" />
                        </ActionForm>
                      ) : n(p.estoqueMinimo)}
                    </td>
                    <td className="pr-3">{n(p.sugestao)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pedidos.length > 0 && (
        <section className="card flex flex-col gap-2">
          <h2 className="font-display font-bold text-lg">Pedidos de compra em aberto</h2>
          <ul className="divide-y divide-surface-line">
            {pedidos.slice(0, 10).map((p) => (
              <li key={p.id}>
                <Link href={`/compras/pedidos/${p.id}`} className="flex flex-wrap items-center gap-2 py-3 min-h-[44px]">
                  <span className="font-semibold">{p.omieNumero ? `Pedido ${p.omieNumero}` : "Pedido (só no hub)"}</span>
                  <span className="text-sm text-graphite">previsão {dia(p.previsao)} · R$ {p.total.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                  {p.previsao && p.previsao.getTime() < Date.now() - 86400_000 && <Badge tone="red">Atrasado</Badge>}
                  {p.status === "parcial" && <Badge tone="yellow">Parcial</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
