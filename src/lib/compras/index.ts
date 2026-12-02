import "server-only";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { db, schema } from "../db";
import { getSetting, setSetting } from "../settings";
import { omieDaLoja } from "../lojas-server";
import { lojaValida, nomeLoja, type LojaId } from "../lojas";
import { normalizarTelefone } from "../disparos-texto";
import { ajustarEstoque, concluirRecebimento, consultarRecebimento, incluirPedidoCompra, listarFornecedores } from "./omie";
import { lerNotaXml, type Nota } from "./nfe";

const P = schema.comprasPedidos, I = schema.comprasItens, R = schema.recebimentos, RI = schema.recebimentoItens, F = schema.fornecedores, PR = schema.produtos;

/* ------------------------------- Configuração ------------------------------- */

export type ConfigCompras = {
  categoria: string; // categoria de compra no Omie (ex.: 2.01.01)
  parcela: string; // condição de pagamento (código de parcelas do Omie, ex.: 000 = à vista)
  localEstoque: string; // código do local de estoque (vazio = padrão do Omie)
  contaCorrente: string; // opcional
  concluirNoOmie: boolean; // ao liberar, conclui o recebimento da nota no Omie
  producaoNoOmie: boolean; // apontamento de produção movimenta o estoque no Omie
  motivoEntradaProducao: string; // motivo do movimento de entrada do asfalto fabricado
  motivoSaidaProducao: string; // motivo da saída dos insumos consumidos
  alertaTelefones: string[]; // quem recebe o aviso de estoque baixo no WhatsApp
};
export const CONFIG_PADRAO: ConfigCompras = {
  categoria: "2.01.01", parcela: "000", localEstoque: "", contaCorrente: "", concluirNoOmie: true,
  producaoNoOmie: false, motivoEntradaProducao: "INV", motivoSaidaProducao: "OPS", alertaTelefones: [],
};
export async function configCompras(): Promise<ConfigCompras> {
  try { return { ...CONFIG_PADRAO, ...(JSON.parse(await getSetting("compras.config")) as Partial<ConfigCompras>) }; } catch { return CONFIG_PADRAO; }
}
export async function salvarConfigCompras(c: ConfigCompras) {
  await setSetting("compras.config", JSON.stringify(c));
}

async function omie(loja: LojaId) {
  const { cfg, destino } = await omieDaLoja(loja);
  if (!cfg) throw new Error(`Nenhum Omie conectado para a ${nomeLoja(loja)} (Integrações).`);
  return { cfg, destino };
}
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 400);

/* ------------------------------- Fornecedores ------------------------------- */

export async function sincronizarFornecedores(loja: LojaId) {
  const { cfg, destino } = await omie(loja);
  const lista = await listarFornecedores(cfg);
  for (const f of lista) {
    if (!f.codigo_cliente_omie) continue;
    const dados = {
      nome: (f.nome_fantasia || f.razao_social || "Fornecedor").trim(), documento: (f.cnpj_cpf ?? "").replace(/\D/g, "") || null,
      telefone: normalizarTelefone(`${f.telefone1_ddd ?? ""}${f.telefone1_numero ?? ""}`), email: f.email || null, ativo: f.inativo !== "S", atualizadoEm: new Date(),
    };
    await db.insert(F).values({ loja: destino, omieId: String(f.codigo_cliente_omie), ...dados })
      .onConflictDoUpdate({ target: [F.loja, F.omieId], set: dados });
  }
  return lista.length;
}

export async function fornecedorPorDocumento(documento: string) {
  const d = documento.replace(/\D/g, "");
  return d ? db.query.fornecedores.findFirst({ where: eq(F.documento, d) }) : undefined;
}

/* ------------------------------ Pedidos de compra ------------------------------ */

export type ItemPedido = { produtoId: string | null; descricao: string; unidade: string | null; quantidade: number; valorUnit: number };

export async function criarPedido(p: { loja: LojaId; fornecedorId: string; previsao: Date | null; observacao: string | null; itens: ItemPedido[]; userId: string }) {
  if (!p.itens.length) throw new Error("Inclua pelo menos um item.");
  const total = p.itens.reduce((s, i) => s + i.quantidade * i.valorUnit, 0);
  const [ped] = await db.insert(P).values({ loja: p.loja, fornecedorId: p.fornecedorId, previsao: p.previsao, observacao: p.observacao, total, criadoPor: p.userId }).returning();
  await db.insert(I).values(p.itens.map((i) => ({ ...i, pedidoId: ped.id })));
  return ped;
}

