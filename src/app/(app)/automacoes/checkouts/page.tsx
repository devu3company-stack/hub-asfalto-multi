import Link from "next/link";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getConfig } from "@/lib/integrations/store";
import { lerAutomacao } from "@/lib/email/automacoes";
import { inicioDeHojeSP } from "@/lib/carrinhos-dados";
import { resumoGatilho } from "@/lib/automacoes/definicoes";
import { chaveLoja, LOJAS, lojaValida, temShopify } from "@/lib/lojas";
import { PageHeader, Badge } from "@/components/ui";
import ActionForm from "@/components/ActionForm";
import LojaTabs from "@/components/LojaTabs";
import { puxar } from "./actions";

export const dynamic = "force-dynamic";

const hora = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const ENVIO: Record<string, string> = { fila: "na fila", enviado: "enviado", erro: "com erro", cancelado: "cancelado" };

export default async function Checkouts({ searchParams }: { searchParams: { loja?: string } }) {
  await requireModule("automacoes", "edit");
  const loja = lojaValida(searchParams.loja ?? LOJAS.find((l) => l.shopify)?.id);
  const K = schema.carrinhos, W = schema.webhookEvents, A = schema.automacoes, X = schema.automacaoExecucoes, E = schema.emailEnvios;
  const [shopify, email, ultimoAviso, regras, lista] = await Promise.all([
    getConfig(chaveLoja("shopify", loja)),
    lerAutomacao("carrinho", loja),
    db.query.webhookEvents.findFirst({ where: and(eq(W.provider, chaveLoja("shopify", loja)), sql`${W.payload}->>'topic' like 'checkouts/%'`), orderBy: desc(W.createdAt), columns: { createdAt: true } }),
    db.query.automacoes.findMany({ where: eq(A.gatilho, "carrinho.abandonado") }),
    db.query.carrinhos.findMany({ where: and(eq(K.loja, loja), gte(K.updatedAt, inicioDeHojeSP())), orderBy: desc(K.updatedAt), limit: 200 }),
  ]);
  const daLoja = regras.filter((r) => !r.gatilhoConfig.loja || r.gatilhoConfig.loja === loja);
  const ligadas = daLoja.filter((r) => r.ativa);
  const ids = lista.map((c) => c.id);
  const [execs, envios] = ids.length ? await Promise.all([
    daLoja.length ? db.query.automacaoExecucoes.findMany({ where: and(inArray(X.chave, ids), inArray(X.automacaoId, daLoja.map((r) => r.id))) }) : Promise.resolve([]),
    db.select({ ref: E.referencia, status: E.status }).from(E).where(inArray(E.referencia, ids.map((i) => `checkout:${i}`))),
  ]) : [[], []];
  const nomeRegra = new Map(daLoja.map((r) => [r.id, r.nome]));

  return (
    <>
      <PageHeader title="Checkouts abandonados" subtitle="Quem começou a compra hoje e não finalizou, e o que as automações fizeram com cada um.">
        <div className="flex flex-wrap items-center gap-2"><LojaTabs atual={loja} path="/automacoes/checkouts" /><Link href="/automacoes" className="btn-outline">Automações</Link></div>
      </PageHeader>

      <section className="card flex flex-col gap-2 text-sm">
        <h2 className="font-display font-bold text-lg">Por que pode não ter rodado</h2>
        <p className="flex flex-wrap items-center gap-2"><Badge tone={shopify ? "green" : "red"}>{shopify ? "OK" : "Atenção"}</Badge>{shopify ? "Shopify conectada." : !temShopify(loja) ? "Esta loja não vende pela Shopify (só landing page e site)." : <>Shopify desta loja não conectada em <Link href="/integracoes" className="underline font-semibold">Integrações</Link>.</>}</p>
        <p className="flex flex-wrap items-center gap-2"><Badge tone={ultimoAviso ? "green" : "red"}>{ultimoAviso ? "OK" : "Atenção"}</Badge>
          {ultimoAviso ? `Último aviso de checkout recebido da Shopify: ${hora(ultimoAviso.createdAt)}.` : <>A Shopify nunca avisou o hub de um checkout. Crie os webhooks em <Link href={`/pedidos?loja=${loja}`} className="underline font-semibold">Pedidos</Link> e confira o segredo em Integrações.</>}</p>
        <p className="flex flex-wrap items-center gap-2"><Badge tone={email.ativo ? "green" : "gray"}>{email.ativo ? "Ligada" : "Desligada"}</Badge>
          <Link href={`/email/automacoes?loja=${loja}`} className="underline font-semibold">E-mail de checkout abandonado</Link></p>
        {!daLoja.length && <p className="flex flex-wrap items-center gap-2"><Badge tone="gray">Sem regra</Badge>Para o WhatsApp, use o modelo &quot;Checkout abandonado no WhatsApp&quot; em <Link href="/automacoes" className="underline font-semibold">Automações</Link>.</p>}
        {daLoja.map((r) => (
          <p key={r.id} className="flex flex-wrap items-center gap-2"><Badge tone={r.ativa ? "green" : "gray"}>{r.ativa ? "Ligada" : "Desligada"}</Badge>
            <Link href={`/automacoes/${r.id}`} className="underline font-semibold">{r.nome}</Link><span className="text-graphite">{resumoGatilho(r.gatilho, r.gatilhoConfig)}</span>
            {!r.envio?.conexao && r.passos.some((p) => p.tipo === "whatsapp") && <span className="text-[#7A5A00]">Sem número escolhido: o WhatsApp só sai se o número usado estiver com &quot;IA e automações&quot; ligadas.</span>}</p>
        ))}
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-display font-bold text-lg">Puxar os abandonados de hoje</h2>
        <p className="text-sm text-graphite">
          Busca direto na Shopify. Quem passou por uma automação sem receber nada volta para a fila; quem já recebeu não recebe de novo.
          {email.ativo || ligadas.length ? " As automações ligadas começam em até 5 minutos, respeitando o prazo de cada uma (o WhatsApp só entre 8h e 20h)." : " Nenhuma automação está ligada: nada será enviado até você ligar uma."}
        </p>
        <ActionForm key={loja} action={puxar} label="Puxar abandonados de hoje" busy="Buscando na Shopify...">
          <input type="hidden" name="loja" value={loja} />
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="ciente" value="1" required className="w-5 h-5 accent-[#E87722]" />
            Entendi que, com automações ligadas, estes clientes vão receber as mensagens.</label>
        </ActionForm>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-display font-bold text-lg">De hoje ({lista.length})</h2>
        {!lista.length && <p className="text-sm text-graphite-muted">Nenhum checkout de hoje no hub.</p>}
        <ul className="flex flex-col gap-2">
          {lista.map((c) => {
            const doEmail = envios.filter((e) => e.ref === `checkout:${c.id}`);
            const doRegra = execs.filter((e) => e.chave === c.id);
            return (
              <li key={c.id} className="rounded-xl border border-surface-line p-3 text-sm flex flex-col gap-1">
                <p className="flex flex-wrap items-center gap-2">
                  <strong>{c.nome ?? c.email ?? c.telefone ?? "Sem nome"}</strong><span>{reais(c.valor)}</span><span className="text-graphite">{hora(c.updatedAt)}</span>
                  {c.recuperado && <Badge tone="green">Comprou</Badge>}
                  {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center min-h-[44px] text-brand-text font-semibold">Abrir carrinho</a>}
                </p>
                <p className="text-graphite break-all">{[c.telefone, c.email].filter(Boolean).join(" · ") || "Sem contato"}</p>
                <p>E-mail: {doEmail.length ? doEmail.map((e) => ENVIO[e.status] ?? e.status).join(", ") : !c.email ? "sem e-mail" : !c.url ? "sem link do carrinho" : c.automacaoIniciada ? "não enviado (contato descadastrado ou sem permissão)" : "ainda não entrou"}</p>
                {doRegra.map((e) => <p key={e.id}>{nomeRegra.get(e.automacaoId)}: {e.log[e.log.length - 1]?.texto ?? "na fila"}</p>)}
                {!doRegra.length && !!ligadas.length && !c.recuperado && <p>WhatsApp: {c.telefone ? "ainda não entrou na regra" : "sem telefone"}</p>}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
