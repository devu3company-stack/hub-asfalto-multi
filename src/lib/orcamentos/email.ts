import "server-only";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import nodemailer from "nodemailer";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "../db";
import type { DadosOrcamento } from "@/db/schema";
import { getConfig, type Config } from "../integrations/store";
import { getSetting, setSetting } from "../settings";
import { AI_PROVIDERS, extrairJson, type AiProvider } from "../ai";
import { LOJAS, lojaValida, type LojaId } from "../lojas";
import { marcaDa } from "../email/envio";

/*
 * Pedidos de cotação por e-mail (uma caixa do Gmail por loja, lida por IMAP com senha de app).
 * Só lê e-mails que chegaram depois da conexão; não marca nada como lido nem mexe na caixa.
 * O orçamento usa o mesmo motor do WhatsApp (canal "email"); as respostas saem da mesma conta, na mesma conversa.
 */

const O = schema.orcamentos;
type Caixa = { loja: LojaId; user: string; pass: string; fromName: string; responder: boolean };
type Msg = NonNullable<DadosOrcamento["emails"]>[number];

const imap = (c: { user: string; pass: string }) =>
  new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: c.user, pass: c.pass.replace(/\s+/g, "") }, logger: false, socketTimeout: 60_000 });

export async function testarGmail(cfg: Config) {
  if (!cfg.user || !cfg.pass) throw new Error("Preencha o e-mail e a senha de app.");
  const c = imap({ user: cfg.user, pass: cfg.pass });
  try {
    await c.connect();
    const lock = await c.getMailboxLock("INBOX");
    const total = c.mailbox ? c.mailbox.exists : 0;
    lock.release();
    return `Conectado. ${total} e-mails na caixa de entrada; o hub vai ler só os que chegarem daqui em diante.`;
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    throw new Error(/auth|credential|invalid/i.test(m) ? "O Gmail recusou o login. Confira o e-mail e use uma senha de app (não a senha normal)." : m);
  } finally {
    await c.logout().catch(() => {});
  }
}

async function caixas(): Promise<Caixa[]> {
  const out: Caixa[] = [];
  for (const l of LOJAS) {
    const cfg = await getConfig(`gmail_cotacoes@${l.id}`).catch(() => null);
    if (cfg?.user && cfg.pass) out.push({ loja: l.id, user: cfg.user.trim().toLowerCase(), pass: cfg.pass, fromName: cfg.fromName || l.nome, responder: !/^n/i.test(cfg.responder ?? "sim") });
  }
  return out;
}

