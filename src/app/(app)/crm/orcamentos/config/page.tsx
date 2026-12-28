import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import ActionForm from "@/components/ActionForm";
import { configOrcamento, configsOrcamento } from "@/lib/orcamentos";
import { estadoVendas } from "@/lib/omie-vendas";
import { faixasTexto, precosTexto, regrasTexto } from "@/lib/orcamentos/config";
import { estadoSincronizacao } from "@/lib/omie-clientes";
import { LOJAS, lojaValida, nomeLoja } from "@/lib/lojas";
import { listarContas } from "@/lib/email/contas";
import { semMedidas } from "@/lib/produtos";
import { cepOrigemPadrao } from "@/lib/frete";
import { getSetting } from "@/lib/settings";
import { getConfig } from "@/lib/integrations/store";
import { atualizarClientesOmie, copiarProdutos, salvarConfig } from "../actions";
import ProdutosAgente from "./ProdutosAgente";

export const dynamic = "force-dynamic";

export default async function ConfigOrcamento({ searchParams }: { searchParams: { loja?: string } }) {
  await requireModule("integracoes", "edit");
  const loja = lojaValida(searchParams.loja);
  const c = await configOrcamento(loja);
  const outras = (await configsOrcamento()).filter((x) => x.loja !== loja);
  const P = schema.produtos;
  const [produtos, contas, cep, ia, sinc, conexoes, conta] = await Promise.all([
    db.select().from(P).where(and(eq(P.ativo, true), eq(P.loja, c.loja))).orderBy(asc(P.descricao)),
    listarContas(true),
    cepOrigemPadrao(c.loja),
    getSetting("ia.provedor").then((p) => (p ? getConfig(p) : null)),
    estadoSincronizacao(c.loja),
    db.select().from(schema.waConexoes).orderBy(asc(schema.waConexoes.nome)),
    getSetting(`pedidos.${loja}.contaCorrente`),
  ]);
  const vendas = await estadoVendas(loja);
  const deOutra = (id: string) => outras.find((o) => o.conexoes.includes(id));
  return (
    <>
      <PageHeader title="Agente de orçamento" subtitle="O que o agente pode orçar e como o orçamento sai para o cliente.">
        <Link href="/crm/orcamentos" className="btn-outline">Voltar aos orçamentos</Link>
      </PageHeader>
      <nav className="flex flex-wrap gap-2" aria-label="Loja">
        {LOJAS.map((l) => (
          <Link key={l.id} href={`/crm/orcamentos/config?loja=${l.id}`} aria-current={l.id === loja ? "page" : undefined}
            className={l.id === loja ? "btn-primary" : "btn-outline"}>{l.nome}</Link>
        ))}
      </nav>
      <p className="text-sm text-graphite">Cada loja tem o seu agente: produtos, preços, Omie e os números do WhatsApp em que ele responde. Você está configurando a <strong>{nomeLoja(loja)}</strong>.</p>
      {!cep && !c.cepOrigem && <p className="card text-sm bg-[#FFF8E6]">Falta o CEP de onde saem as mercadorias (Fretes). Sem ele o frete não é calculado e o orçamento vai para aprovação.</p>}
      {!ia && <p className="card text-sm bg-[#FFF8E6]">Nenhuma IA escolhida no WhatsApp. O agente funciona com regras simples, mas entende muito melhor com a IA ligada (WhatsApp › Configurações).</p>}
      <section className="card">
        <ActionForm action={salvarConfig} label="Salvar">
          <input type="hidden" name="loja" value={loja} />
          <label className="flex items-center gap-2 text-sm min-h-[44px] font-semibold">
            <input type="checkbox" name="ligado" value="sim" defaultChecked={c.ligado} className="w-5 h-5 accent-[#E87722]" />
            Ligar o agente de orçamento nos números do WhatsApp com IA ligada
          </label>
          <fieldset className="flex flex-col gap-1">
            <legend className="label">Quando o orçamento fica pronto</legend>
            <label className="flex items-start gap-2 text-sm min-h-[44px]"><input type="radio" name="modo" value="aprovar" defaultChecked={c.modo === "aprovar"} className="w-5 h-5 mt-0.5 accent-[#E87722]" />
              <span><strong>O vendedor confere e envia.</strong> Recomendado no começo, até conferirem os preços e o frete.</span></label>
            <label className="flex items-start gap-2 text-sm min-h-[44px]"><input type="radio" name="modo" value="automatico" defaultChecked={c.modo === "automatico"} className="w-5 h-5 mt-0.5 accent-[#E87722]" />
              <span><strong>Envia sozinho</strong> quando está tudo certo. Vai para o vendedor só se faltar preço, estoque ou frete, ou passar do limite abaixo.</span></label>
          </fieldset>
          <fieldset className="flex flex-col gap-1">
            <legend className="label">Números do WhatsApp em que o agente da {nomeLoja(loja)} responde</legend>
            {conexoes.map((x) => {
              const outra = deOutra(x.id);
              return (
                <label key={x.id} className="flex items-center gap-2 text-sm min-h-[44px]">
                  <input type="checkbox" name="conexao" value={x.id} defaultChecked={c.conexoes.includes(x.id)} className="w-5 h-5 accent-[#E87722]" />
                  <span>{x.nome}{x.numero ? ` (${x.numero})` : ""}{!x.iaLigada ? " · IA desligada neste número" : ""}{outra ? ` · hoje com a ${nomeLoja(outra.loja)}` : ""}</span>
                </label>
              );
            })}
            <p className="text-xs text-graphite-muted">Sem nenhum marcado, o agente desta loja responde nos números que nenhuma outra loja escolheu. Marcar aqui tira o número da outra loja.</p>
          </fieldset>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label htmlFor="validadeDias" className="label">Validade (dias)</label><input id="validadeDias" name="validadeDias" defaultValue={c.validadeDias} inputMode="numeric" className="input" /></div>
            <div><label htmlFor="limite" className="label">Acima de (R$) vai para aprovação</label><input id="limite" name="limite" defaultValue={c.limiteSemAprovacao || ""} inputMode="decimal" className="input" placeholder="0 = sem limite" /></div>
          </div>
          <h2 className="font-display font-bold text-lg mt-2">Produtos que o agente orça</h2>
          <p className="text-sm text-graphite">O preço vem do cadastro (Omie) e o estoque também. Mudou o preço no Omie, o orçamento acompanha na próxima atualização.</p>
          <ProdutosAgente
            produtos={produtos.map((p) => ({ id: p.id, codigo: p.codigo, descricao: p.descricao, unidade: p.unidade, valorUnit: p.valorUnit, estoque: p.estoque, semMedidas: semMedidas(p) }))}
            iniciais={c.produtos.map((p) => ({ produtoId: p.produtoId, rendimentoM2: p.rendimentoM2, faixas: faixasTexto(p.faixas), estoqueFixo: p.estoqueFixo ?? null, precos: precosTexto(p.precos) }))}
          />
          <div className="max-w-xs">
            <label htmlFor="cepOrigem" className="label">CEP de saída dos produtos do agente</label>
            <input id="cepOrigem" name="cepOrigem" defaultValue={c.cepOrigem ?? ""} inputMode="numeric" className="input" placeholder={cep ? `Vazio = ${cep} (Fretes)` : "Ex.: 13800-000"} />
            <p className="text-xs text-graphite-muted mt-1">De onde sai a carga para o cálculo do frete (ex.: a usina).</p>
          </div>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="freteSemCotacao" value="combinar" defaultChecked={c.freteSemCotacao === "combinar"} className="w-5 h-5 accent-[#E87722]" />Se nenhuma transportadora atender o CEP, mandar o orçamento com &quot;frete a combinar&quot; (sem isso, vai para aprovação)</label>
          <h2 className="font-display font-bold text-lg mt-2">Omie da {nomeLoja(loja)}</h2>
          <label className="flex items-start gap-2 text-sm min-h-[44px]"><input type="checkbox" name="lancarOmie" value="sim" defaultChecked={c.lancarOmie} className="w-5 h-5 mt-0.5 accent-[#E87722]" />
            <span>Lançar cada orçamento no Omie como <strong>Orçamento de Venda</strong> e usar o número do Omie no PDF e na mensagem. Usa a conta corrente e a categoria de Pedidos › Configuração{conta ? "" : <strong> (ainda não escolhidas para esta loja)</strong>}. Se o Omie recusar, o orçamento vai para aprovação com o motivo.</span></label>
          <div><label htmlFor="prazoEntrega" className="label">Prazo de entrega que o agente pode informar</label>
            <input id="prazoEntrega" name="prazoEntrega" defaultValue={c.prazoEntrega} className="input" placeholder="Ex.: 2 a 5 dias úteis depois da confirmação do pedido" />
            <p className="text-xs text-graphite-muted mt-1">Vale quando a transportadora não dá o prazo. Em branco, o agente diz que o vendedor confirma. Sem transportadora, o PDF traz um frete aproximado pelo histórico de fretes (mesma cidade ou UF, peso parecido), fora do total.</p></div>
          <h2 className="font-display font-bold text-lg mt-2">Preço praticado</h2>
          <label className="flex items-start gap-2 text-sm min-h-[44px]"><input type="checkbox" name="ph_usar" value="sim" defaultChecked={c.precoHistorico.usar} className="w-5 h-5 mt-0.5 accent-[#E87722]" />
            <span>Orçar perto do preço que a loja já pratica no Omie: o último preço deste cliente para o produto ou, se ele nunca comprou, a mediana dos pedidos com volume parecido dos últimos 6 meses. O motivo do preço fica no CRM (o cliente não vê).</span></label>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label htmlFor="ph_var" className="label">Variação máxima sobre a tabela (%)</label><input id="ph_var" name="ph_var" defaultValue={c.precoHistorico.variacaoPct} inputMode="decimal" className="input" /></div>
            <p className="text-xs text-graphite-muted self-end">{vendas ? `Histórico: ${vendas.linhas} itens do Omie, atualizado em ${new Date(vendas.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}${vendas.erro ? ` (erro: ${vendas.erro})` : ""}.` : "O histórico do Omie é copiado 1x por dia; a primeira cópia leva alguns minutos."}</p>
          </div>
          <h2 className="font-display font-bold text-lg mt-2">Acompanhamento depois do envio</h2>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="fu_ligado" value="sim" defaultChecked={c.followup.ligado} className="w-5 h-5 accent-[#E87722]" />Se o cliente não responder, perguntar no WhatsApp se recebeu o orçamento e se ficou alguma dúvida</label>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label htmlFor="fu_horas" className="label">A cada (horas)</label><input id="fu_horas" name="fu_horas" defaultValue={c.followup.horas} inputMode="decimal" className="input" /></div>
            <div><label htmlFor="fu_max" className="label">No máximo (mensagens)</label><input id="fu_max" name="fu_max" defaultValue={c.followup.max} inputMode="numeric" className="input" /></div>
          </div>
          <p className="text-xs text-graphite-muted">Só das 8h às 20h. Para quando o cliente responde, quando uma pessoa assume a conversa ou quando o orçamento é marcado como aceito ou recusado.</p>
          <h2 className="font-display font-bold text-lg mt-2">Quem já é cliente no Omie</h2>
          <p className="text-sm text-graphite">O agente procura a pessoa no cadastro de clientes do Omie pelo telefone do WhatsApp, pelo e-mail ou pelo CPF/CNPJ. Se achar, usa os dados do cadastro e não pergunta de novo.</p>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="cli_usar" value="sim" defaultChecked={c.clientes.usar} className="w-5 h-5 accent-[#E87722]" />Procurar no Omie se já é cliente</label>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="cli_cadastrar" value="sim" defaultChecked={c.clientes.cadastrar} className="w-5 h-5 accent-[#E87722]" />Cadastrar no Omie quem ainda não é cliente, antes de montar o orçamento (o agente pede o CPF/CNPJ)</label>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label htmlFor="cli_desconto" className="label">Desconto para quem já é cliente (%)</label>
              <input id="cli_desconto" name="cli_desconto" defaultValue={c.clientes.descontoPct || ""} inputMode="decimal" className="input" placeholder="0 = sem desconto" />
              <p className="text-xs text-graphite-muted mt-1">Vale quando o cliente não tem nenhuma etiqueta das regras ao lado. Se o desconto por quantidade for maior, vale o maior.</p></div>
            <div><label htmlFor="cli_regras" className="label">Condição por etiqueta do cliente no Omie</label>
              <input id="cli_regras" name="cli_regras" defaultValue={regrasTexto(c.clientes.regras)} className="input" placeholder="Revenda:5, Construtora:3:123456" />
              <p className="text-xs text-graphite-muted mt-1">etiqueta:desconto % e, se quiser, :código da tabela de preço do Omie. Ex.: &quot;Revenda:0:123456&quot; usa só a tabela.</p></div>
          </div>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="cli_vendedor" value="sim" defaultChecked={c.clientes.vendedorDoCliente} className="w-5 h-5 accent-[#E87722]" />Passar o orçamento para o vendedor do cliente no Omie (precisa ter usuário no hub com o mesmo e-mail)</label>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="cli_atraso" value="sim" defaultChecked={c.clientes.checarAtraso} className="w-5 h-5 accent-[#E87722]" />Conferir títulos em atraso: se tiver, o orçamento vai para aprovação com o aviso</label>
          <h2 className="font-display font-bold text-lg mt-2">O que vai no orçamento</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label htmlFor="pagamento" className="label">Condições de pagamento</label><textarea id="pagamento" name="pagamento" rows={2} defaultValue={c.pagamento} className="input h-auto py-2" /></div>
            <div><label htmlFor="prazo" className="label">Prazo de entrega</label><textarea id="prazo" name="prazo" rows={2} defaultValue={c.prazo} className="input h-auto py-2" /></div>
            <div><label htmlFor="retirada" className="label">Endereço para retirada <span className="font-normal text-graphite-muted">(vazio = só entrega)</span></label><textarea id="retirada" name="retirada" rows={2} defaultValue={c.retirada} className="input h-auto py-2" /></div>
            <div><label htmlFor="observacoes" className="label">Observações (impostos, frete etc.)</label><textarea id="observacoes" name="observacoes" rows={2} defaultValue={c.observacoes} className="input h-auto py-2" /></div>
          </div>
          <div><label htmlFor="contaEmail" className="label">E-mail que envia o orçamento</label>
            <select id="contaEmail" name="contaEmail" defaultValue={c.contaEmail ?? ""} className="input">
              <option value="">Servidor de e-mail da loja (Integrações)</option>
              {contas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select></div>
        </ActionForm>
      </section>
      <section className="card flex flex-col gap-2">
        <h2 className="font-display font-bold text-lg">Cópia dos clientes do Omie</h2>
        <p className="text-sm text-graphite">
          {sinc.em ? `${sinc.total ?? 0} clientes do Omie da ${nomeLoja(sinc.destino)}, atualizados em ${new Date(sinc.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.` : `Ainda não copiados do Omie da ${nomeLoja(sinc.destino)}.`}
          {" "}O hub atualiza sozinho a cada 6 horas.
        </p>
        <ActionForm action={atualizarClientesOmie} label="Atualizar agora"><input type="hidden" name="loja" value={loja} /></ActionForm>
      </section>
      {outras.some((o) => o.produtos.length) && (
        <section className="card flex flex-col gap-2">
          <h2 className="font-display font-bold text-lg">Copiar produtos de outra loja</h2>
          <p className="text-sm text-graphite">Traz os produtos do agente de outra loja com as tabelas de preço, o estoque e o rendimento, achando o mesmo produto no cadastro da {nomeLoja(loja)} pelo código ou pela descrição.</p>
          {outras.filter((o) => o.produtos.length).map((o) => (
            <ActionForm key={o.loja} action={copiarProdutos} label={`Copiar da ${nomeLoja(o.loja)} (${o.produtos.length})`} busy="Copiando...">
              <input type="hidden" name="loja" value={loja} /><input type="hidden" name="de" value={o.loja} />
            </ActionForm>
          ))}
        </section>
      )}
      <section className="card text-sm text-graphite flex flex-col gap-1">
        <h2 className="font-display font-bold text-lg text-graphite">Como o agente conversa</h2>
        <p>Quando o cliente pede preço ou orçamento num número com IA ligada, o agente pergunta só o que falta, uma coisa por vez: produto, quantidade (ou área em m²), entrega ou retirada, CEP, nome com CPF/CNPJ e se quer por e-mail.</p>
        <p>A IA só entende as respostas. Preço, desconto, estoque e frete são calculados pelo hub. Se o cliente pedir uma pessoa ou desconto especial, o agente passa para o vendedor e para de responder nessa conversa.</p>
        <p>A automação &quot;Pedido de preço / orçamento&quot; fica de lado enquanto o agente estiver ligado.</p>
      </section>
    </>
  );
}
