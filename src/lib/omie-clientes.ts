import "server-only";
import { and, eq, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { call } from "./integrations/omie";
import type { Config } from "./integrations/store";
import { omieDaLoja } from "./lojas-server";
import { LOJAS, type LojaId } from "./lojas";
import { getSetting, setSetting } from "./settings";

/*
 * Clientes do Omie para o agente de orçamento: uma cópia local (para achar pelo telefone, que o Omie não filtra),
 * atualizada a cada 6 h. Consultas na hora: títulos em atraso e tabela de preço.
 */

const C = schema.omieClientes;
const dig = (s?: string | null) => String(s ?? "").replace(/\D/g, "");

type ClienteBruto = {
  codigo_cliente_omie?: number; razao_social?: string; nome_fantasia?: string; cnpj_cpf?: string; email?: string;
  telefone1_ddd?: string; telefone1_numero?: string; telefone2_ddd?: string; telefone2_numero?: string;
  cep?: string; cidade?: string; estado?: string; inativo?: string; tags?: { tag?: string }[];
  recomendacoes?: { codigo_vendedor?: number };
};

/** DDD + número só com dígitos, nas duas formas (com e sem o 9 do celular). */
export function formasTelefone(t?: string | null) {
  let d = dig(t).replace(/^0+/, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.length < 10 || d.length > 11) return [];
  const ddd = d.slice(0, 2), n = d.slice(2);
  return [...new Set([d, n.length === 9 && n.startsWith("9") ? ddd + n.slice(1) : n.length === 8 ? `${ddd}9${n}` : d])];
}

async function vendedores(cfg: Config) {
  const mapa = new Map<string, string>();
  try {
    for (let pagina = 1; pagina <= 20; pagina++) {
      const r = await call<{ cadastro?: { codigo?: number; email?: string }[]; total_de_paginas?: number }>(cfg, "geral/vendedores/", "ListarVendedores", { pagina, registros_por_pagina: 100, apenas_importado_api: "N" });
      for (const v of r.cadastro ?? []) if (v.codigo && v.email) mapa.set(String(v.codigo), v.email.trim().toLowerCase());
      if (pagina >= (r.total_de_paginas ?? 1)) break;
    }
  } catch (e) { console.error("Omie/vendedores:", e instanceof Error ? e.message : e); }
  return mapa;
}

/** Copia todos os clientes de um Omie. Devolve quantos vieram. */
export async function sincronizarClientesOmie(loja: LojaId) {
  const { cfg, destino } = await omieDaLoja(loja);
  if (!cfg) throw new Error("Omie não conectado.");
  const vend = await vendedores(cfg);
  const vistos: string[] = [];
  for (let pagina = 1; pagina <= 400; pagina++) {
    const r = await call<{ clientes_cadastro?: ClienteBruto[]; total_de_paginas?: number }>(cfg, "geral/clientes/", "ListarClientes", { pagina, registros_por_pagina: 500, apenas_importado_api: "N" });
    const linhas = (r.clientes_cadastro ?? []).filter((c) => c.codigo_cliente_omie).map((c) => {
      const codigo = String(c.codigo_cliente_omie);
      const vc = c.recomendacoes?.codigo_vendedor ? String(c.recomendacoes.codigo_vendedor) : null;
      return {
        id: `${destino}:${codigo}`, loja: destino, codigo,
        documento: dig(c.cnpj_cpf) || null,
        nome: (c.nome_fantasia || c.razao_social || "Cliente").trim().slice(0, 120),
        email: c.email?.split(/[;,\s]+/)[0]?.trim().toLowerCase() || null,
        telefones: [...formasTelefone(`${c.telefone1_ddd ?? ""}${c.telefone1_numero ?? ""}`), ...formasTelefone(`${c.telefone2_ddd ?? ""}${c.telefone2_numero ?? ""}`)],
        cep: dig(c.cep) || null, cidade: c.cidade?.replace(/\s*\(.*\)$/, "") || null, uf: c.estado || null,
        tags: (c.tags ?? []).map((t) => String(t.tag ?? "").trim()).filter(Boolean),
        vendedorCodigo: vc, vendedorEmail: vc ? vend.get(vc) ?? null : null,
        inativo: c.inativo === "S", atualizadoEm: new Date(),
      };
    });
    for (let i = 0; i < linhas.length; i += 200) {
      const lote = linhas.slice(i, i + 200);
      await db.insert(C).values(lote).onConflictDoUpdate({
        target: C.id,
        set: { documento: sql`excluded.documento`, nome: sql`excluded.nome`, email: sql`excluded.email`, telefones: sql`excluded.telefones`, cep: sql`excluded.cep`, cidade: sql`excluded.cidade`, uf: sql`excluded.uf`, tags: sql`excluded.tags`, vendedorCodigo: sql`excluded.vendedor_codigo`, vendedorEmail: sql`excluded.vendedor_email`, inativo: sql`excluded.inativo`, atualizadoEm: sql`excluded.atualizado_em` },
      });
    }
    vistos.push(...linhas.map((l) => l.id));
    if (pagina >= (r.total_de_paginas ?? 1)) break;
  }
  // Quem saiu do Omie sai da cópia.
  if (vistos.length) await db.delete(C).where(and(eq(C.loja, destino), notInArray(C.id, vistos)));
  await setSetting(`omie.clientes.${destino}`, JSON.stringify({ em: new Date().toISOString(), total: vistos.length }));
  return { destino, total: vistos.length };
}

export async function estadoSincronizacao(loja: LojaId) {
  const { destino } = await omieDaLoja(loja);
  try { return { destino, ...(JSON.parse((await getSetting(`omie.clientes.${destino}`)) || "{}") as { em?: string; total?: number }) }; }
  catch { return { destino }; }
}

/** Worker: atualiza a cópia a cada 6 h (cada Omie uma vez). */
export async function rotinaClientesOmie() {
  const feitos = new Set<string>();
  for (const l of LOJAS) {
    const { cfg, destino } = await omieDaLoja(l.id);
    if (!cfg || feitos.has(destino)) continue;
    feitos.add(destino);
    const e = await estadoSincronizacao(l.id);
    if (e.em && Date.now() - Date.parse(e.em) < 6 * 3600_000) continue;
    await sincronizarClientesOmie(l.id).catch((err) => console.error(`Omie/clientes (${destino}):`, err instanceof Error ? err.message : err));
  }
}

export type ClienteAchado = typeof C.$inferSelect;

/** Procura o cliente pelo CPF/CNPJ, e-mail ou telefone, nessa ordem. */
export async function acharClienteOmie(loja: LojaId, p: { documento?: string | null; email?: string | null; telefone?: string | null }): Promise<ClienteAchado | null> {
  const { destino } = await omieDaLoja(loja);
  const conds = [];
  const doc = dig(p.documento);
  if (doc.length === 11 || doc.length === 14) conds.push(eq(C.documento, doc));
  if (p.email) conds.push(eq(C.email, p.email.trim().toLowerCase()));
  const tels = formasTelefone(p.telefone);
  if (tels.length) conds.push(sql`${C.telefones} && ${sql.raw(`ARRAY[${tels.map((t) => `'${t}'`).join(",")}]::text[]`)}`);
  if (!conds.length) return null;
  const achados = await db.select().from(C).where(and(eq(C.loja, destino), eq(C.inativo, false), or(...conds))).limit(10);
  if (!achados.length) return null;
  // Prefere quem bate pelo documento, depois pelo e-mail.
  return achados.find((a) => doc && a.documento === doc) ?? achados.find((a) => p.email && a.email === p.email.toLowerCase()) ?? achados[0];
}

/** Títulos a receber em atraso do cliente. null = não deu para consultar. */
export async function titulosEmAtraso(loja: LojaId, codigoCliente: string) {
  const { cfg } = await omieDaLoja(loja);
  if (!cfg) return null;
  try {
    const r = await call<{ conta_receber_cadastro?: { valor_documento?: number; data_vencimento?: string; status_titulo?: string }[] }>(cfg, "financas/contareceber/", "ListarContasReceber", {
      pagina: 1, registros_por_pagina: 100, apenas_importado_api: "N", filtrar_cliente: Number(codigoCliente), filtrar_por_status: "ATRASADO",
    });
    const t = (r.conta_receber_cadastro ?? []).filter((x) => !x.status_titulo || /atras/i.test(x.status_titulo));
    return { quantidade: t.length, total: Math.round(t.reduce((s, x) => s + (Number(x.valor_documento) || 0), 0) * 100) / 100 };
  } catch (e) {
    // O Omie responde erro quando não há registros.
    if (/n[ãa]o existem registros/i.test(String(e instanceof Error ? e.message : e))) return { quantidade: 0, total: 0 };
    console.error("Omie/títulos:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Preço de um produto numa tabela de preço do Omie. null = não achou ou não deu para ler. */
export async function precoNaTabela(loja: LojaId, tabela: string, codigoProdutoOmie: string | null) {
  if (!codigoProdutoOmie) return null;
  const { cfg } = await omieDaLoja(loja);
  if (!cfg) return null;
  const r = await call<unknown>(cfg, "produtos/tabelaprecos/", "ListarTabelaItens", { nPagina: 1, nRegPorPagina: 500, nCodTabPreco: Number(tabela) });
  // A resposta traz uma lista de itens com o código do produto e o valor na tabela; procuramos sem depender do nome exato do campo.
  let achado: number | null = null;
  const anda = (v: unknown) => {
    if (achado !== null || !v || typeof v !== "object") return;
    if (Array.isArray(v)) { v.forEach(anda); return; }
    const o = v as Record<string, unknown>;
    const cod = o.nCodProd ?? o.codigo_produto ?? o.nCodProduto;
    const valor = o.nValorTabela ?? o.valor_tabela ?? o.nPrecoTabela ?? o.nValor;
    if (cod !== undefined && String(cod) === String(codigoProdutoOmie) && Number(valor) > 0) { achado = Number(valor); return; }
    Object.values(o).forEach(anda);
  };
  anda(r);
  return achado;
}

/** Usuário do hub que é o vendedor do cliente no Omie (pelo e-mail). */
export async function usuarioDoVendedor(email: string | null | undefined) {
  if (!email) return null;
  const u = await db.query.users.findFirst({ where: eq(sql`lower(${schema.users.email})`, email.toLowerCase()), columns: { id: true, name: true } });
  return u ?? null;
}


/** Cadastra (ou atualiza, pelo CPF/CNPJ) o cliente no Omie e na cópia local. */
/** Endereço pelo CEP (BrasilAPI, depois ViaCEP). O Omie exige a UF no cadastro para lançar orçamento. */
export async function enderecoDoCep(cep?: string | null): Promise<{ uf: string; cidade: string; bairro: string; rua: string } | null> {
  const d = dig(cep);
  if (d.length !== 8) return null;
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cep/v2/${d}`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (r.ok) { const j = await r.json(); if (j.state) return { uf: j.state, cidade: j.city ?? "", bairro: j.neighborhood ?? "", rua: j.street ?? "" }; }
  } catch { /* tenta o próximo */ }
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    if (r.ok) { const j = await r.json(); if (j.uf) return { uf: j.uf, cidade: j.localidade ?? "", bairro: j.bairro ?? "", rua: j.logradouro ?? "" }; }
  } catch { /* sem endereço */ }
  return null;
}

/** Completa no Omie o endereço (UF, cidade, CEP) de um cliente que está sem, para o orçamento poder ser lançado. */
export async function completarEnderecoOmie(loja: LojaId, codigo: string, cep?: string | null) {
  const e = await enderecoDoCep(cep);
  if (!e) return false;
  const { cfg } = await omieDaLoja(loja);
  if (!cfg) return false;
  await call(cfg, "geral/clientes/", "AlterarCliente", {
    codigo_cliente_omie: Number(codigo), estado: e.uf, cidade: e.cidade, cep: dig(cep), ...(e.bairro ? { bairro: e.bairro } : {}), ...(e.rua ? { endereco: e.rua } : {}),
  });
  await db.update(C).set({ uf: e.uf, cidade: e.cidade, cep: dig(cep) }).where(eq(C.codigo, codigo));
  return true;
}

export async function cadastrarClienteOmie(loja: LojaId, c: { nome: string; documento: string; email: string | null; telefone: string | null; cep: string | null; cidade: string | null; contato?: string | null }) {
  const { cfg, destino } = await omieDaLoja(loja);
  if (!cfg) throw new Error("Omie não conectado");
  const doc = dig(c.documento);
  if (doc.length !== 11 && doc.length !== 14) throw new Error("CPF/CNPJ inválido");
  const ja = await acharClienteOmie(loja, { documento: doc });
  if (ja) return { ...ja, novo: false };
  const tel = formasTelefone(c.telefone)[0] ?? "";
  const end = await enderecoDoCep(c.cep);
  const r = await call<{ codigo_cliente_omie: number }>(cfg, "geral/clientes/", "UpsertClienteCpfCnpj", {
    ...(end ? { estado: end.uf, ...(end.bairro ? { bairro: end.bairro } : {}), ...(end.rua ? { endereco: end.rua } : {}) } : {}),
    cnpj_cpf: doc, razao_social: c.nome.slice(0, 60), nome_fantasia: c.nome.slice(0, 100), email: c.email ?? "",
    pessoa_fisica: doc.length === 11 ? "S" : "N", telefone1_ddd: tel.slice(0, 2), telefone1_numero: tel.slice(2),
    cep: dig(c.cep), cidade: end?.cidade || c.cidade || "", codigo_pais: "1058", ...(c.contato && doc.length === 14 ? { contato: c.contato.slice(0, 100) } : {}), tags: [{ tag: "Orçamento pelo hub" }],
  });
  const codigo = String(r.codigo_cliente_omie);
  const linha = { id: `${destino}:${codigo}`, loja: destino, codigo, documento: doc, nome: c.nome.slice(0, 120), email: c.email?.toLowerCase() ?? null,
    telefones: formasTelefone(c.telefone), cep: dig(c.cep) || null, cidade: end?.cidade || c.cidade, uf: end?.uf ?? null, tags: ["Orçamento pelo hub"], vendedorCodigo: null, vendedorEmail: null, inativo: false, atualizadoEm: new Date() };
  await db.insert(C).values(linha).onConflictDoNothing();
  return { ...linha, novo: true };
}