/** Manda o pedido para o Omie (Compras › Pedido de compra). Pode tentar de novo se der erro. */
export async function enviarPedidoAoOmie(pedidoId: string) {
  const ped = await db.query.comprasPedidos.findFirst({ where: eq(P.id, pedidoId) });
  if (!ped) throw new Error("Pedido não encontrado.");
  if (ped.omieId) return ped.omieId;
  const forn = ped.fornecedorId ? await db.query.fornecedores.findFirst({ where: eq(F.id, ped.fornecedorId) }) : null;
  if (!forn?.omieId) throw new Error("O fornecedor não está no Omie. Cadastre lá com a etiqueta Fornecedor e atualize a lista.");
  const itens = await db.select({ i: I, omieId: PR.omieId }).from(I).leftJoin(PR, eq(PR.id, I.produtoId)).where(eq(I.pedidoId, ped.id));
  const sem = itens.filter((x) => !x.omieId).map((x) => x.i.descricao);
  if (sem.length) throw new Error(`Estes itens não estão ligados a um produto do Omie: ${sem.join(", ")}.`);
  const cfgC = await configCompras();
  const { cfg } = await omie(lojaValida(ped.loja));
  try {
    const r = await incluirPedidoCompra(cfg, {
      codInt: `hub-${ped.id}`, fornecedorOmieId: forn.omieId, previsao: ped.previsao ?? new Date(Date.now() + 7 * 86400_000), obs: ped.observacao ?? "",
      itens: itens.map((x, n) => ({ codInt: `${n + 1}`, produtoOmieId: x.omieId!, unidade: x.i.unidade, quantidade: x.i.quantidade, valorUnit: x.i.valorUnit })),
    }, cfgC);
    await db.update(P).set({ omieId: r.id, omieNumero: r.numero, omieErro: null, status: ped.status === "aberto" ? "no_omie" : ped.status, updatedAt: new Date() }).where(eq(P.id, ped.id));
    return r.id;
  } catch (e) {
    await db.update(P).set({ omieErro: msg(e), updatedAt: new Date() }).where(eq(P.id, ped.id));
    throw e;
  }
}

export async function pedidosAbertos(fornecedorId?: string | null) {
  return db.query.comprasPedidos.findMany({
    where: and(inArray(P.status, ["aberto", "no_omie", "parcial"]), fornecedorId ? eq(P.fornecedorId, fornecedorId) : undefined),
    orderBy: desc(P.createdAt), limit: 50,
  });
}

/* -------------------------------- Recebimento -------------------------------- */

const pasta = () => path.join(path.dirname(process.env.MANUAIS_DIR ?? "/app/data/manuais"), "compras");
const NOME_ARQ = /^[a-z0-9]{20,32}\.(jpg|jpeg|png|webp|heic|xml)$/i;

export async function guardarArquivo(buf: Buffer, ext: string) {
  await mkdir(pasta(), { recursive: true });
  const nome = `${createId()}.${ext.toLowerCase()}`;
  await writeFile(path.join(pasta(), nome), buf);
  return nome;
}
export async function lerArquivo(nome: string) {
  if (!NOME_ARQ.test(nome)) return null;
  try { return await readFile(path.join(pasta(), nome)); } catch { return null; }
}