/** Tira a parte citada ("Em ... escreveu:", linhas com ">") para a IA ler só o que o cliente escreveu agora. */
function textoNovo(m: ParsedMail) {
  const bruto = m.text || String(m.html || "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  const linhas: string[] = [];
  for (const l of bruto.split(/\r?\n/)) {
    if (/^\s*(Em .+escreveu:|On .+wrote:|-{2,}\s*Mensagem original|De: .+@)/i.test(l)) break;
    if (/^\s*>/.test(l)) continue;
    linhas.push(l);
  }
  return linhas.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
}

function automatico(m: ParsedMail, de: string, dono: string) {
  const h = (k: string) => String(m.headers.get(k) ?? "").toLowerCase();
  return de === dono || /no-?reply|mailer-daemon|postmaster|notifica|newsletter|bounce/i.test(de)
    || !!m.headers.get("list-unsubscribe") || /bulk|list|junk/.test(h("precedence")) || (h("auto-submitted") && h("auto-submitted") !== "no");
}

/** A IA decide se é pedido de cotação; sem IA, usa as mesmas palavras do WhatsApp. */
async function ehCotacao(assunto: string, texto: string) {
  const { INTENCAO } = await import("./index");
  const provider = (await getSetting("ia.provedor")) as AiProvider;
  const cfg = AI_PROVIDERS.includes(provider) ? await getConfig(provider) : null;
  if (cfg) {
    const j = await extrairJson<{ cotacao?: boolean }>(provider, cfg,
      "Você recebe um e-mail que chegou numa empresa que vende asfalto frio e produtos de pavimentação. Responda só JSON {\"cotacao\": true|false}. " +
      "true só se a pessoa está pedindo preço, orçamento, cotação ou quer comprar produtos. false para fornecedores oferecendo algo, propaganda, boletos, notas fiscais, currículos, avisos de sistemas e respostas sem pedido.",
      `Assunto: ${assunto}\n\n${texto.slice(0, 3000)}`).catch(() => null);
    if (j && typeof j.cotacao === "boolean") return j.cotacao;
  }
  return INTENCAO.test(`${assunto}\n${texto}`);
}

const prefixo = (s: string) => (/^re:/i.test(s) ? s : `Re: ${s}`);

/** Responde o cliente pela caixa da loja, na mesma conversa do e-mail dele. */
export async function responderCliente(orcamentoId: string, texto: string, anexos: { nome: string; conteudo: Buffer; mime: string }[] = []) {
  const o = await db.query.orcamentos.findFirst({ where: eq(O.id, orcamentoId) });
  if (!o?.dados.email) throw new Error("Orçamento sem e-mail do cliente.");
  const cx = (await caixas()).find((c) => c.loja === o.loja);
  if (!cx) return false;
  const emails = o.dados.emails ?? [];
  const ultimo = [...emails].reverse().find((e) => e.deCliente);
  const ids = emails.map((e) => e.messageId).filter(Boolean) as string[];
  const assunto = prefixo(ultimo?.assunto || "Orçamento");
  const marca = await marcaDa(lojaValida(o.loja));
  const corpo = `${texto}\n\n${cx.fromName}${marca.site ? `\n${marca.site}` : ""}`;
  const info = await nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: cx.user, pass: cx.pass.replace(/\s+/g, "") } }).sendMail({
    from: { name: cx.fromName, address: cx.user }, to: o.dados.email, subject: assunto, text: corpo,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;line-height:1.5">${corpo.split("\n").map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\*(.+?)\*/g, "<b>$1</b>")).join("<br>")}</div>`,
    ...(ultimo?.messageId ? { inReplyTo: ultimo.messageId, references: ids } : {}),
    attachments: anexos.map((a) => ({ filename: a.nome, content: a.conteudo, contentType: a.mime })),
  });
  const novo: Msg = { deCliente: false, texto, assunto, messageId: info.messageId ?? null, em: new Date().toISOString() };
  await db.update(O).set({ dados: sql`jsonb_set(${O.dados}, '{emails}', coalesce(${O.dados}->'emails', '[]'::jsonb) || ${JSON.stringify([novo])}::jsonb)`, updatedAt: new Date() }).where(eq(O.id, orcamentoId));
  return true;
}

/** Lê uma caixa: só os e-mails com UID maior que o último já visto. Na primeira vez, só marca o ponto de partida. */
async function lerCaixa(cx: Caixa) {
  const chave = `cotacoes.email.${cx.loja}`;
  const estado = JSON.parse((await getSetting(chave)) || "{}") as { uidValidity?: string; ultimoUid?: number; conta?: string };
  const c = imap(cx);
  const novos: { uid: number; m: ParsedMail }[] = [];
  await c.connect();
  try {
    const lock = await c.getMailboxLock("INBOX");
    try {
      const mb = c.mailbox;
      if (!mb) return;
      const validade = String(mb.uidValidity);
      if (estado.uidValidity !== validade || estado.conta !== cx.user || !estado.ultimoUid) {
        await setSetting(chave, JSON.stringify({ uidValidity: validade, ultimoUid: Math.max(0, Number(mb.uidNext) - 1), conta: cx.user }));
        return;
      }
      let maior = estado.ultimoUid;
      for await (const msg of c.fetch(`${estado.ultimoUid + 1}:*`, { uid: true, source: true }, { uid: true })) {
        if (msg.uid <= estado.ultimoUid || !msg.source) continue;
        maior = Math.max(maior, msg.uid);
        if (novos.length < 30) novos.push({ uid: msg.uid, m: await simpleParser(msg.source) });
      }
      if (maior > estado.ultimoUid) await setSetting(chave, JSON.stringify({ ...estado, ultimoUid: maior }));
    } finally { lock.release(); }
  } finally { await c.logout().catch(() => {}); }

  for (const { m } of novos) await tratarEmail(cx, m).catch((e) => console.error("cotação por e-mail:", e instanceof Error ? e.message : e));
}

