import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import { pediuParaSair, variantesTelefone } from "../disparos-texto";
import { getConfig } from "../integrations/store";
import { getSetting } from "../settings";
import { AI_PROVIDERS, replyAsAgent, type AiProvider } from "../ai";
import { qrSend } from "./gateway";
import { conhecimentoParaIA, segundosDigitando, tempoResposta, recesso } from "@/lib/ia-treino";
import { contextoIA } from "../ia-contexto";
import { oficialSend } from "./oficial";
import { enviarModelo, modeloAprovado, type EnvioModelo } from "./modelos-meta";
import { leadDoWhatsApp } from "../crm";
import { disparar } from "../automacoes/motor";
import { rotuloMidia, salvarMidia, type Midia } from "./midia";
import { configOficial, conexao, conexaoPara, iaLigadaEm } from "./conexoes";
import { avisarForaDoExpediente, reabrirSePreciso, tratarRespostaNps } from "./atendimento";

export type Channel = "qr" | "oficial";
const M = schema.waMessages;
const C = schema.waChats;
const daConversa = (conexaoId: string, chat: string) => and(eq(C.conexaoId, conexaoId), eq(C.chat, chat));

/** Converte o identificador do WhatsApp na chave da conversa (número só com dígitos quando possível). */
export function chatKey(jidOrNumber: string) {
  if (jidOrNumber.endsWith("@s.whatsapp.net")) return jidOrNumber.split("@")[0].split(":")[0];
  if (jidOrNumber.includes("@")) return jidOrNumber;
  return jidOrNumber.replace(/\D/g, "");
}

/** Junta a conversa que estava com o código "@lid" na conversa do número real. */
export async function juntarLid(conexaoId: string, lid: string, numero: string) {
  if (!lid.endsWith("@lid") || lid === numero) return;
  const velha = await db.query.waChats.findFirst({ where: daConversa(conexaoId, lid) });
  if (!velha) return;
  await db.update(M).set({ chat: numero }).where(and(eq(M.conexaoId, conexaoId), eq(M.chat, lid)));
  const nova = await db.query.waChats.findFirst({ where: daConversa(conexaoId, numero) });
  if (nova) {
    await db.update(C).set({ name: nova.name ?? velha.name, optout: nova.optout || velha.optout }).where(daConversa(conexaoId, numero));
    await db.delete(C).where(daConversa(conexaoId, lid));
  } else {
    await db.update(C).set({ chat: numero }).where(daConversa(conexaoId, lid));
  }
}

async function touchChat(conexaoId: string, chat: string, channel: Channel, text: string, name?: string | null) {
  await db.insert(C).values({ conexaoId, chat, channel, name: name ?? null, lastText: text, lastAt: new Date() })
    .onConflictDoUpdate({ target: [C.conexaoId, C.chat], set: { channel, lastText: text, lastAt: new Date(), ...(name ? { name } : {}) } });
}

/** Pausa/retoma a IA numa conversa (sem número: em todas as conversas com esse cliente). */
export async function setAiPaused(chat: string, paused: boolean, conexaoId?: string) {
  await db.update(C).set({ aiPaused: paused }).where(conexaoId ? daConversa(conexaoId, chat) : eq(C.chat, chat));
}

/** `modelo`: envia um modelo aprovado da API oficial (a `midia`, se houver, vai no cabeçalho e o texto é montado pelo modelo). */
type Envio = { conexao?: string | null; userId?: string | null; vendedorId?: string | null; midia?: Midia; modelo?: EnvioModelo };

