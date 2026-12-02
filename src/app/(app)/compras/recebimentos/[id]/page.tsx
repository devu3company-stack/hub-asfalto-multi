import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { lojaValida } from "@/lib/lojas";
import { PageHeader, Badge } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import Conferencia from "./Conferencia";
import { opcoesProdutos } from "../../opcoes";
import { STATUS_OMIE, STATUS_RECEB } from "../../status";
import { bloquearRecebimento, liberarRecebimento, tentarOmie } from "../../actions";

export const dynamic = "force-dynamic";
const quando = (d: Date | null) => (d ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const n = (v: number | null) => (v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export default async function Recebimento({ params }: { params: { id: string } }) {
  const user = await requireModule("compras");
  const editor = can(user.role, "compras", "edit");
  const r = await db.query.recebimentos.findFirst({ where: eq(schema.recebimentos.id, params.id) });
  if (!r) notFound();
  const [itens, produtos, pedido, usuarios] = await Promise.all([
    db.query.recebimentoItens.findMany({ where: eq(schema.recebimentoItens.recebimentoId, r.id), orderBy: asc(schema.recebimentoItens.seq) }),
    opcoesProdutos(lojaValida(r.loja)),
    r.pedidoId ? db.query.comprasPedidos.findFirst({ where: eq(schema.comprasPedidos.id, r.pedidoId) }) : null,
    db.query.users.findMany({ columns: { id: true, name: true } }),
  ]);
  const nome = (id: string | null) => usuarios.find((u) => u.id === id)?.name ?? "—";
  const [rot, tom] = STATUS_RECEB[r.status] ?? [r.status, "gray"];
  const [rotO, tomO] = STATUS_OMIE[r.omieStatus] ?? [r.omieStatus, "gray"];
  const fechado = r.status === "liberado" || r.status === "bloqueado";
  const divergencias = itens.filter((i) => i.qtdRecebida !== null && (Math.abs(i.qtdRecebida - i.qtdNota) > 1e-6 || i.qtdAvaria > 0));
  const conferido = itens.length > 0 && itens.every((i) => i.qtdRecebida !== null);

  return (
    <>
      <PageHeader title={r.fornecedorNome ?? "Recebimento"} subtitle={`${r.nfNumero ? `NF ${r.nfNumero}` : "Sem nota"}${r.nfEmissao ? ` · emitida ${quando(r.nfEmissao).slice(0, 10)}` : ""}${r.nfValor ? ` · R$ ${r.nfValor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : ""}`}>
        <Link href="/compras/recebimentos" className="btn-outline h-11">Voltar</Link>
      </PageHeader>
      <ComprasTabs atual="recebimentos" admin={can(user.role, "integracoes", "edit")} />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tom}>{rot}</Badge>
        {r.nfChave && <Badge tone={tomO}>{rotO}</Badge>}
        {pedido && <Link href={`/compras/pedidos/${pedido.id}`} className="text-sm underline text-brand-text font-semibold">Pedido de compra{pedido.omieNumero ? ` nº ${pedido.omieNumero}` : ""}</Link>}
        {!r.fornecedorId && r.fornecedorDoc && <span className="text-sm text-[#7A5A00]">Fornecedor (CNPJ {r.fornecedorDoc}) não está na lista: atualize os fornecedores do Omie.</span>}
      </div>

      {r.omieStatus === "erro" && r.omieErro && <p role="alert" className="card text-sm bg-[#FBEAEA] text-[#A0261C]">O Omie não concluiu a nota: {r.omieErro}</p>}

      {fechado ? (
        <section className="card overflow-x-auto">
          <h2 className="font-display font-bold text-lg mb-2">Conferência</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-graphite"><th className="py-2 pr-3">Item</th><th className="pr-3">Nota</th><th className="pr-3">Chegou</th><th className="pr-3">Avaria</th><th>Obs.</th></tr></thead>
            <tbody className="divide-y divide-surface-line">
              {itens.map((i) => (
                <tr key={i.id} className={divergencias.includes(i) ? "text-[#A0261C]" : ""}>
                  <td className="py-2 pr-3">{i.descricao}</td><td className="pr-3">{n(i.qtdNota)} {i.unidade}</td><td className="pr-3">{n(i.qtdRecebida)}</td><td className="pr-3">{i.qtdAvaria ? n(i.qtdAvaria) : "—"}</td><td>{i.observacao ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : editor ? (
        <section className="card"><Conferencia id={r.id} itens={itens} produtos={produtos} observacao={r.observacao} bloqueado={false} /></section>
      ) : null}

      {r.fotos.length > 0 && (
        <section className="card">
          <h2 className="font-display font-bold text-lg mb-2">Fotos</h2>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {r.fotos.map((f) => <a key={f} href={`/api/compras/arquivo/${f}`} target="_blank" rel="noopener"><img src={`/api/compras/arquivo/${f}`} alt="Foto do recebimento" className="w-full aspect-square object-cover rounded-lg border border-surface-line" /></a>)}
          </div>
          {r.lat && r.lng && <a href={`https://www.google.com/maps?q=${r.lat},${r.lng}`} target="_blank" rel="noopener" className="text-sm underline text-brand-text mt-2 inline-block">Ver onde foi conferido</a>}
        </section>
      )}

      {editor && !fechado && (
        <section className="card flex flex-col gap-3 border-l-4 border-l-brand">
          <h2 className="font-display font-bold text-lg">Liberar ou bloquear</h2>
          {!conferido ? <p className="text-sm text-graphite">Confira e salve todos os itens para liberar.</p> : (
            <ActionForm action={liberarRecebimento} label="Liberar entrada no estoque" busy="Liberando...">
              <input type="hidden" name="id" value={r.id} />
              {divergencias.length > 0 && (
                <label className="flex items-start gap-2 text-sm min-h-[44px]">
                  <input type="checkbox" name="aceitar" value="sim" required className="w-5 h-5 mt-0.5 accent-[#E87722]" />
                  <span>Há <strong>{divergencias.length}</strong> item(ns) com divergência. Aceito e libero assim mesmo (o fornecedor será cobrado à parte).</span>
                </label>
              )}
              <p className="text-xs text-graphite-muted">{r.nfChave ? "Ao liberar, o hub conclui a nota no Omie: a mercadoria entra no estoque e o contas a pagar é lançado." : "Sem nota: a liberação fica só no hub. Quando a nota chegar, faça o recebimento dela pelo XML."}</p>
            </ActionForm>
          )}
          <details>
            <summary className="text-sm font-semibold text-[#A0261C] cursor-pointer min-h-[44px] flex items-center">Bloquear (não aceitar a mercadoria)</summary>
            <ActionForm action={bloquearRecebimento} label="Bloquear recebimento" busy="Bloqueando...">
              <input type="hidden" name="id" value={r.id} />
              <div><label htmlFor="motivo" className="label">Motivo</label><input id="motivo" name="motivo" required className="input" placeholder="Ex.: carga toda molhada, devolvida ao motorista" /></div>
            </ActionForm>
          </details>
        </section>
      )}

      {editor && r.status === "liberado" && r.nfChave && r.omieStatus !== "concluido" && (
        <section className="card"><ActionForm action={tentarOmie} label="Concluir a nota no Omie de novo" busy="Enviando..."><input type="hidden" name="id" value={r.id} /></ActionForm></section>
      )}

      <section className="card text-sm text-graphite flex flex-col gap-1">
        <p>Aberto em {quando(r.createdAt)} por {nome(r.criadoPor)}</p>
        {r.conferidoEm && <p>Conferido em {quando(r.conferidoEm)} por {nome(r.conferidoPor)}</p>}
        {r.liberadoEm && <p>{r.status === "bloqueado" ? "Bloqueado" : "Liberado"} em {quando(r.liberadoEm)} por {nome(r.liberadoPor)}</p>}
        {r.observacao && <p className="whitespace-pre-line">Obs.: {r.observacao}</p>}
        {r.nfChave && <p className="font-mono text-xs break-all">Chave: {r.nfChave}</p>}
        {r.xml && <a href={`/api/compras/arquivo/${r.xml}`} className="underline text-brand-text">Baixar XML</a>}
      </section>
    </>
  );
}
