import "server-only";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { LojaId } from "@/lib/lojas";

/** Produtos ativos da loja para as buscas (rótulo "código — descrição"). */
export async function opcoesProdutos(loja: LojaId) {
  const rows = await db.query.produtos.findMany({ where: eq(schema.produtos.loja, loja), orderBy: asc(schema.produtos.descricao) });
  return rows.filter((p) => p.ativo).map((p) => ({ id: p.id, rotulo: p.codigo ? `${p.codigo} — ${p.descricao}` : p.descricao, unidade: p.unidade, valor: p.valorUnit, omie: !!p.omieId }));
}
export async function opcoesFornecedores() {
  return db.query.fornecedores.findMany({ where: eq(schema.fornecedores.ativo, true), orderBy: asc(schema.fornecedores.nome) });
}
