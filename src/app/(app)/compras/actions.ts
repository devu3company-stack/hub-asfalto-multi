"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { audit, requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { lojaValida } from "@/lib/lojas";
import { normalizarTelefone } from "@/lib/disparos-texto";
import {
  anexarFotos, apontarProducao, bloquear, concluirNoOmie, configCompras, criarPedido, enviarPedidoAoOmie, enviarProducaoAoOmie, liberar,
  recebimentoDoXml, recebimentoManual, salvarConferencia, salvarConfigCompras, salvarReceita, sincronizarFornecedores, type Conferencia, type ItemPedido,
} from "@/lib/compras";
import { chaveValida } from "@/lib/compras/nfe";
import type { FormMsg } from "@/components/ActionForm";

const editar = () => requireModule("compras", "edit");
const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const numOuNull = (v: unknown) => (String(v ?? "").trim() === "" ? null : num(v));
const erro = (e: unknown) => ({ ok: false, message: e instanceof Error ? e.message : "Algo deu errado." });

/* ------------------------------ Fornecedores ------------------------------ */

export async function atualizarFornecedores(_p: FormMsg, f: FormData): Promise<FormMsg> {
  await editar();
  try { const n = await sincronizarFornecedores(lojaValida(txt(f, "loja"))); revalidatePath("/compras/fornecedores"); return { ok: true, message: `${n} fornecedores do Omie atualizados.` }; }
  catch (e) { return erro(e); }
}

/* ------------------------------ Pedidos ------------------------------ */

export async function novoPedido(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await editar();
  let itens: ItemPedido[];
  try { itens = (JSON.parse(txt(f, "itens") || "[]") as ItemPedido[]).map((i) => ({ produtoId: i.produtoId || null, descricao: String(i.descricao ?? "").slice(0, 200), unidade: i.unidade || null, quantidade: num(i.quantidade), valorUnit: num(i.valorUnit) })).filter((i) => i.descricao && i.quantidade > 0); }
  catch { return { ok: false, message: "Itens inválidos." }; }
  const fornecedorId = txt(f, "fornecedorId");
  if (!fornecedorId) return { ok: false, message: "Escolha o fornecedor." };
  if (!itens.length) return { ok: false, message: "Inclua pelo menos um item com quantidade." };
  const previsao = txt(f, "previsao") ? new Date(`${txt(f, "previsao")}T12:00:00-03:00`) : null;
  let id: string;
  try {
    const ped = await criarPedido({ loja: lojaValida(txt(f, "loja")), fornecedorId, previsao, observacao: txt(f, "observacao") || null, itens, userId: u.id });
    id = ped.id;
    await audit(u.id, "compras.pedido_criar", id);
  } catch (e) { return erro(e); }
  let aviso = "";
  if (f.get("enviarOmie") === "sim") { try { await enviarPedidoAoOmie(id); } catch (e) { aviso = `?aviso=${encodeURIComponent(e instanceof Error ? e.message : "erro")}`; } }
  redirect(`/compras/pedidos/${id}${aviso}`);
}

export async function pedidoAoOmie(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await editar();
  try { const id = await enviarPedidoAoOmie(txt(f, "id")); await audit(u.id, "compras.pedido_omie", id); revalidatePath(`/compras/pedidos/${txt(f, "id")}`); return { ok: true, message: "Pedido criado no Omie." }; }
  catch (e) { revalidatePath(`/compras/pedidos/${txt(f, "id")}`); return erro(e); }
}

export async function cancelarPedido(f: FormData) {
  const u = await editar();
  await db.update(schema.comprasPedidos).set({ status: "cancelado", updatedAt: new Date() }).where(eq(schema.comprasPedidos.id, txt(f, "id")));
  await audit(u.id, "compras.pedido_cancelar", txt(f, "id"));
  revalidatePath(`/compras/pedidos/${txt(f, "id")}`);
}

/* ------------------------------ Recebimento ------------------------------ */