/** Cria o recebimento a partir do XML da nota (itens prontos para conferir). */
export async function recebimentoDoXml(xml: string, p: { loja: LojaId; userId: string; pedidoId?: string | null }) {
  const nota: Nota = lerNotaXml(xml);
  const ja = await db.query.recebimentos.findFirst({ where: eq(R.nfChave, nota.chave) });
  if (ja) return { id: ja.id, novo: false };
  const forn = await fornecedorPorDocumento(nota.fornecedor.documento);
  // Sem pedido escolhido: se o fornecedor tem um único pedido em aberto, liga nele.
  let pedidoId = p.pedidoId ?? null;
  if (!pedidoId && forn) { const abertos = await pedidosAbertos(forn.id); if (abertos.length === 1) pedidoId = abertos[0].id; }
  const arquivo = await guardarArquivo(Buffer.from(xml, "utf8"), "xml");
  const codigos = await mapaProdutos(p.loja, nota.itens.map((i) => i.codigo), nota.itens.map((i) => i.ean));
  const [r] = await db.insert(R).values({
    loja: p.loja, pedidoId, fornecedorId: forn?.id ?? null, fornecedorNome: nota.fornecedor.fantasia || nota.fornecedor.nome, fornecedorDoc: nota.fornecedor.documento,
    nfNumero: nota.numero, nfChave: nota.chave, nfEmissao: nota.emissao, nfValor: nota.valor, xml: arquivo, criadoPor: p.userId,
  }).returning();
  await db.insert(RI).values(nota.itens.map((i) => ({
    recebimentoId: r.id, seq: i.seq, codigo: i.codigo, descricao: i.descricao, unidade: i.unidade, qtdNota: i.quantidade, valorUnit: i.valorUnit,
    produtoId: codigos.get(i.codigo.toLowerCase()) ?? (i.ean ? codigos.get(i.ean) : undefined) ?? null,
  })));
  return { id: r.id, novo: true };
}

/** Liga itens da nota a produtos do hub pelo código (quando o fornecedor usa o mesmo código) ou pelo EAN. */
async function mapaProdutos(loja: LojaId, codigos: string[], eans: (string | null)[]) {
  const chaves = [...codigos.map((c) => c.toLowerCase()), ...eans.filter(Boolean) as string[]];
  const m = new Map<string, string>();
  if (!chaves.length) return m;
  const rows = await db.select({ id: PR.id, codigo: PR.codigo }).from(PR).where(and(eq(PR.loja, loja), inArray(sql`lower(${PR.codigo})`, chaves)));
  for (const r of rows) if (r.codigo) m.set(r.codigo.toLowerCase(), r.id);
  return m;
}

/** Recebimento sem XML: pela chave lida no código de barras da DANFE, ou sem nota (itens do pedido). */
export async function recebimentoManual(p: { loja: LojaId; userId: string; chave?: string | null; pedidoId?: string | null; fornecedorId?: string | null; numero?: string | null }) {
  if (p.chave) {
    const ja = await db.query.recebimentos.findFirst({ where: eq(R.nfChave, p.chave) });
    if (ja) return { id: ja.id, novo: false };
  }
  const ped = p.pedidoId ? await db.query.comprasPedidos.findFirst({ where: eq(P.id, p.pedidoId) }) : null;
  const fornId = p.fornecedorId ?? ped?.fornecedorId ?? null;
  const forn = fornId ? await db.query.fornecedores.findFirst({ where: eq(F.id, fornId) }) : null;
  const [r] = await db.insert(R).values({
    loja: p.loja, pedidoId: ped?.id ?? null, fornecedorId: forn?.id ?? null, fornecedorNome: forn?.nome ?? null, fornecedorDoc: forn?.documento ?? null,
    nfChave: p.chave ?? null, nfNumero: p.numero ?? null, criadoPor: p.userId, omieStatus: p.chave ? "pendente" : "fora",
  }).returning();
  if (ped) {
    const itens = await db.query.comprasItens.findMany({ where: eq(I.pedidoId, ped.id) });
    if (itens.length) await db.insert(RI).values(itens.map((i, n) => ({
      recebimentoId: r.id, seq: n + 1, descricao: i.descricao, unidade: i.unidade, qtdNota: Math.max(0, i.quantidade - i.recebido), valorUnit: i.valorUnit, produtoId: i.produtoId,
    })));
  }
  return { id: r.id, novo: true };
}

export type Conferencia = { itemId: string; recebida: number | null; avaria: number; observacao: string | null; produtoId: string | null };

/** Grava a conferência. Divergente = algum item com falta, sobra ou avaria. */
export type ItemNovo = { descricao: string; unidade: string | null; produtoId: string | null; recebida: number; avaria: number; observacao: string | null };

