import "server-only";
import { call } from "../integrations/omie";
import type { Config } from "../integrations/store";

/**
 * Chamadas do Omie usadas em Compras e estoque.
 * - Pedido de compra: produtos/pedidocompra/ › IncluirPedCompra (exemplo oficial da Ajuda do Omie)
 * - Recebimento de NF-e: produtos/recebimentonfe/ › ConsultarRecebimento (pela chave) e ConcluirRecebimento
 * - Movimento de estoque: estoque/ajuste/ › IncluirAjusteEstoque (origem AJU, tipo ENT/SAI, motivo)
 * O Omie devolve o erro em "faultstring"; `call` transforma em exceção com a mensagem dele.
 */

const dataBR = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

export type ParamsCompra = { categoria: string; parcela: string; localEstoque?: string; contaCorrente?: string };

export async function incluirPedidoCompra(cfg: Config, p: {
  codInt: string; fornecedorOmieId: string; previsao: Date; numero?: string; obs?: string;
  itens: { codInt: string; produtoOmieId: string; unidade?: string | null; quantidade: number; valorUnit: number; obs?: string }[];
}, par: ParamsCompra) {
  const r = await call<{ nCodPed?: number; cNumero?: string; cCodStatus?: string; cDescStatus?: string }>(cfg, "produtos/pedidocompra/", "IncluirPedCompra", {
    cabecalho_incluir: {
      cCodIntPed: p.codInt, dDtPrevisao: dataBR(p.previsao), cCodParc: par.parcela || "000", nQtdeParc: 1, cCodCateg: par.categoria,
      nCodFor: p.fornecedorOmieId, ...(par.contaCorrente ? { nCodCC: par.contaCorrente } : {}),
      ...(p.numero ? { cNumPedido: p.numero } : {}), cObs: p.obs ?? "", cObsInt: "Criado pelo Hub Asfalto Multi",
    },
    produtos_incluir: p.itens.map((i) => ({
      cCodIntItem: i.codInt, nCodProd: i.produtoOmieId, ...(i.unidade ? { cUnidade: i.unidade } : {}), nQtde: i.quantidade, nValUnit: i.valorUnit,
      cObs: i.obs ?? "", cCodCateg: par.categoria, ...(par.localEstoque ? { codigo_local_estoque: par.localEstoque } : {}),
    })),
  });
  if (!r.nCodPed) throw new Error(r.cDescStatus || "O Omie não devolveu o código do pedido.");
  return { id: String(r.nCodPed), numero: r.cNumero ?? null };
}

/** Acha no Omie o recebimento da nota pela chave de acesso (o Omie busca as NF-e na SEFAZ sozinho). */
export async function consultarRecebimento(cfg: Config, chave: string) {
  const r = await call<{ cabec?: { nIdReceb?: number; cEtapa?: string }; nIdReceb?: number }>(cfg, "produtos/recebimentonfe/", "ConsultarRecebimento", { cChaveNfe: chave });
  const id = r.cabec?.nIdReceb ?? r.nIdReceb;
  if (!id) throw new Error("Essa nota ainda não apareceu no Omie (Compras › Recebimento de NF-e). Tente de novo mais tarde.");
  return { id: String(id), etapa: r.cabec?.cEtapa ?? null };
}

/** Conclui o recebimento no Omie: dá entrada no estoque e gera o contas a pagar, como no botão "Concluir" do Omie. */
export async function concluirRecebimento(cfg: Config, idReceb: string) {
  await call(cfg, "produtos/recebimentonfe/", "ConcluirRecebimento", { ide: { nIdReceb: Number(idReceb) } });
}

export type Movimento = { produtoOmieId: string; quantidade: number; tipo: "ENT" | "SAI"; motivo: string; localEstoque?: string; obs: string; valor?: number; data?: Date };

