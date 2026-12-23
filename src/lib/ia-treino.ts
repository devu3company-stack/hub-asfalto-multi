import "server-only";
import { randomUUID } from "node:crypto";
import { getSetting, setSetting } from "./settings";

/** Base de conhecimento da IA: textos curtos que a equipe escreve (perguntas frequentes, regras, políticas). */
export type ItemConhecimento = { id: string; titulo: string; texto: string; ativo: boolean; atualizadoEm: string };

const CHAVE = "ia.conhecimento";
/** Limite do que vai para a IA em cada resposta (os itens ativos, na ordem da lista). */
export const LIMITE_CONHECIMENTO = 20000;

export async function listarConhecimento(): Promise<ItemConhecimento[]> {
  try {
    const v = JSON.parse((await getSetting(CHAVE)) || "[]");
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

async function gravar(itens: ItemConhecimento[]) { await setSetting(CHAVE, JSON.stringify(itens)); }

export async function salvarItem(dados: { id?: string; titulo: string; texto: string; ativo: boolean }) {
  const itens = await listarConhecimento();
  const agora = new Date().toISOString();
  const i = dados.id ? itens.findIndex((x) => x.id === dados.id) : -1;
  const item = { id: i >= 0 ? itens[i].id : randomUUID(), titulo: dados.titulo.slice(0, 120), texto: dados.texto.slice(0, 8000), ativo: dados.ativo, atualizadoEm: agora };
  if (i >= 0) itens[i] = item; else itens.push(item);
  await gravar(itens);
}

export async function removerItem(id: string) { await gravar((await listarConhecimento()).filter((x) => x.id !== id)); }

export async function moverItem(id: string, dir: -1 | 1) {
  const itens = await listarConhecimento();
  const i = itens.findIndex((x) => x.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= itens.length) return;
  [itens[i], itens[j]] = [itens[j], itens[i]];
  await gravar(itens);
}

/** Texto que entra nas instruções da IA. Corta no limite para não estourar o tamanho da conversa. */
export async function conhecimentoParaIA() {
  const ativos = (await listarConhecimento()).filter((x) => x.ativo && x.texto.trim());
  if (!ativos.length) return "";
  let out = "\n\nBASE DE CONHECIMENTO DA EMPRESA (escrita pela equipe; use como verdade e não contradiga):";
  for (const x of ativos) {
    const bloco = `\n\n## ${x.titulo}\n${x.texto.trim()}`;
    if (out.length + bloco.length > LIMITE_CONHECIMENTO) break;
    out += bloco;
  }
  return out;
}