async function tratarEmail(cx: Caixa, m: ParsedMail) {
  const remetente = m.from?.value?.[0];
  const de = String(remetente?.address ?? "").toLowerCase();
  if (!de || automatico(m, de, cx.user)) return;
  const assunto = (m.subject ?? "").slice(0, 200);
  const texto = textoNovo(m);
  if (!texto && !assunto) return;
  const msg: Msg = { deCliente: true, texto, assunto, messageId: m.messageId ?? null, em: (m.date ?? new Date()).toISOString() };

  const aberto = await db.query.orcamentos.findFirst({
    where: and(eq(O.canal, "email"), eq(O.loja, cx.loja), eq(O.status, "coletando"), sql`${O.dados}->>'email' = ${de}`, gt(O.updatedAt, new Date(Date.now() - 7 * 86400_000))),
  });
  let id = aberto?.id;
  if (aberto) {
    if ((aberto.dados.emails ?? []).some((e) => e.messageId && e.messageId === msg.messageId)) return;
    await db.update(O).set({ dados: { ...aberto.dados, emails: [...(aberto.dados.emails ?? []), msg] }, updatedAt: new Date() }).where(eq(O.id, aberto.id));
  } else {
    if (!(await ehCotacao(assunto, texto))) return;
    const nome = remetente?.name && !remetente.name.includes("@") ? remetente.name.trim().slice(0, 80) : null;
    const [o] = await db.insert(O).values({ loja: cx.loja, canal: "email", status: "coletando", dados: { email: de, nome, contato: nome || null, perguntas: 0, emails: [msg] } }).returning({ id: O.id });
    id = o.id;
  }
  const { continuarOrcamentoEmail } = await import("./index");
  await continuarOrcamentoEmail(id!, cx.responder);
}

let ultimaLeitura = 0;
/** Chamado pelo worker a cada minuto; lê as caixas a cada 2 minutos. */
export async function lerCaixasCotacao() {
  if (Date.now() - ultimaLeitura < 110_000) return;
  ultimaLeitura = Date.now();
  for (const cx of await caixas()) await lerCaixa(cx).catch((e) => console.error(`cotações por e-mail (${cx.loja}):`, e instanceof Error ? e.message : e));
}

/** Envia um e-mail avulso pela caixa do Gmail de cotações da loja. false = a loja não tem essa caixa ligada (ou o SMTP da loja existe). */
export async function enviarPeloGmail(e: { loja: LojaId; para: string; assunto: string; texto: string; html?: string; anexos?: { nome: string; conteudo: Buffer; mime: string }[] }) {
  if (await getConfig(`smtp@${e.loja}`).catch(() => null)) return false; // SMTP da loja tem preferência
  const cx = (await caixas()).find((c) => c.loja === e.loja);
  if (!cx) return false;
  await nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: cx.user, pass: cx.pass.replace(/\s+/g, "") } }).sendMail({
    from: { name: cx.fromName, address: cx.user }, to: e.para, subject: e.assunto, text: e.texto, html: e.html,
    attachments: (e.anexos ?? []).map((a) => ({ filename: a.nome, content: a.conteudo, contentType: a.mime })),
  });
  return true;
}