export async function salvarConferencia(id: string, itens: Conferencia[], observacao: string | null, userId: string, novos: ItemNovo[] = []) {
  const rec = await db.query.recebimentos.findFirst({ where: eq(R.id, id) });
  if (!rec) throw new Error("Recebimento não encontrado.");
  if (rec.status === "liberado") throw new Error("Este recebimento já foi liberado.");
  if (novos.length) {
    // Item que chegou sem estar na nota nem no pedido: a quantidade "da nota" fica igual à recebida (é só registro).
    const [{ max }] = await db.select({ max: sql<number>`coalesce(max(${RI.seq}), 0)` }).from(RI).where(eq(RI.recebimentoId, id));
    await db.insert(RI).values(novos.map((n, k) => ({ recebimentoId: id, seq: Number(max) + k + 1, descricao: n.descricao, unidade: n.unidade, produtoId: n.produtoId,
      qtdNota: n.recebida, qtdRecebida: n.recebida, qtdAvaria: n.avaria, observacao: n.observacao })));
  }
  for (const c of itens) {
    await db.update(RI).set({ qtdRecebida: c.recebida, qtdAvaria: Math.max(0, c.avaria || 0), observacao: c.observacao, produtoId: c.produtoId })
      .where(and(eq(RI.id, c.itemId), eq(RI.recebimentoId, id)));
  }
  const todos = await db.query.recebimentoItens.findMany({ where: eq(RI.recebimentoId, id) });
  const conferido = todos.length > 0 && todos.every((i) => i.qtdRecebida !== null);
  const divergente = todos.some((i) => i.qtdRecebida !== null && (Math.abs(i.qtdRecebida - i.qtdNota) > 1e-6 || i.qtdAvaria > 0));
  await db.update(R).set({
    observacao, status: divergente ? "divergente" : rec.status === "bloqueado" ? "bloqueado" : "conferindo",
    ...(conferido ? { conferidoPor: userId, conferidoEm: new Date() } : {}),
  }).where(eq(R.id, id));
  return { conferido, divergente };
}

export async function anexarFotos(id: string, fotos: { buf: Buffer; ext: string }[], local?: { lat: number; lng: number } | null) {
  const rec = await db.query.recebimentos.findFirst({ where: eq(R.id, id) });
  if (!rec) throw new Error("Recebimento não encontrado.");
  const nomes: string[] = [];
  for (const f of fotos.slice(0, 12)) nomes.push(await guardarArquivo(f.buf, f.ext));
  await db.update(R).set({ fotos: [...rec.fotos, ...nomes].slice(0, 30), ...(local ? { lat: local.lat, lng: local.lng } : {}) }).where(eq(R.id, id));
  return nomes.length;
}

/**
 * Libera a entrada: marca o recebido no pedido de compra e, se configurado, conclui a nota no Omie
 * (que dá a entrada no estoque e lança o contas a pagar). Com divergência, só libera se `aceitarDivergencia`.
 */
export async function liberar(id: string, userId: string, aceitarDivergencia: boolean) {
  const rec = await db.query.recebimentos.findFirst({ where: eq(R.id, id) });
  if (!rec) throw new Error("Recebimento não encontrado.");
  const itens = await db.query.recebimentoItens.findMany({ where: eq(RI.recebimentoId, id), orderBy: asc(RI.seq) });
  if (itens.some((i) => i.qtdRecebida === null)) throw new Error("Confira todos os itens antes de liberar.");
  if (rec.status === "divergente" && !aceitarDivergencia) throw new Error("Há divergência. Marque que aceita a divergência ou bloqueie o recebimento.");
  if (rec.status !== "liberado") {
    await db.update(R).set({ status: "liberado", liberadoPor: userId, liberadoEm: new Date() }).where(eq(R.id, id));
    if (rec.pedidoId) await baixarNoPedido(rec.pedidoId, itens);
  }
  const cfgC = await configCompras();
  if (rec.nfChave && cfgC.concluirNoOmie && rec.omieStatus !== "concluido" && rec.omieStatus !== "fora") return concluirNoOmie(id);
  return { omie: rec.omieStatus };
}

