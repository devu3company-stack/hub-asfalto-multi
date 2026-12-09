import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "../db";
import { encrypt } from "../crypto";
import { getConfig, type Config } from "../integrations/store";
import { getSetting, setSetting } from "../settings";
import { graph, baixarMidiaOficial } from "./oficial";
import { conexao, conexaoOficialPorId, configOficial, type Conexao } from "./conexoes";
import { MAX_MIDIA, paraOuvir, type Midia, type TipoMidia } from "./midia";
import { handleIncoming } from "./service";

/*
 * WhatsApp coexistente (Meta: "Onboard WhatsApp Business app users").
 * O número continua no app WhatsApp Business do celular e passa a funcionar também pela API oficial.
 * Fluxo: cadastro incorporado (Embedded Signup) → troca do código pelo token → inscrição do app na conta
 * → sincronização de contatos e histórico (uma vez cada, em até 24 h).
 * Depois disso chegam pelo webhook: mensagens enviadas pelo celular (smb_message_echoes), histórico (history),
 * contatos (smb_app_state_sync) e avisos de desconexão (account_update).
 */

const K = schema.waConexoes, C = schema.waChats, M = schema.waMessages;

export type EstadoCoex = {
  em: string; // quando conectou
  contatos?: { pedido?: string; erro?: string };
  historico?: { pedido?: string; erro?: string; progresso?: number; recusado?: boolean };
  desconectado?: string; // data em que a empresa desconectou pelo celular
};

const chave = (cxId: string) => `whatsapp.coex.${cxId}`;
export async function estadoCoex(cxId: string): Promise<EstadoCoex | null> {
  try { return JSON.parse((await getSetting(chave(cxId))) || "null"); } catch { return null; }
}
async function salvarEstado(cxId: string, e: EstadoCoex) { await setSetting(chave(cxId), JSON.stringify(e)); }

