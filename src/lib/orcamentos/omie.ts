import "server-only";
import type { DadosOrcamento, ItemOrcamento } from "@/db/schema";
import { db, schema } from "../db";
import { inArray } from "drizzle-orm";
import { call } from "../integrations/omie";
import { omieDaLoja } from "../lojas-server";
import { completarEnderecoOmie } from "../omie-clientes";
import { getSetting } from "../settings";
import { nomeLoja, type LojaId } from "../lojas";

/*
 * Lança o orçamento do agente no Omie da loja como Orçamento de Venda (IncluirPedido com etapa "00").
 * Usa a mesma conta corrente e categoria de Pedidos › Configuração. Recalculou depois de lançado: altera o mesmo orçamento.
 */

const hojeMais = (dias: number) => new Date(Date.now() + dias * 86400_000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export async function lancarOrcamentoOmie(o: { id: string; numero: number; loja: LojaId; canal: string; dados: DadosOrcamento }, v: {
  itens: ItemOrcamento[]; frete: number; total: number; validadeDias: number; observacoes: string;
}): Promise<NonNullable<DadosOrcamento["omie"]>> {
  const d = o.dados;
  if (!d.clienteOmie?.codigo) throw new Error("cliente ainda não cadastrado no Omie");
  if (d.omie && Math.abs(d.omie.total - v.total) < 0.005) return d.omie; // já lançado com estes valores
  const { cfg } = await omieDaLoja(o.loja);
  if (!cfg) throw new Error(`nenhum Omie conectado na ${nomeLoja(o.loja)}`);
  const [conta, categoria] = await Promise.all([getSetting(`pedidos.${o.loja}.contaCorrente`), getSetting(`pedidos.${o.loja}.categoria`)]);
  if (!conta || !categoria) throw new Error(`escolha a conta corrente e a categoria da ${nomeLoja(o.loja)} em Pedidos › Configuração`);

  const prods = await db.query.produtos.findMany({ where: inArray(schema.produtos.id, v.itens.map((i) => i.produtoId)) });
  const det = v.itens.map((i, n) => {
    const p = prods.find((x) => x.id === i.produtoId);
    if (!p?.omieId) throw new Error(`o produto ${i.descricao} não tem código do Omie`);
    const bruto = Math.round(i.quantidade * i.valorUnit * 100) / 100;
    const desconto = Math.round((bruto - i.total) * 100) / 100;
    return {
      ide: { codigo_item_integracao: `orc${o.numero}-${n + 1}` },
      produto: {
        codigo_produto: Number(p.omieId), quantidade: i.quantidade, valor_unitario: i.valorUnit,
        ...(desconto > 0 ? { tipo_desconto: "V", valor_desconto: desconto } : {}),
      },
    };
  });
  const integracao = `hub-orc-${o.numero}`;
  const corpo = {
    cabecalho: {
      ...(d.omie ? { codigo_pedido: Number(d.omie.codigo) } : {}),
      codigo_cliente: Number(d.clienteOmie.codigo), codigo_pedido_integracao: integracao,
      data_previsao: hojeMais(v.validadeDias), etapa: "00", codigo_parcela: "000", quantidade_itens: det.length,
    },
    det,
    frete: v.frete > 0 ? { modalidade: "0", valor_frete: v.frete } : { modalidade: "9" },
    informacoes_adicionais: { codigo_categoria: categoria, codigo_conta_corrente: Number(conta), consumidor_final: "S", enviar_email: "N" },
    observacoes: { obs_venda: [`Orçamento feito pelo hub (${o.canal === "email" ? "e-mail" : "WhatsApp"}), nº interno ${o.numero}.`, v.observacoes].filter(Boolean).join("\n").slice(0, 1000) },
  };
  const enviar = () => call<{ codigo_pedido?: number; numero_pedido?: string }>(cfg, "produtos/pedido/", d.omie ? "AlterarPedidoVenda" : "IncluirPedido", corpo);
  let r;
  try { r = await enviar(); } catch (e) {
    // Cadastro do cliente sem UF/endereço: completa pelo CEP do orçamento e tenta de novo uma vez.
    if (!/UF|estado|endere/i.test(e instanceof Error ? e.message : String(e)) || !(await completarEnderecoOmie(o.loja, d.clienteOmie.codigo, d.cep).catch(() => false))) throw e;
    r = await enviar();
  }
  return { codigo: String(r.codigo_pedido ?? d.omie?.codigo ?? ""), numero: r.numero_pedido ? String(r.numero_pedido) : d.omie?.numero ?? null, total: v.total };
}