/** Envia pelo número certo (veja conexaoPara) e registra no histórico. Devolve o número usado. */
export async function sendMessage(chat: string, text: string, sentBy: "ia" | "humano" | "auto", opts: Envio = {}) {
  const conexaoId = await conexaoPara(chat, { conexaoId: opts.conexao, userId: opts.vendedorId });
  const cx = await conexao(conexaoId);
  const channel: Channel = cx?.tipo === "oficial" ? "oficial" : "qr";
  let id: string | undefined;
  if (opts.modelo) {
    if (channel !== "oficial") throw new Error("Modelos de mensagem só saem por um número da API oficial.");
    const cfg = cx ? await configOficial(cx) : null;
    if (!cfg) throw new Error("API oficial não configurada na aba Integrações.");
    const m = await modeloAprovado(cfg, opts.modelo.nome, opts.modelo.idioma);
    if (m.categoria === "MARKETING" && (await db.query.waChats.findFirst({ where: and(inArray(C.chat, variantesTelefone(chat)), eq(C.optout, true)), columns: { chat: true } }))) {
      throw new Error("Este cliente pediu para sair: não envie modelos de marketing para ele.");
    }
    const r = await enviarModelo(cfg, chat, m, opts.modelo.valores, m.midia ? opts.midia : undefined);
    id = r.id ? `of_${r.id}` : undefined;
    text = r.texto;
    if (!m.midia) opts = { ...opts, midia: undefined };
  } else if (channel === "oficial") {
    const cfg = cx ? await configOficial(cx) : null;
    if (!cfg) throw new Error("API oficial não configurada na aba Integrações.");
    const r = await oficialSend(cfg, chat, text, opts.midia);
    id = r.id ? `of_${r.id}` : undefined;
  } else {
    const r = await qrSend(conexaoId, chat, text, opts.midia);
    id = r.id ? `qr_${conexaoId}_${r.id}` : undefined;
  }
  const m = opts.midia;
  const registrar = async () => {
    const arquivo = m ? await salvarMidia(m) : null;
    const texto = text || (m ? rotuloMidia(m.tipo, m.nome) : "");
    await db.insert(M).values({ ...(id ? { id } : {}), conexaoId, chat, channel, fromMe: true, sentBy, userId: opts.userId ?? null, text: texto,
      ...(m ? { midia: arquivo, midiaTipo: m.tipo, midiaMime: m.mime, midiaNome: m.nome ?? null } : {}) })
      .onConflictDoNothing();
    await touchChat(conexaoId, chat, channel, texto);
    // Atendente humano assumiu: a IA para de responder nesta conversa.
    if (sentBy === "humano") await setAiPaused(chat, true, conexaoId);
  };
  // Modelo é cobrado e já foi aceito pela Meta: uma falha ao gravar não pode parecer falha de envio (e gerar reenvio).
  if (opts.modelo) await registrar().catch((e) => console.error("modelo enviado, mas não registrado:", id, e instanceof Error ? e.message : e));
  else await registrar();
  return conexaoId;
}

type Incoming = { id?: string; conexaoId: string; chat: string; channel: Channel; fromMe: boolean; name?: string | null; text: string; midia?: Midia | null; midiaFalhou?: { tipo: Midia["tipo"]; nome?: string | null } };

async function camposMidia(m: Incoming) {
  if (m.midia) {
    const arquivo = await salvarMidia(m.midia);
    return { text: m.text || rotuloMidia(m.midia.tipo, m.midia.nome), extra: { midia: arquivo, midiaTipo: m.midia.tipo, midiaMime: m.midia.mime, midiaNome: m.midia.nome ?? null } };
  }
  if (m.midiaFalhou) return { text: m.text || `${rotuloMidia(m.midiaFalhou.tipo, m.midiaFalhou.nome)} (abra no celular)`, extra: {} };
  return { text: m.text, extra: {} };
}