async function baixarNoPedido(pedidoId: string, itens: (typeof RI.$inferSelect)[]) {
  const doPedido = await db.query.comprasItens.findMany({ where: eq(I.pedidoId, pedidoId) });
  for (const it of itens) {
    const util = Math.max(0, (it.qtdRecebida ?? 0) - it.qtdAvaria);
    const alvo = doPedido.find((p) => p.produtoId && p.produtoId === it.produtoId && p.recebido < p.quantidade)
      ?? doPedido.find((p) => p.descricao.toLowerCase() === it.descricao.toLowerCase());
    if (!alvo || !util) continue;
    alvo.recebido += util;
    await db.update(I).set({ recebido: alvo.recebido }).where(eq(I.id, alvo.id));
  }
  const tudo = doPedido.every((p) => p.recebido >= p.quantidade - 1e-6);
  await db.update(P).set({ status: tudo ? "recebido" : "parcial", updatedAt: new Date() }).where(eq(P.id, pedidoId));
}

/** Conclui a nota no Omie. Pode tentar de novo pela tela se der erro. */
export async function concluirNoOmie(id: string) {
  const rec = await db.query.recebimentos.findFirst({ where: eq(R.id, id) });
  if (!rec?.nfChave) throw new Error("Recebimento sem nota fiscal: nada a concluir no Omie.");
  try {
    const { cfg } = await omie(lojaValida(rec.loja));
    const idReceb = rec.omieIdReceb ?? (await consultarRecebimento(cfg, rec.nfChave)).id;
    if (!rec.omieIdReceb) await db.update(R).set({ omieIdReceb: idReceb }).where(eq(R.id, id));
    await concluirRecebimento(cfg, idReceb);
    await db.update(R).set({ omieStatus: "concluido", omieErro: null }).where(eq(R.id, id));
    return { omie: "concluido" };
  } catch (e) {
    await db.update(R).set({ omieStatus: "erro", omieErro: msg(e) }).where(eq(R.id, id));
    return { omie: "erro", erro: msg(e) };
  }
}

export async function bloquear(id: string, motivo: string, userId: string) {
  const rec = await db.query.recebimentos.findFirst({ where: eq(R.id, id) });
  if (!rec) throw new Error("Recebimento não encontrado.");
  if (rec.status === "liberado") throw new Error("Já foi liberado; não dá para bloquear.");
  await db.update(R).set({ status: "bloqueado", observacao: [rec.observacao, `Bloqueado: ${motivo}`].filter(Boolean).join("\n"), liberadoPor: userId, liberadoEm: new Date() }).where(eq(R.id, id));
}

/* --------------------------------- Produção --------------------------------- */

export async function salvarReceita(produtoId: string, itens: { produtoId: string; quantidade: number }[]) {
  const limpos = itens.filter((i) => i.produtoId && i.quantidade > 0 && i.produtoId !== produtoId);
  await db.insert(schema.receitas).values({ produtoId, itens: limpos })
    .onConflictDoUpdate({ target: schema.receitas.produtoId, set: { itens: limpos, atualizadoEm: new Date() } });
}

/** Aponta a produção do asfalto: calcula os insumos pela receita e, se ligado, movimenta o estoque no Omie. */
export async function apontarProducao(p: { produtoId: string; quantidade: number; data: Date; lote: string | null; observacao: string | null; userId: string; insumos?: { produtoId: string; quantidade: number }[] }) {
  if (!(p.quantidade > 0)) throw new Error("Informe a quantidade produzida.");
  const prod = await db.query.produtos.findFirst({ where: eq(PR.id, p.produtoId) });
  if (!prod) throw new Error("Produto não encontrado.");
  const receita = await db.query.receitas.findFirst({ where: eq(schema.receitas.produtoId, prod.id) });
  const base = p.insumos ?? (receita?.itens ?? []).map((i) => ({ produtoId: i.produtoId, quantidade: i.quantidade * p.quantidade }));
  const prods = base.length ? await db.query.produtos.findMany({ where: inArray(PR.id, base.map((b) => b.produtoId)) }) : [];
  const insumos = base.map((b) => ({ produtoId: b.produtoId, descricao: prods.find((x) => x.id === b.produtoId)?.descricao ?? "?", quantidade: Math.round(b.quantidade * 1000) / 1000 }));
  const cfgC = await configCompras();
  const [reg] = await db.insert(schema.producoes).values({
    loja: prod.loja, produtoId: prod.id, quantidade: p.quantidade, data: p.data, lote: p.lote, observacao: p.observacao, insumos, criadoPor: p.userId,
    omieStatus: cfgC.producaoNoOmie ? "pendente" : "fora",
  }).returning();
  if (cfgC.producaoNoOmie) await enviarProducaoAoOmie(reg.id);
  return reg.id;
}