async function meta(cfg: Config, token: string, path: string, init: RequestInit = {}) {
  const r = await fetch(`${graph(cfg)}/${path}`, {
    ...init, cache: "no-store", signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error?.error_user_msg ?? data?.error?.message ?? `Meta respondeu ${r.status}`);
  return data;
}

/** O que falta no app (Integrações) para o botão funcionar. */
export function faltaParaCoexistencia(app: Config | null) {
  const falta: string[] = [];
  if (!app) return ["a integração WhatsApp — API oficial"];
  if (!app.appId) falta.push("o ID do app");
  if (!app.appSecret) falta.push("a chave secreta do app");
  if (!app.configId) falta.push("o ID da configuração do cadastro incorporado");
  return falta;
}

/** Dados públicos para abrir a janela da Meta (nada secreto). */
export async function dadosCadastroIncorporado() {
  const app = await getConfig("whatsapp_oficial");
  const falta = faltaParaCoexistencia(app);
  return { appId: app?.appId ?? "", configId: app?.configId ?? "", versao: app?.apiVersion || "v21.0", falta };
}

/**
 * Conclui a conexão depois que a pessoa terminou a janela da Meta.
 * O código vale só 30 segundos: a troca acontece aqui, assim que o navegador devolve.
 */
export async function concluirCoexistencia(p: { code: string; wabaId: string; phoneNumberId?: string; userId: string | null; nome?: string }) {
  const app = await getConfig("whatsapp_oficial");
  const falta = faltaParaCoexistencia(app);
  if (!app || falta.length) throw new Error(`Falta preencher em Integrações: ${falta.join(", ")}.`);
  const wabaId = p.wabaId.replace(/\D/g, "");
  if (!wabaId) throw new Error("A Meta não devolveu a conta do WhatsApp. Tente de novo.");

  // 1) código → token do negócio (usuário do sistema de integração)
  const u = new URL(`${graph(app)}/oauth/access_token`);
  u.searchParams.set("client_id", app.appId!);
  u.searchParams.set("client_secret", app.appSecret!);
  u.searchParams.set("code", p.code);
  const tr = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  const tj = await tr.json().catch(() => ({}));
  if (!tr.ok || !tj.access_token) throw new Error(tj?.error?.message ?? "A Meta não trocou o código pelo token (ele vale só 30 segundos). Tente de novo.");
  const token = String(tj.access_token);

  // 2) inscreve o app nos avisos (webhook) desta conta
  await meta(app, token, `${wabaId}/subscribed_apps`, { method: "POST" });

  // 3) acha o número (a Meta nem sempre devolve o ID no fluxo de coexistência)
  let pid = (p.phoneNumberId ?? "").replace(/\D/g, "");
  let numero: string | null = null, nomeVerificado: string | null = null;
  const lista = await meta(app, token, `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type`);
  const nums = (lista.data ?? []) as { id: string; display_phone_number?: string; verified_name?: string; is_on_biz_app?: boolean }[];
  const achado = nums.find((n) => n.id === pid) ?? nums.find((n) => n.is_on_biz_app) ?? nums[0];
  if (achado) { pid = achado.id; numero = (achado.display_phone_number ?? "").replace(/\D/g, "") || null; nomeVerificado = achado.verified_name ?? null; }
  if (!pid) throw new Error("A conta conectada não tem número de telefone. Confira no Gerenciador do WhatsApp.");

  // 4) grava a conexão (o número NÃO é registrado de novo: na coexistência ele já está registrado)
  const outro = await db.query.waConexoes.findFirst({ where: eq(K.phoneNumberId, pid) });
  const dados = { nome: p.nome?.trim() || nomeVerificado || `WhatsApp ${numero?.slice(-4) ?? pid.slice(-4)}`, tipo: "oficial", phoneNumberId: pid, wabaId, numero, tokenCripto: encrypt(token), userId: p.userId };
  let cx: Conexao;
  if (outro) { await db.update(K).set(dados).where(eq(K.id, outro.id)); cx = (await conexao(outro.id))!; }
  else { await db.insert(K).values({ id: `of_${pid}`, ...dados }).onConflictDoNothing(); cx = (await conexao(`of_${pid}`))!; }

  // 5) contatos e histórico: uma vez cada, em até 24 h
  const estado: EstadoCoex = { em: new Date().toISOString() };
  await salvarEstado(cx.id, estado);
  await sincronizar(cx.id, "contatos").catch(() => null);
  await sincronizar(cx.id, "historico").catch(() => null);
  return { conexaoId: cx.id, nome: dados.nome, numero };
}

/** Pede à Meta os contatos ou o histórico do app. Só dá para pedir uma vez cada, nas 24 h depois de conectar. */
export async function sincronizar(cxId: string, tipo: "contatos" | "historico") {
  const cx = await conexao(cxId);
  const cfg = cx ? await configOficial(cx) : null;
  if (!cx || !cfg?.accessToken || !cx.phoneNumberId) throw new Error("Número não encontrado.");
  const e = (await estadoCoex(cxId)) ?? { em: new Date().toISOString() };
  const atual = e[tipo];
  if (atual?.pedido) return e; // já pedido: a Meta não aceita pedir de novo
  if (Date.now() - new Date(e.em).getTime() > 24 * 3600_000) {
    throw new Error("Passaram 24 horas da conexão. Para sincronizar, a empresa precisa desconectar no celular e conectar de novo.");
  }
  try {
    const r = await meta(cfg, cfg.accessToken, `${cx.phoneNumberId}/smb_app_data`, {
      method: "POST", body: JSON.stringify({ messaging_product: "whatsapp", sync_type: tipo === "contatos" ? "smb_app_state_sync" : "history" }),
    });
    e[tipo] = { ...(e[tipo] ?? {}), pedido: String(r.request_id ?? "ok"), erro: undefined };
  } catch (err) {
    e[tipo] = { ...(e[tipo] ?? {}), erro: err instanceof Error ? err.message : String(err) };
  }
  await salvarEstado(cxId, e);
  if (e[tipo]?.erro) throw new Error(e[tipo]!.erro);
  return e;
}

// ───────────────────────── Webhook ─────────────────────────

export const CAMPOS_COEX = new Set(["smb_message_echoes", "history", "smb_app_state_sync", "account_update"]);

type MidiaMeta = { id?: string; mime_type?: string; caption?: string; filename?: string };
type MsgMeta = { id: string; from?: string; to?: string; to_user_id?: string; from_user_id?: string; timestamp?: string; type: string; text?: { body: string } } & Record<string, unknown>;
const TIPOS: Record<string, TipoMidia> = { image: "imagem", audio: "audio", video: "video", document: "documento", sticker: "figurinha" };

const soDigitos = (x?: string | null) => (x ?? "").replace(/\D/g, "");

function textoDe(m: MsgMeta) {
  const tipo = TIPOS[m.type];
  const info = tipo ? (m[m.type] as MidiaMeta | undefined) : undefined;
  if (m.text?.body) return { texto: m.text.body, tipo, info };
  if (tipo) return { texto: info?.caption ?? "", tipo, info };
  if (m.type === "location") return { texto: "[localização]", tipo, info };
  if (m.type === "media_placeholder") return { texto: "[mídia não incluída no histórico]", tipo, info };
  return { texto: `[${m.type}]`, tipo, info };
}

async function baixar(cfg: Config | null, tipo: TipoMidia | undefined, info: MidiaMeta | undefined): Promise<Midia | null> {
  if (!cfg || !tipo || !info?.id) return null;
  try {
    const d = await baixarMidiaOficial(cfg, info.id);
    return d.buffer.length <= MAX_MIDIA ? await paraOuvir({ buffer: d.buffer, mime: info.mime_type ?? d.mime, nome: info.filename ?? null, tipo }) : null;
  } catch { return null; }
}

/** Trata um "change" do webhook que é da coexistência. Devolve true se tratou. */
type Contato = { type?: string; action?: string; contact?: { full_name?: string; first_name?: string; phone_number?: string } };
type Historico = { metadata?: { progress?: number }; errors?: { code?: number }[]; threads?: { id: string; messages?: MsgMeta[] }[] };
type Valor = { metadata?: { phone_number_id?: string }; event?: string; message_echoes?: MsgMeta[]; state_sync?: Contato[]; history?: Historico[] };

export async function tratarCoexistencia(field: string, v: Valor) {
  if (!CAMPOS_COEX.has(field)) return false;
  const pid = String(v.metadata?.phone_number_id ?? "");

  if (field === "account_update") {
    const ev = String(v.event ?? "");
    if (/PARTNER_REMOVED|ACCOUNT_OFFBOARDED/.test(ev)) {
      const alvo = pid ? await db.query.waConexoes.findFirst({ where: and(eq(K.tipo, "oficial"), eq(K.phoneNumberId, pid)) }) : null;
      const todas = alvo ? [alvo] : await db.query.waConexoes.findMany({ where: eq(K.tipo, "oficial") });
      for (const cx of todas) {
        const e = await estadoCoex(cx.id);
        if (e) await salvarEstado(cx.id, { ...e, desconectado: new Date().toISOString() });
      }
    }
    if (/ACCOUNT_RECONNECTED/.test(ev) && pid) {
      const cx = await db.query.waConexoes.findFirst({ where: eq(K.phoneNumberId, pid) });
      const e = cx ? await estadoCoex(cx.id) : null;
      if (cx && e) await salvarEstado(cx.id, { ...e, desconectado: undefined });
    }
    return true;
  }

  if (!pid) return true;
  const cx = await conexaoOficialPorId(pid);
  const cfg = await configOficial(cx);

  // Mensagem enviada pelo celular (app WhatsApp Business): entra na conversa como "humano" e pausa a IA.
  if (field === "smb_message_echoes") {
    for (const m of v.message_echoes ?? []) {
      const chat = soDigitos(m.to ?? m.to_user_id);
      if (!chat) continue;
      const { texto, tipo, info } = textoDe(m);
      const midia = await baixar(cfg, tipo, info);
      await handleIncoming({ conexaoId: cx.id, id: `of_${m.id}`, chat, channel: "oficial", fromMe: true, text: texto, midia,
        midiaFalhou: tipo && !midia ? { tipo, nome: info?.filename ?? null } : undefined });
    }
    return true;
  }

  // Contatos da agenda do app: atualizam o nome das conversas.
  if (field === "smb_app_state_sync") {
    for (const s of v.state_sync ?? []) {
      if (s.type && s.type !== "contact") continue;
      const tel = soDigitos(s.contact?.phone_number);
      const nome = s.contact?.full_name || s.contact?.first_name;
      if (!tel || !nome || s.action === "remove") continue;
      await db.update(C).set({ name: nome }).where(and(eq(C.conexaoId, cx.id), eq(C.chat, tel)));
    }
    return true;
  }

  // Histórico (até 180 dias): grava com a data original, sem disparar IA nem automações.
  if (field === "history") {
    const e = (await estadoCoex(cx.id)) ?? { em: new Date().toISOString() };
    for (const bloco of v.history ?? []) {
      if ((bloco.errors ?? []).some((x) => x.code === 2593109)) { e.historico = { ...(e.historico ?? {}), recusado: true }; continue; }
      if (typeof bloco.metadata?.progress === "number") e.historico = { ...(e.historico ?? {}), progresso: bloco.metadata.progress };
      for (const t of bloco.threads ?? []) {
        const chat = soDigitos(t.id);
        if (!chat) continue;
        let ultima: { em: Date; texto: string } | null = null;
        for (const m of t.messages ?? []) {
          const { texto } = textoDe(m);
          const fromMe = soDigitos(m.from) !== chat;
          const em = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
          await db.insert(M).values({ id: `of_${m.id}`, conexaoId: cx.id, chat, channel: "oficial", fromMe, sentBy: fromMe ? "humano" : "cliente", text: texto, createdAt: em })
            .onConflictDoNothing();
          if (!ultima || em > ultima.em) ultima = { em, texto };
        }
        if (ultima) {
          const ja = await db.query.waChats.findFirst({ where: and(eq(C.conexaoId, cx.id), eq(C.chat, chat)) });
          if (!ja) await db.insert(C).values({ conexaoId: cx.id, chat, channel: "oficial", lastText: ultima.texto, lastAt: ultima.em }).onConflictDoNothing();
          else if (!ja.lastAt || ja.lastAt < ultima.em) await db.update(C).set({ lastText: ultima.texto, lastAt: ultima.em }).where(and(eq(C.conexaoId, cx.id), eq(C.chat, chat)));
        }
      }
    }
    await salvarEstado(cx.id, e);
    return true;
  }
  return true;
}

/** Aviso de histórico recusado que a Meta manda sem o envelope entry/changes. */
export async function tratarHistoricoSemEnvelope(body: Valor & { entry?: unknown }) {
  if (!Array.isArray(body?.history) || body.entry) return false;
  await tratarCoexistencia("history", body);
  return true;
}