export async function ajustarEstoque(cfg: Config, m: Movimento) {
  const r = await call<{ id_ajuste?: number; codigo_status?: string; descricao_status?: string }>(cfg, "estoque/ajuste/", "IncluirAjusteEstoque", {
    ...(m.localEstoque ? { codigo_local_estoque: Number(m.localEstoque) } : {}),
    id_prod: Number(m.produtoOmieId), data: dataBR(m.data ?? new Date()), quan: String(m.quantidade), obs: m.obs.slice(0, 200),
    origem: "AJU", tipo: m.tipo, motivo: m.motivo, ...(m.valor ? { valor: m.valor } : {}),
  });
  return r.id_ajuste ? String(r.id_ajuste) : null;
}

export type FornecedorOmie = {
  codigo_cliente_omie?: number; razao_social?: string; nome_fantasia?: string; cnpj_cpf?: string; email?: string;
  telefone1_ddd?: string; telefone1_numero?: string; inativo?: string; tags?: { tag?: string }[];
};

/** Cadastros do Omie marcados como Fornecedor (etiqueta "Fornecedor"). */
export async function listarFornecedores(cfg: Config) {
  const out: FornecedorOmie[] = [];
  for (let pagina = 1; pagina <= 200; pagina++) {
    const r = await call<{ clientes_cadastro?: FornecedorOmie[]; total_de_paginas?: number }>(
      cfg, "geral/clientes/", "ListarClientes", { pagina, registros_por_pagina: 500, apenas_importado_api: "N" },
    );
    out.push(...(r.clientes_cadastro ?? []).filter((c) => (c.tags ?? []).some((t) => /fornecedor/i.test(t.tag ?? ""))));
    if (pagina >= (r.total_de_paginas ?? 1)) break;
  }
  return out;
}

export type Opcao = { codigo: string; descricao: string };

/** Acha a primeira lista de objetos na resposta do Omie (cada método usa um nome diferente). */
function primeiraLista(r: unknown): Record<string, unknown>[] {
  if (Array.isArray(r)) return r as Record<string, unknown>[];
  if (r && typeof r === "object") for (const v of Object.values(r)) if (Array.isArray(v) && v.length && typeof v[0] === "object") return v as Record<string, unknown>[];
  return [];
}
const campo = (o: Record<string, unknown>, nomes: string[]) => { for (const n of nomes) if (o[n] !== undefined && o[n] !== null && o[n] !== "") return String(o[n]); return ""; };

/** Opções para a tela de Configurações: categorias de despesa, condições de pagamento e locais de estoque. */
export async function opcoesOmie(cfg: Config) {
  const tenta = async (fn: () => Promise<Opcao[]>) => { try { return await fn(); } catch { return null; } };
  const [categorias, parcelas, locais] = await Promise.all([
    tenta(async () => primeiraLista(await call(cfg, "geral/categorias/", "ListarCategorias", { pagina: 1, registros_por_pagina: 500 }))
      .filter((c) => c.conta_inativa !== "S" && c.totalizadora !== "S" && (c.conta_despesa === "S" || String(c.codigo ?? "").startsWith("2")))
      .map((c) => ({ codigo: campo(c, ["codigo"]), descricao: campo(c, ["descricao", "descricao_padrao"]) })).filter((c) => c.codigo)),
    tenta(async () => primeiraLista(await call(cfg, "geral/parcelas/", "ListarParcelas", { pagina: 1, registros_por_pagina: 500 }))
      .map((p) => ({ codigo: campo(p, ["nCodigo", "cCodigo", "codigo", "cCodParc"]), descricao: campo(p, ["cDescricao", "descricao", "cDescParc"]) })).filter((p) => p.codigo)),
    tenta(async () => primeiraLista(await call(cfg, "estoque/local/", "ListarLocaisEstoque", { nPagina: 1, nRegPorPagina: 100 }))
      .map((l) => ({ codigo: campo(l, ["codigo_local_estoque", "nCodLocal", "codigo"]), descricao: campo(l, ["descricao", "cDescricao", "nome"]) })).filter((l) => l.codigo)),
  ]);
  return { categorias, parcelas, locais };
}