export async function enviarProducaoAoOmie(id: string) {
  const reg = await db.query.producoes.findFirst({ where: eq(schema.producoes.id, id) });
  if (!reg || reg.omieStatus === "enviado") return;
  const cfgC = await configCompras();
  const ids = [reg.produtoId, ...reg.insumos.map((i) => i.produtoId)];
  const prods = await db.query.produtos.findMany({ where: inArray(PR.id, ids) });
  const omieId = (pid: string) => prods.find((x) => x.id === pid)?.omieId;
  try {
    const faltam = ids.filter((pid) => !omieId(pid));
    if (faltam.length) throw new Error("Há produto da receita sem ligação com o Omie. Sincronize os produtos.");
    const { cfg } = await omie(lojaValida(reg.loja));
    const obs = `Produção ${reg.lote ? `lote ${reg.lote} ` : ""}(hub ${reg.id})`;
    // Primeiro as saídas: se faltar insumo, o Omie recusa antes de dar entrada no asfalto.
    for (const i of reg.insumos) await ajustarEstoque(cfg, { produtoOmieId: omieId(i.produtoId)!, quantidade: i.quantidade, tipo: "SAI", motivo: cfgC.motivoSaidaProducao, localEstoque: cfgC.localEstoque || undefined, obs, data: reg.data });
    await ajustarEstoque(cfg, { produtoOmieId: omieId(reg.produtoId)!, quantidade: reg.quantidade, tipo: "ENT", motivo: cfgC.motivoEntradaProducao, localEstoque: cfgC.localEstoque || undefined, obs, data: reg.data });
    await db.update(schema.producoes).set({ omieStatus: "enviado", omieErro: null }).where(eq(schema.producoes.id, id));
  } catch (e) {
    await db.update(schema.producoes).set({ omieStatus: "erro", omieErro: msg(e) }).where(eq(schema.producoes.id, id));
  }
}

/* ----------------------------- Alerta de estoque ----------------------------- */

/** Produtos no mínimo ou abaixo (com mínimo definido), com o quanto falta e uma sugestão de compra. */
export async function abaixoDoMinimo(loja?: LojaId) {
  const rows = await db.query.produtos.findMany({ where: loja ? eq(PR.loja, loja) : undefined, orderBy: asc(PR.descricao) });
  return rows.filter((p) => p.ativo && p.estoque !== null && p.estoqueMinimo > 0 && p.estoque <= p.estoqueMinimo)
    .map((p) => ({ ...p, sugestao: Math.max(0, Math.ceil(p.estoqueMinimo * 2 - (p.estoque ?? 0))) }));
}

/** Avisa no WhatsApp quem cuida do estoque. Cada produto é avisado no máximo uma vez por dia. */
export async function avisarEstoqueBaixo(enviar: (telefone: string, texto: string) => Promise<unknown>) {
  const cfgC = await configCompras();
  if (!cfgC.alertaTelefones.length) return 0;
  let avisados: Record<string, number> = {};
  try { avisados = JSON.parse(await getSetting("compras.alertados")) ?? {}; } catch { avisados = {}; }
  const agora = Date.now();
  const novos = (await abaixoDoMinimo()).filter((p) => !avisados[p.id] || agora - avisados[p.id] > 20 * 3600_000);
  if (!novos.length) return 0;
  const fmt = (n: number | null) => (n ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const texto = `⚠️ *Estoque baixo* (${novos.length})\n\n${novos.slice(0, 20).map((p) => `• ${p.descricao}: ${fmt(p.estoque)} ${p.unidade ?? ""} (mínimo ${fmt(p.estoqueMinimo)})`).join("\n")}${novos.length > 20 ? `\n… e mais ${novos.length - 20}` : ""}\n\nVeja e faça o pedido de compra no hub: Compras › Estoque baixo.`;
  for (const t of cfgC.alertaTelefones) await enviar(t, texto).catch((e) => console.error("alerta estoque:", msg(e)));
  for (const p of novos) avisados[p.id] = agora;
  await setSetting("compras.alertados", JSON.stringify(avisados));
  return novos.length;
}
