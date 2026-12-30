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

/** Tempo de resposta da IA no WhatsApp: espera antes de responder (junta mensagens seguidas) e "tempo de digitação". */
export type TempoResposta = { esperaSeg: number; digitar: boolean; maxDigitarSeg: number };
export const TEMPO_PADRAO: TempoResposta = { esperaSeg: 15, digitar: true, maxDigitarSeg: 20 };
const limita = (n: unknown, min: number, max: number, padrao: number) => { const v = Number(n); return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : padrao; };

export async function tempoResposta(): Promise<TempoResposta> {
  try {
    const v = JSON.parse((await getSetting("ia.tempo")) || "{}") as Partial<TempoResposta>;
    return { esperaSeg: limita(v.esperaSeg, 2, 300, TEMPO_PADRAO.esperaSeg), digitar: v.digitar ?? TEMPO_PADRAO.digitar, maxDigitarSeg: limita(v.maxDigitarSeg, 0, 120, TEMPO_PADRAO.maxDigitarSeg) };
  } catch { return { ...TEMPO_PADRAO }; }
}
export async function salvarTempoResposta(t: TempoResposta) { await setSetting("ia.tempo", JSON.stringify(t)); }

/** Segundos de "digitação" para um texto: ~6 caracteres por segundo, até o máximo configurado. */
export function segundosDigitando(t: TempoResposta, texto: string) {
  return t.digitar ? Math.min(t.maxDigitarSeg, Math.round(texto.length / 6)) : 0;
}

/** Recesso: sem pessoas para atender. Quem pedir atendente recebe esta mensagem e a IA continua ajudando (não pausa). */
export type Recesso = { ligado: boolean; mensagem: string };
export const RECESSO_PADRAO = "No momento nossa equipe está de recesso de fim de ano, então não tenho uma pessoa disponível para te atender agora. Mas eu continuo te ajudando por aqui e já consigo montar o seu orçamento!";
export async function recesso(): Promise<Recesso> {
  try {
    const v = JSON.parse((await getSetting("ia.recesso")) || "null") as Partial<Recesso> | null;
    if (!v) return { ligado: true, mensagem: RECESSO_PADRAO }; // pedido do Jesimiel (30/12/2026): já começa ligado
    return { ligado: Boolean(v.ligado), mensagem: v.mensagem?.trim() || RECESSO_PADRAO };
  } catch { return { ligado: false, mensagem: RECESSO_PADRAO }; }
}
export async function salvarRecesso(r: Recesso) { await setSetting("ia.recesso", JSON.stringify(r)); }