/** Mensagem que chegou (cliente) ou que foi enviada direto pelo celular (fromMe). */
export async function handleIncoming(m: Incoming) {
  const cx = await conexao(m.conexaoId);
  if (!cx) return; // número desconhecido (sessão removida)
  if (m.fromMe) {
    if (m.id && (await db.query.waMessages.findFirst({ where: eq(M.id, m.id) }))) return; // eco do envio pelo hub
    const f = await camposMidia(m);
    await db.insert(M).values({ ...(m.id ? { id: m.id } : {}), conexaoId: m.conexaoId, chat: m.chat, channel: m.channel, fromMe: true, sentBy: "humano", userId: cx.userId, text: f.text, ...f.extra })
      .onConflictDoNothing();
    await touchChat(m.conexaoId, m.chat, m.channel, f.text, m.name);
    await setAiPaused(m.chat, true, m.conexaoId); // respondeu pelo celular = humano assumiu
    return;
  }

  if (m.id && (await db.query.waMessages.findFirst({ where: eq(M.id, m.id) }))) return; // repetida
  const f = await camposMidia(m);
  const inserted = await db.insert(M)
    .values({ ...(m.id ? { id: m.id } : {}), conexaoId: m.conexaoId, chat: m.chat, channel: m.channel, fromMe: false, sentBy: "cliente", text: f.text, ...f.extra })
    .onConflictDoNothing().returning({ id: M.id });
  if (!inserted.length) return;
  await touchChat(m.conexaoId, m.chat, m.channel, f.text, m.name);
  await reabrirSePreciso(m.conexaoId, m.chat);

  // Resposta da pesquisa NPS (nota ou comentário): não vai para a IA nem para as automações.
  if (m.text && (await tratarRespostaNps(m.conexaoId, m.chat, m.text).catch(() => false))) return;

  // O lead por CPF/CNPJ funciona em todos os números; o lead fica com o dono do número.
  // Nos números com IA (os de venda), toda conversa nova também vira lead no funil.
  if (m.text) leadDoWhatsApp({ chat: m.chat, nome: m.name, texto: m.text, responsavelId: cx.userId, todaConversa: Boolean(cx.iaLigada), conexao: cx.nome ?? m.conexaoId }).catch((e) => console.error("lead:", e instanceof Error ? e.message : e));

  // "SAIR" vale em qualquer número: não recebe mais disparos, follow-up nem remarketing.
  if (pediuParaSair(m.text)) {
    await db.update(C).set({ optout: true }).where(eq(C.chat, m.chat));
    await sendMessage(m.chat, "Tudo bem! Você não vai mais receber nossas mensagens automáticas. Se precisar, é só chamar aqui. 🙂", "auto", { conexao: m.conexaoId }).catch(() => null);
    return;
  }

  // Fora do expediente: aviso automático (nos números sem IA).
  await avisarForaDoExpediente(m.conexaoId, m.chat, cx.iaLigada).catch((e) => console.error("expediente:", e instanceof Error ? e.message : e));

  // IA e automações só respondem nos números em que foram ligadas.
  if (!cx.iaLigada) {
    // IA desligada neste número: só rodam as automações que escolheram este número de propósito.
    await disparar("whatsapp.mensagem", { chat: m.chat, telefone: m.chat, conexao: m.conexaoId, vendedorId: cx.userId, nome: m.name ?? null, texto: m.text }, inserted[0].id, { soDoNumero: true })
      .catch((e) => console.error("automação:", e instanceof Error ? e.message : e));
    return;
  }

  // Agente de orçamento: cliente pediu preço/orçamento (ou está no meio de um). Pergunta o que falta e monta o PDF.
  const conversaPausada = (await db.query.waChats.findFirst({ where: daConversa(m.conexaoId, m.chat), columns: { aiPaused: true } }))?.aiPaused;
  if (m.text && !conversaPausada) {
    const { orcamentoDaMensagem, continuarOrcamento } = await import("../orcamentos");
    const orc = await orcamentoDaMensagem(m.conexaoId, m.chat, m.text).catch((e) => { console.error("orçamento:", e instanceof Error ? e.message : e); return null; });
    if (orc) {
      continuarOrcamento(orc, { vendedorId: cx.userId }).catch((e) => console.error("orçamento:", e instanceof Error ? e.message : e));
      return;
    }
  }

  // Automações por palavra-chave respondem primeiro; se alguma pegou a mensagem, a IA não responde em cima.
  const pegou = await disparar("whatsapp.mensagem", { chat: m.chat, telefone: m.chat, conexao: m.conexaoId, vendedorId: cx.userId, nome: m.name ?? null, texto: m.text }, inserted[0].id)
    .catch((e) => { console.error("automação:", e instanceof Error ? e.message : e); return 0; });
  if (pegou) return;
  replyWithAI(m.conexaoId, m.chat, inserted[0].id).catch((e) => console.error("IA:", e instanceof Error ? e.message : e));
}

async function historico(conexaoId: string, chat: string) {
  const recent = await db.query.waMessages.findMany({ where: and(eq(M.conexaoId, conexaoId), eq(M.chat, chat)), orderBy: desc(M.createdAt), limit: 20 });
  return recent.reverse().map((x) => ({ fromCustomer: !x.fromMe, text: x.text }));
}

export async function gerarResposta(conexaoId: string, chat: string, extra = "") {
  const provider = (await getSetting("ia.provedor")) as AiProvider;
  if (!AI_PROVIDERS.includes(provider)) return null;
  const cfg = await getConfig(provider);
  if (!cfg) return null;
  const history = await historico(conexaoId, chat);
  const instructions = await getSetting("ia.instrucoes");
  const ultimas = history.slice(-4).filter((h) => h.fromCustomer).map((h) => h.text).join("\n");
  // Com o agente de orçamento ligado neste número, preço, estoque e frete são só com ele: a IA comum não informa valores.
  const { configDaConexao } = await import("../orcamentos");
  const agente = await configDaConexao(conexaoId).catch(() => null);
  const [contexto, conhecimento] = await Promise.all([contextoIA(ultimas, chat, Boolean(agente)).catch(() => ""), conhecimentoParaIA().catch(() => "")]);
  const regraAgente = agente
    ? "\n\nIMPORTANTE: nunca informe preço, valor, desconto, estoque ou valor de frete, nem confirme valores de orçamentos. Se o cliente quiser preço, orçamento ou comprar, peça qual produto e quantos ele precisa: o orçamento é montado pelo sistema." +
      (agente.prazoEntrega ? ` Prazo de entrega que você pode informar: ${agente.prazoEntrega} (o vendedor confirma a data).` : " Sobre prazo de entrega, diga que o vendedor confirma junto com o frete.")
    : "";
  const rec = await recesso();
  const regraRecesso = rec.ligado
    ? `\n\nRECESSO: a equipe está de recesso e não há pessoas para atender agora. Se o cliente pedir para falar com uma pessoa, atendente ou vendedor, diga com as suas palavras: "${rec.mensagem.replace(/"/g, "'")}" e continue ajudando você mesma. Não passe a conversa para uma pessoa.`
    : "";
  return replyAsAgent(provider, cfg, instructions + conhecimento + contexto + regraAgente + regraRecesso + (extra ? `\n\n${extra}` : ""), history);
}

