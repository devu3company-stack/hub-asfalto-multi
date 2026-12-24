"use server";
import { sincronizarClientesOmie } from "@/lib/omie-clientes";
import { revalidatePath } from "next/cache";
import { audit, requireModule } from "@/lib/auth";
import type { FormMsg } from "@/components/ActionForm";
import { configOrcamento, descartarOrcamento, enviarOrcamento, marcarResultado, montarOrcamento, salvarConfigOrcamento } from "@/lib/orcamentos";
import { lerFaixas, lerPrecos, lerRegras, type ProdutoOrcamento } from "@/lib/orcamentos/config";

const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const n = Number(txt(f, k).replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

export async function salvarConfig(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("integracoes", "edit");
  const atual = await configOrcamento();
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
    loja: f.get("loja") === "lojadoasfalto" ? "lojadoasfalto" : "asfaltomulti",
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
  await audit(u.id, "orcamento.config", ligado ? "ligado" : "desligado");
  revalidatePath("/crm/orcamentos");
  return { ok: true, message: ligado ? "Salvo. O agente de orçamento está ligado." : "Salvo. O agente de orçamento está desligado." };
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

export async function atualizarClientesOmie(): Promise<FormMsg> {
  const u = await requireModule("integracoes", "edit");
  const c = await configOrcamento();
  try {
    const r = await sincronizarClientesOmie(c.loja === "lojadoasfalto" ? "lojadoasfalto" : "asfaltomulti");
    await audit(u.id, "orcamento.clientes_omie", String(r.total));
    revalidatePath("/crm/orcamentos/config");
    return { ok: true, message: `${r.total} clientes copiados do Omie.` };
  } catch (e) {
    return { ok: false, message: `Omie: ${e instanceof Error ? e.message : "não foi possível ler os clientes."}` };
  }
}