export async function novoRecebimento(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await editar();
  const loja = lojaValida(txt(f, "loja"));
  const pedidoId = txt(f, "pedidoId") || null;
  const arq = f.get("xml");
  let r: { id: string; novo: boolean };
  try {
    if (arq instanceof File && arq.size) {
      if (arq.size > 3 * 1024 * 1024) return { ok: false, message: "XML grande demais." };
      r = await recebimentoDoXml(await arq.text(), { loja, userId: u.id, pedidoId });
    } else {
      const chave = txt(f, "chave").replace(/\D/g, "");
      if (chave && !chaveValida(chave)) return { ok: false, message: "Essa chave de acesso não confere. Leia de novo o código de barras da DANFE ou digite os 44 números." };
      if (!chave && !pedidoId) return { ok: false, message: "Envie o XML, leia a chave da nota ou escolha o pedido de compra." };
      r = await recebimentoManual({ loja, userId: u.id, chave: chave || null, pedidoId, numero: txt(f, "numero") || null });
    }
  } catch (e) { return erro(e); }
  if (r.novo) await audit(u.id, "compras.recebimento_criar", r.id);
  redirect(`/compras/recebimentos/${r.id}`);
}

export async function conferir(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await editar();
  const id = txt(f, "id");
  try {
    const itens = (JSON.parse(txt(f, "itens") || "[]") as Conferencia[]).map((c) => ({
      itemId: String(c.itemId), recebida: numOuNull(c.recebida), avaria: num(c.avaria), observacao: c.observacao ? String(c.observacao).slice(0, 300) : null, produtoId: c.produtoId || null,
    }));
    const novos = (JSON.parse(txt(f, "novos") || "[]") as Record<string, unknown>[]).map((n) => ({
      descricao: String(n.descricao ?? "").slice(0, 200), unidade: n.unidade ? String(n.unidade) : null, produtoId: n.produtoId ? String(n.produtoId) : null,
      recebida: num(n.recebida), avaria: num(n.avaria), observacao: n.observacao ? String(n.observacao).slice(0, 300) : null,
    })).filter((n) => n.descricao && n.recebida > 0);
    const r = await salvarConferencia(id, itens, txt(f, "observacao") || null, u.id, novos);
    const fotos = f.getAll("fotos").filter((x): x is File => x instanceof File && x.size > 0);
    if (fotos.length) {
      if (fotos.some((x) => x.size > 12 * 1024 * 1024)) return { ok: false, message: "Alguma foto passa de 12 MB." };
      const ext = (x: File) => ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" } as Record<string, string>)[x.type] ?? "jpg";
      const lat = num(f.get("lat")), lng = num(f.get("lng"));
      await anexarFotos(id, await Promise.all(fotos.map(async (x) => ({ buf: Buffer.from(await x.arrayBuffer()), ext: ext(x) }))), lat && lng ? { lat, lng } : null);
    }
    revalidatePath(`/compras/recebimentos/${id}`);
    return { ok: true, message: r.divergente ? "Conferência salva com divergência (falta, sobra ou avaria)." : r.conferido ? "Conferência salva. Tudo confere: pode liberar." : "Conferência salva." };
  } catch (e) { return erro(e); }
}

export async function liberarRecebimento(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await editar();
  const id = txt(f, "id");
  try {
    const r = await liberar(id, u.id, f.get("aceitar") === "sim");
    await audit(u.id, "compras.recebimento_liberar", id);
    revalidatePath(`/compras/recebimentos/${id}`);
    if (r.omie === "erro") return { ok: false, message: `Liberado no hub, mas o Omie não concluiu a nota: ${"erro" in r ? r.erro : ""}` };
    return { ok: true, message: r.omie === "concluido" ? "Liberado. A nota foi concluída no Omie (estoque e contas a pagar)." : "Liberado no hub." };
  } catch (e) { return erro(e); }
}

