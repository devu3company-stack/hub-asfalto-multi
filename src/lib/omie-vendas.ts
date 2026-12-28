import "server-only";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { call } from "./integrations/omie";
import { omieDaLoja } from "./lojas-server";
import { getSetting, setSetting } from "./settings";
import type { LojaId } from "./lojas";

/*
 * Histórico de preços praticados: cópia dos itens dos orçamentos e pedidos do Omie de cada loja (últimos 12 meses),
 * atualizada 1x por dia. O agente usa para orçar perto do que a loja já pratica: o último preço do próprio cliente
 * ou a mediana de vendas com volume parecido, sempre perto da tabela (variação máxima configurável).
 */

const V = schema.omieVendas;
const ESTADO = (loja: string) => `omie.vendas.${loja}`;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Pedido = {
  cabecalho?: { codigo_pedido?: number; etapa?: string; codigo_cliente?: number; data_previsao?: string };
  infoCadastro?: { dInc?: string };
  det?: { ide?: { codigo_item?: number }; produto?: { codigo_produto?: number; quantidade?: number; valor_unitario?: number; valor_desconto?: number } }[];
};

const dataBr = (s?: string) => {
  const m = s?.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T12:00:00-03:00`) : null;
};

export async function sincronizarVendasOmie(loja: LojaId) {
  const { cfg } = await omieDaLoja(loja);
  if (!cfg) return { linhas: 0 };
  const desde = new Date(Date.now() - 365 * 86400_000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  let pagina = 1, total = 1, linhas = 0;
  try {
    while (pagina <= total && pagina <= 300) {
      const r = await call<{ total_de_paginas?: number; pedido_venda_produto?: Pedido[] }>(cfg, "produtos/pedido/", "ListarPedidos", {
        pagina, registros_por_pagina: 100, apenas_importado_api: "N", filtrar_por_data_de: desde,
      });
      total = r.total_de_paginas ?? 1;
      const valores = (r.pedido_venda_produto ?? []).flatMap((p) => (p.det ?? []).map((d, i) => {
        const q = Number(d.produto?.quantidade ?? 0), u = Number(d.produto?.valor_unitario ?? 0), desc = Number(d.produto?.valor_desconto ?? 0);
        if (!p.cabecalho?.codigo_pedido || !d.produto?.codigo_produto || !(q > 0) || !(u > 0)) return null;
        return {
          id: `${loja}:${p.cabecalho.codigo_pedido}:${d.ide?.codigo_item ?? i}`, loja, codigoPedido: String(p.cabecalho.codigo_pedido),
          etapa: p.cabecalho.etapa ?? null, clienteCodigo: p.cabecalho.codigo_cliente ? String(p.cabecalho.codigo_cliente) : null,
          data: dataBr(p.infoCadastro?.dInc) ?? dataBr(p.cabecalho.data_previsao), produtoOmie: String(d.produto.codigo_produto),
          quantidade: q, valorUnit: Math.round(((q * u - desc) / q) * 100) / 100, atualizadoEm: new Date(),
        };
      }).filter((x): x is NonNullable<typeof x> => Boolean(x)));
      for (let i = 0; i < valores.length; i += 200) {
        await db.insert(V).values(valores.slice(i, i + 200)).onConflictDoUpdate({
          target: V.id, set: { etapa: sql`excluded.etapa`, quantidade: sql`excluded.quantidade`, valorUnit: sql`excluded.valor_unit`, atualizadoEm: new Date() },
        });
      }
      linhas += valores.length;
      pagina++;
      await espera(350); // o Omie limita as chamadas por segundo
    }
    await setSetting(ESTADO(loja), JSON.stringify({ em: new Date().toISOString(), linhas, erro: null }));
  } catch (e) {
    await setSetting(ESTADO(loja), JSON.stringify({ em: new Date().toISOString(), linhas, erro: e instanceof Error ? e.message : String(e) }));
    throw e;
  }
  return { linhas };
}

export async function estadoVendas(loja: LojaId): Promise<{ em: string; linhas: number; erro: string | null } | null> {
  try { return JSON.parse((await getSetting(ESTADO(loja))) ?? "null"); } catch { return null; }
}

/** Worker: atualiza 1x por dia cada loja com Omie. */
export async function rotinaVendasOmie(lojas: LojaId[]) {
  for (const loja of lojas) {
    const e = await estadoVendas(loja);
    if (e && Date.now() - new Date(e.em).getTime() < 24 * 3600_000) continue;
    await sincronizarVendasOmie(loja).catch((err) => console.error(`vendas Omie (${loja}):`, err instanceof Error ? err.message : err));
  }
}

const mediana = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const CONFIRMADO = ["10", "20", "30", "40", "50", "60", "70", "80"]; // pedido (não só orçamento)

/**
 * Preço praticado para este produto/quantidade/cliente, preso a ± variação% do preço base (tabela).
 * Ordem: último preço do próprio cliente (pedido, senão orçamento) nos últimos 12 meses → mediana dos pedidos dos
 * últimos 6 meses na mesma faixa de quantidade (pelo menos 3) → preço base. Devolve também a explicação, para o vendedor.
 */
export async function precoPraticado(p: {
  loja: LojaId; produtoOmie: string | null; quantidade: number; clienteCodigo: string | null; base: number;
  faixa: { min: number; max: number | null }; variacaoPct: number;
}): Promise<{ preco: number; regra: string }> {
  const base = p.base;
  if (!p.produtoOmie || !(base > 0)) return { preco: base, regra: "preço da tabela" };
  const lim = (v: number) => Math.min(base * (1 + p.variacaoPct / 100), Math.max(base * (1 - p.variacaoPct / 100), v));
  const fecha = (v: number, regra: string) => {
    const preco = Math.round(lim(v) * 100) / 100;
    return { preco, regra: preco !== Math.round(v * 100) / 100 ? `${regra} (R$ ${v.toFixed(2)}), limitado a ${p.variacaoPct}% da tabela` : regra };
  };
  const doze = new Date(Date.now() - 365 * 86400_000), seis = new Date(Date.now() - 183 * 86400_000);

  if (p.clienteCodigo) {
    const doCliente = await db.select().from(V).where(and(eq(V.loja, p.loja), eq(V.produtoOmie, p.produtoOmie), eq(V.clienteCodigo, p.clienteCodigo), gt(V.data, doze)))
      .orderBy(desc(V.data)).limit(20);
    const ult = doCliente.find((r) => CONFIRMADO.includes(r.etapa ?? "")) ?? doCliente[0];
    if (ult) return fecha(ult.valorUnit, `último preço deste cliente em ${ult.data?.toLocaleDateString("pt-BR") ?? "?"} (${ult.quantidade} un)`);
  }
  const mesmos = await db.select({ v: V.valorUnit }).from(V).where(and(
    eq(V.loja, p.loja), eq(V.produtoOmie, p.produtoOmie), gt(V.data, seis), inArray(V.etapa, CONFIRMADO),
    sql`${V.quantidade} >= ${p.faixa.min}`, ...(p.faixa.max ? [sql`${V.quantidade} < ${p.faixa.max}`] : []),
  )).limit(500);
  if (mesmos.length >= 3) return fecha(mediana(mesmos.map((r) => r.v)), `mediana de ${mesmos.length} pedidos com volume parecido nos últimos 6 meses`);
  return { preco: base, regra: "preço da tabela (sem histórico parecido)" };
}