/** Texto que a IA responderia, sem enviar (para o vendedor aprovar). */
export async function rascunhoIA(chat: string, extra = "", conexaoId?: string | null) {
  return (await gerarResposta(await conexaoPara(chat, { conexaoId }), chat, extra))?.text ?? null;
}

/** Usado pelas automações: responde com a IA no número da conversa. */
export async function responderComIA(chat: string, conexaoId?: string | null) {
  const cx = await conexaoPara(chat, { conexaoId });
  const a = await gerarResposta(cx, chat);
  if (!a?.text) return false;
  const rec1 = a.handoff ? await recesso() : null;
  await sendMessage(chat, rec1?.ligado ? rec1.mensagem : a.text, "ia", { conexao: cx });
  if (a.handoff && !rec1?.ligado) await setAiPaused(chat, true, cx);
  return true;
}

const espera = (seg: number) => new Promise((r) => setTimeout(r, seg * 1000));

async function replyWithAI(conexaoId: string, chat: string, mensagemId?: string) {
  if (!(await iaLigadaEm(conexaoId))) return;
  const row = await db.query.waChats.findFirst({ where: daConversa(conexaoId, chat) });
  if (row?.aiPaused) return;
  // Espera o tempo configurado em Treinamento da IA para juntar mensagens seguidas e não parecer robô.
  const tempo = await tempoResposta();
  await espera(Number(process.env.IA_ESPERA_SEG ?? tempo.esperaSeg));
  const last = await db.query.waMessages.findFirst({ where: and(eq(M.conexaoId, conexaoId), eq(M.chat, chat)), orderBy: desc(M.createdAt) });
  if (!last || last.fromMe) return; // já respondido, ou outra execução cuidou
  if (mensagemId && last.id !== mensagemId) return; // chegou mensagem mais nova: quem responde é a execução dela
  if ((await db.query.waChats.findFirst({ where: daConversa(conexaoId, chat), columns: { aiPaused: true } }))?.aiPaused) return;
  const answer = await gerarResposta(conexaoId, chat);
  if (!answer?.text) return;
  // "Digitando": um tempo proporcional ao tamanho da resposta; se o cliente escrever de novo nesse meio tempo, recomeça.
  const digitar = Number(process.env.IA_ESPERA_SEG ? 0 : segundosDigitando(tempo, answer.text));
  if (digitar > 0) {
    await espera(digitar);
    const depois = await db.query.waMessages.findFirst({ where: and(eq(M.conexaoId, conexaoId), eq(M.chat, chat)), orderBy: desc(M.createdAt) });
    if (!depois || depois.id !== last.id) return;
  }
  // Em recesso não há quem assuma: manda o aviso e a IA segue atendendo.
  const rec2 = answer.handoff ? await recesso() : null;
  await sendMessage(chat, rec2?.ligado ? rec2.mensagem : answer.text, "ia", { conexao: conexaoId });
  if (answer.handoff && !rec2?.ligado) await setAiPaused(chat, true, conexaoId);
}

/** Tela "Treinamento da IA": responde uma pergunta de teste como se fosse um cliente, sem enviar nada. */
export async function testarIA(pergunta: string, instrucoesRascunho?: string) {
  const provider = (await getSetting("ia.provedor")) as AiProvider;
  if (!AI_PROVIDERS.includes(provider)) return { erro: "Escolha a IA que responde em WhatsApp › Configurações." };
  const cfg = await getConfig(provider);
  if (!cfg) return { erro: "A IA escolhida ainda não foi conectada em Integrações." };
  const instructions = instrucoesRascunho?.trim() || (await getSetting("ia.instrucoes"));
  const [contexto, conhecimento] = await Promise.all([contextoIA(pergunta, "teste").catch(() => ""), conhecimentoParaIA().catch(() => "")]);
  const r = await replyAsAgent(provider, cfg, instructions + conhecimento + contexto, [{ fromCustomer: true, text: pergunta }]);
  return r ? { texto: r.text, passaria: r.handoff } : { erro: "A IA não respondeu." };
}