export async function tentarOmie(_p: FormMsg, f: FormData): Promise<FormMsg> {
  await editar();
  const r = await concluirNoOmie(txt(f, "id")).catch((e) => ({ omie: "erro", erro: e instanceof Error ? e.message : "erro" }));
  revalidatePath(`/compras/recebimentos/${txt(f, "id")}`);
  return r.omie === "concluido" ? { ok: true, message: "Nota concluída no Omie." } : { ok: false, message: `O Omie recusou: ${"erro" in r ? r.erro : ""}` };
}

export async function bloquearRecebimento(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await editar();
  const motivo = txt(f, "motivo");
  if (!motivo) return { ok: false, message: "Escreva o motivo do bloqueio." };
  try { await bloquear(txt(f, "id"), motivo, u.id); await audit(u.id, "compras.recebimento_bloquear", txt(f, "id")); }
  catch (e) { return erro(e); }
  revalidatePath(`/compras/recebimentos/${txt(f, "id")}`);
  return { ok: true, message: "Recebimento bloqueado. A mercadoria não entra no estoque." };
}

/* ------------------------------ Produção ------------------------------ */

export async function apontar(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await editar();
  try {
    const data = txt(f, "data") ? new Date(`${txt(f, "data")}T12:00:00-03:00`) : new Date();
    await apontarProducao({ produtoId: txt(f, "produtoId"), quantidade: num(f.get("quantidade")), data, lote: txt(f, "lote") || null, observacao: txt(f, "observacao") || null, userId: u.id });
    await audit(u.id, "compras.producao", `${txt(f, "produtoId")} ${txt(f, "quantidade")}`);
  } catch (e) { return erro(e); }
  revalidatePath("/compras/producao");
  return { ok: true, message: "Produção registrada." };
}

export async function reenviarProducao(f: FormData) {
  await editar();
  await enviarProducaoAoOmie(txt(f, "id"));
  revalidatePath("/compras/producao");
}

export async function receita(_p: FormMsg, f: FormData): Promise<FormMsg> {
  await editar();
  try {
    const itens = (JSON.parse(txt(f, "itens") || "[]") as { produtoId: string; quantidade: unknown }[]).map((i) => ({ produtoId: String(i.produtoId), quantidade: num(i.quantidade) }));
    await salvarReceita(txt(f, "produtoId"), itens);
  } catch (e) { return erro(e); }
  revalidatePath("/compras/producao");
  return { ok: true, message: "Receita salva." };
}

/* ------------------------------ Estoque e configuração ------------------------------ */

export async function salvarMinimo(_p: FormMsg, f: FormData): Promise<FormMsg> {
  await editar();
  const id = txt(f, "produtoId");
  await db.update(schema.produtos).set({ estoqueMinimo: Math.max(0, num(f.get("minimo"))) }).where(and(eq(schema.produtos.id, id)));
  revalidatePath("/compras");
  revalidatePath("/estoque");
  return { ok: true, message: "Mínimo salvo." };
}

export async function salvarConfig(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("integracoes", "edit");
  const atual = await configCompras();
  const telefones = txt(f, "alertaTelefones").split(/[\n,;]+/).map((t) => normalizarTelefone(t)).filter((t): t is string => !!t);
  await salvarConfigCompras({
    ...atual,
    categoria: txt(f, "categoria") || atual.categoria, parcela: txt(f, "parcela") || "000", localEstoque: txt(f, "localEstoque"), contaCorrente: txt(f, "contaCorrente"),
    concluirNoOmie: f.get("concluirNoOmie") === "sim", producaoNoOmie: f.get("producaoNoOmie") === "sim",
    motivoEntradaProducao: (txt(f, "motivoEntradaProducao") || "INV").toUpperCase().slice(0, 3), motivoSaidaProducao: (txt(f, "motivoSaidaProducao") || "OPS").toUpperCase().slice(0, 3),
    alertaTelefones: [...new Set(telefones)],
  });
  await audit(u.id, "compras.config");
  revalidatePath("/compras/config");
  return { ok: true, message: "Configurações salvas." };
}
