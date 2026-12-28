"use server";
import { sincronizarClientesOmie } from "@/lib/omie-clientes";
import { revalidatePath } from "next/cache";
import { audit, requireModule } from "@/lib/auth";
import type { FormMsg } from "@/components/ActionForm";
import { configOrcamento, configsOrcamento, descartarOrcamento, enviarOrcamento, marcarResultado, montarOrcamento, salvarConfigOrcamento } from "@/lib/orcamentos";
import { lojaValida, nomeLoja, type LojaId } from "@/lib/lojas";
import { db, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { lerFaixas, lerPrecos, lerRegras, type ProdutoOrcamento } from "@/lib/orcamentos/config";

const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const n = Number(txt(f, k).replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

const lojaDo = (f: FormData): LojaId => lojaValida(txt(f, "loja"));

export async function salvarConfig(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("integracoes", "edit");
  const loja = lojaDo(f);
  const atual = await configOrcamento(loja);
  const ids = f.getAll("produtoId").map(String).filter(Boolean);
  const produtos: ProdutoOrcamento[] = [...new Set(ids)].map((id) => ({
    produtoId: id,
    rendimentoM2: Math.max(0, Number(String(f.get(`rend_${id}`) ?? "").replace(",", ".")) || 0),
    faixas: lerFaixas(String(f.get(`faixas_${id}`) ?? "")),
    precos: lerPrecos(String(f.get(`precos_${id}`) ?? "")),
    estoqueFixo: String(f.get(`est_${id}`) ?? "").trim() === "" ? null : Math.max(0, Math.round(Number(String(f.get(`est_${id}`)).replace(/\./g, "").replace(",", ".")) || 0)),
  }));
  const ligado = f.get("ligado") === "sim";
  if (ligado && !produtos.length) return { ok: false, message: "Escolha pelo menos um produto para o agente orçar." };
  await salvarConfigOrcamento({
    ...atual, ligado, produtos,
    modo: f.get("modo") === "automatico" ? "automatico" : "aprovar",
    loja,
    conexoes: [...new Set(f.getAll("conexao").map(String).filter(Boolean))],
    lancarOmie: f.get("lancarOmie") === "sim",
    prazoEntrega: txt(f, "prazoEntrega").slice(0, 120),
    precoHistorico: {
      usar: f.get("ph_usar") === "sim",
      variacaoPct: Math.min(50, Math.max(0, num(f, "ph_var") || 0)),
    },
    followup: {
      ligado: f.get("fu_ligado") === "sim",
      horas: Math.min(72, Math.max(1, num(f, "fu_horas") || 1)),
      max: Math.min(10, Math.max(1, Math.round(num(f, "fu_max")) || 3)),
    },
    validadeDias: Math.min(90, Math.max(1, Math.round(num(f, "validadeDias")) || 7)),
    prazo: txt(f, "prazo"), pagamento: txt(f, "pagamento"), observacoes: txt(f, "observacoes"), retirada: txt(f, "retirada"), freteSemCotacao: f.get("freteSemCotacao") === "combinar" ? "combinar" : "aprovar", cepOrigem: txt(f, "cepOrigem").replace(/\D/g, "").slice(0, 8),
    limiteSemAprovacao: Math.max(0, num(f, "limite")),
    contaEmail: txt(f, "contaEmail") || null,
    clientes: {
      usar: f.get("cli_usar") === "sim",
      cadastrar: f.get("cli_cadastrar") === "sim",
      descontoPct: Math.min(99, Math.max(0, num(f, "cli_desconto"))),
      regras: lerRegras(txt(f, "cli_regras")),
      vendedorDoCliente: f.get("cli_vendedor") === "sim",
      checarAtraso: f.get("cli_atraso") === "sim",
    },
  });
  // Um número fica com uma loja só: tira das outras lojas os números escolhidos aqui.
  const escolhidos = f.getAll("conexao").map(String);
  if (escolhidos.length) for (const outra of await configsOrcamento()) {
    if (outra.loja === loja || !outra.conexoes.some((c) => escolhidos.includes(c))) continue;
    await salvarConfigOrcamento({ ...outra, conexoes: outra.conexoes.filter((c) => !escolhidos.includes(c)) });
  }
  await audit(u.id, "orcamento.config", `${loja}: ${ligado ? "ligado" : "desligado"}`);
  revalidatePath("/crm/orcamentos");
  return { ok: true, message: `Salvo (${nomeLoja(loja)}). ${ligado ? "O agente de orçamento está ligado." : "O agente de orçamento está desligado."}` };
}

export async function enviar(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("crm", "edit");
  try {
    const r = await enviarOrcamento(txt(f, "id"), u.id);
    await audit(u.id, "orcamento.enviar", txt(f, "id"));
    revalidatePath("/crm/orcamentos");
    return { ok: true, message: `Enviado por ${r.enviados.join(" e ")}.${r.erros.length ? ` Falhou: ${r.erros.join(" | ")}` : ""}` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Não foi possível enviar." };
  }
}

export async function recalcular(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("crm", "edit");
  try {
    await montarOrcamento(txt(f, "id"));
    await audit(u.id, "orcamento.recalcular", txt(f, "id"));
    revalidatePath("/crm/orcamentos");
    return { ok: true, message: "Recalculado com o preço, o estoque e o frete de agora." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Não foi possível recalcular." };
  }
}

export async function decidir(f: FormData) {
  const u = await requireModule("crm", "edit");
  const id = txt(f, "id"), acao = txt(f, "acao");
  if (acao === "descartar") await descartarOrcamento(id, u.id);
  else if (acao === "aceito" || acao === "recusado") await marcarResultado(id, acao, u.id);
  await audit(u.id, `orcamento.${acao}`, id);
  revalidatePath("/crm/orcamentos");
}

export async function atualizarClientesOmie(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("integracoes", "edit");
  try {
    const r = await sincronizarClientesOmie(lojaDo(f));
    await audit(u.id, "orcamento.clientes_omie", String(r.total));
    revalidatePath("/crm/orcamentos/config");
    return { ok: true, message: `${r.total} clientes copiados do Omie.` };
  } catch (e) {
    return { ok: false, message: `Omie: ${e instanceof Error ? e.message : "não foi possível ler os clientes."}` };
  }
}

/** Copia para esta loja os produtos do agente de outra loja, pelo código do produto (ou pela descrição igual). */
export async function copiarProdutos(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("integracoes", "edit");
  const loja = lojaDo(f), de = lojaValida(txt(f, "de"));
  if (loja === de) return { ok: false, message: "Escolha outra loja para copiar." };
  const [destino, origem] = await Promise.all([configOrcamento(loja), configOrcamento(de)]);
  const P = schema.produtos;
  const daqui = await db.select().from(P).where(and(eq(P.loja, loja), eq(P.ativo, true)));
  const norm = (s?: string | null) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const copiados = [...destino.produtos], faltou: string[] = [];
  for (const pc of origem.produtos) {
    const p = await db.query.produtos.findFirst({ where: eq(P.id, pc.produtoId) });
    if (!p) continue;
    const alvo = daqui.find((x) => p.codigo && x.codigo === p.codigo) ?? daqui.find((x) => norm(x.descricao) === norm(p.descricao));
    if (!alvo) { faltou.push(p.descricao); continue; }
    if (copiados.some((c) => c.produtoId === alvo.id)) continue;
    copiados.push({ ...pc, produtoId: alvo.id });
  }
  await salvarConfigOrcamento({ ...destino, produtos: copiados, cepOrigem: destino.cepOrigem || origem.cepOrigem });
  await audit(u.id, "orcamento.copiar_produtos", `${de} → ${loja}`);
  revalidatePath("/crm/orcamentos/config");
  return { ok: true, message: `${copiados.length - destino.produtos.length} produto(s) copiados para a ${nomeLoja(loja)}.${faltou.length ? ` Não achei no cadastro desta loja: ${faltou.join(", ")}.` : ""}` };
}
