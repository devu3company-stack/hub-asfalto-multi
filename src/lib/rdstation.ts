import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { getSetting, setSetting } from "./settings";
import { normalizarTelefone } from "./disparos-texto";
import { salvarContato } from "./email/contatos";

/**
 * Importação do RD Station CRM (API v1, token do usuário: RD CRM › Perfil › Token da API).
 * Traz funis e etapas, negociações (com contato, empresa, valor, fonte, responsável, ganha/perdida)
 * e, se pedir, os contatos com e-mail para a base do E-mail marketing.
 * Pode rodar de novo: o que já veio é atualizado (chave "rd:<id>"), nada se duplica.
 * O token só fica na memória enquanto a importação roda.
 */
const BASE = process.env.RD_CRM_BASE ?? "https://crm.rdstation.com/api/v1";
const CHAVE = "rd.importacao";
type Obj = Record<string, unknown>;
export type Progresso = { status: "rodando" | "ok" | "erro"; etapa: string; negociacoes: number; novas: number; contatos: number; total?: number; erro?: string; inicio: string; fim?: string };

let rodando = false;
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
const idDe = (o: unknown) => String((o as Obj)?._id ?? (o as Obj)?.id ?? "");
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v)).trim();
const data = (v: unknown) => { const d = v ? new Date(String(v)) : null; return d && !isNaN(d.getTime()) ? d : null; };

async function rd(token: string, caminho: string, params: Record<string, string | number> = {}): Promise<unknown> {
  const q = new URLSearchParams({ token, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const r = await fetch(`${BASE}${caminho}?${q}`, { headers: { accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (r.status === 429 || r.status >= 500) { await dorme(3000 * (tentativa + 1)); continue; } // limite de requisições do RD
    if (r.status === 401 || r.status === 403) throw new Error("O RD Station recusou o token. Confira em RD Station CRM › Perfil › Token da API.");
    if (!r.ok) throw new Error(`RD Station respondeu ${r.status} em ${caminho}.`);
    return r.json();
  }
  throw new Error("O RD Station está limitando as requisições. Tente de novo em alguns minutos.");
}

/** Lista paginada: aceita {deals:[...], has_more} ou um array direto. */
async function* paginas(token: string, caminho: string, campo: string) {
  for (let page = 1; page < 500; page++) {
    const r = await rd(token, caminho, { page, limit: 200 });
    const lista = (Array.isArray(r) ? r : ((r as Obj)[campo] as unknown[]) ?? []) as Obj[];
    yield { lista, total: Number((r as Obj)?.total) || undefined };
    const temMais = Array.isArray(r) ? lista.length === 200 : (r as Obj).has_more === true || ((r as Obj).has_more === undefined && lista.length === 200);
    if (!temMais || !lista.length) return;
    await dorme(600);
  }
}

export async function progressoRd(): Promise<Progresso | null> {
  try { return JSON.parse(await getSetting(CHAVE)) as Progresso; } catch { return null; }
}

/** Só confere o token (para avisar na hora se estiver errado). */
export async function testarTokenRd(token: string) {
  await rd(token, "/deal_pipelines");
}

export function iniciarImportacaoRd(token: string, opts: { contatos: boolean }) {
  if (rodando) throw new Error("Já tem uma importação do RD Station rodando.");
  rodando = true;
  const p: Progresso = { status: "rodando", etapa: "Lendo funis e etapas", negociacoes: 0, novas: 0, contatos: 0, inicio: new Date().toISOString() };
  const salvar = () => setSetting(CHAVE, JSON.stringify(p)).catch(() => null);
  void (async () => {
    try {
      await salvar();
      await importar(token, opts, p, salvar);
      p.status = "ok"; p.etapa = "Concluída";
    } catch (e) {
      p.status = "erro"; p.erro = e instanceof Error ? e.message : String(e);
    } finally {
      p.fim = new Date().toISOString(); rodando = false; await salvar();
    }
  })();
}

async function importar(token: string, opts: { contatos: boolean }, p: Progresso, salvar: () => Promise<unknown>) {
  const F = schema.crmFunis, E = schema.crmEtapas, N = schema.crmNegociacoes;

  // 1) Funis e etapas do RD → mesmos nomes no hub (reaproveita o que já existe com o mesmo nome)
  const etapaDoRd = new Map<string, { funilId: string; etapaId: string }>();
  const pipes = await rd(token, "/deal_pipelines");
  const listaPipes = (Array.isArray(pipes) ? pipes : ((pipes as Obj).deal_pipelines as Obj[]) ?? []) as Obj[];
  const funis = await db.select().from(F);
  let ordemFunil = funis.reduce((m, f) => Math.max(m, f.ordem), 0);
  for (const pipe of listaPipes) {
    const nome = str(pipe.name) || "Funil do RD Station";
    let funil = funis.find((f) => f.nome.toLowerCase() === nome.toLowerCase());
    if (!funil) { [funil] = await db.insert(F).values({ nome, ordem: ++ordemFunil }).returning(); funis.push(funil); }
    let estagios = ((pipe.deal_stages ?? pipe.stages) as Obj[] | undefined) ?? [];
    if (!estagios.length) {
      const r = await rd(token, "/deal_stages", { deal_pipeline_id: idDe(pipe), limit: 200 });
      estagios = (Array.isArray(r) ? r : ((r as Obj).deal_stages as Obj[]) ?? []) as Obj[];
    }
    const etapas = await db.select().from(E).where(eq(E.funilId, funil.id)).orderBy(asc(E.ordem));
    for (const [i, st] of estagios.entries()) {
      const nomeE = str(st.name) || `Etapa ${i + 1}`;
      let et = etapas.find((e) => e.nome.toLowerCase() === nomeE.toLowerCase());
      if (!et) { [et] = await db.insert(E).values({ funilId: funil.id, nome: nomeE, ordem: Number(st.order) || i + 1 }).returning(); etapas.push(et); }
      etapaDoRd.set(idDe(st), { funilId: funil.id, etapaId: et.id });
    }
  }

  // Funil reserva para negociações com etapa desconhecida
  let reserva: { funilId: string; etapaId: string } | null = null;
  const garantirReserva = async () => {
    if (reserva) return reserva;
    let f = funis.find((x) => x.nome === "RD Station (importado)");
    if (!f) [f] = await db.insert(F).values({ nome: "RD Station (importado)", ordem: ++ordemFunil }).returning();
    let e = await db.query.crmEtapas.findFirst({ where: eq(E.funilId, f.id) });
    if (!e) [e] = await db.insert(E).values({ funilId: f.id, nome: "Importadas", ordem: 1 }).returning();
    return (reserva = { funilId: f.id, etapaId: e.id });
  };

  const usuarios = new Map((await db.select({ id: schema.users.id, email: schema.users.email }).from(schema.users)).map((u) => [u.email.toLowerCase(), u.id]));
  const vistos = new Set<string>();

  // 2) Negociações
  p.etapa = "Importando negociações"; await salvar();
  for await (const { lista, total } of paginas(token, "/deals", "deals")) {
    if (total) p.total = total;
    for (const d of lista) {
      const extId = `rd:${idDe(d)}`;
      if (extId === "rd:") continue;
      const stage = d.deal_stage as Obj | undefined;
      const destino = etapaDoRd.get(idDe(stage)) ?? (await garantirReserva());
      const contato = ((d.contacts as Obj[] | undefined) ?? [])[0] ?? {};
      const email = str(((contato.emails as Obj[] | undefined) ?? [])[0]?.email).toLowerCase() || null;
      const fone = normalizarTelefone(str(((contato.phones as Obj[] | undefined) ?? [])[0]?.phone));
      const win = d.win;
      const status = win === true ? "ganha" : win === false ? "perdida" : "andamento";
      const dono = str((d.user as Obj | undefined)?.email).toLowerCase();
      const dados = {
        funilId: destino.funilId, etapaId: destino.etapaId,
        titulo: str(d.name) || str(contato.name) || "Negociação do RD Station",
        contato: str(contato.name) || null, empresa: str((d.organization as Obj | undefined)?.name) || null,
        telefone: fone, email, valor: Number(d.amount_total ?? d.amount ?? 0) || 0,
        qualificacao: Math.max(0, Math.min(5, Number(d.rating) || 0)),
        fonte: str((d.deal_source as Obj | undefined)?.name) || "RD Station",
        previsaoFechamento: data(d.prediction_date), responsavelId: usuarios.get(dono) ?? null,
        status, motivoPerda: status === "perdida" ? str((d.deal_lost_reason as Obj | undefined)?.name) || null : null,
        fechadaEm: status === "andamento" ? null : data(d.closed_at), updatedAt: new Date(),
      };
      const [r] = await db.insert(N).values({ ...dados, externoId: extId, createdAt: data(d.created_at) ?? new Date() })
        .onConflictDoUpdate({ target: N.externoId, set: dados })
        .returning({ id: N.id, nova: sql<boolean>`(xmax = 0)` });
      p.negociacoes++;
      if (r?.nova) {
        p.novas++;
        await db.insert(schema.crmHistorico).values({ negociacaoId: r.id, tipo: "criada", texto: "Importada do RD Station CRM" });
      }
      if (opts.contatos && email && !vistos.has(email)) {
        vistos.add(email);
        if (await salvarContato({ email, nome: str(contato.name) || null, telefone: fone, origem: "rdstation", tags: ["rd-crm"], consentimento: "Importado do RD Station CRM" })) p.contatos++;
      }
    }
    await salvar();
  }

  // 3) Contatos do CRM que não têm negociação
  if (opts.contatos) {
    p.etapa = "Importando contatos"; await salvar();
    for await (const { lista } of paginas(token, "/contacts", "contacts")) {
      for (const c of lista) {
        const email = str(((c.emails as Obj[] | undefined) ?? [])[0]?.email).toLowerCase();
        if (!email || vistos.has(email)) continue;
        vistos.add(email);
        const fone = normalizarTelefone(str(((c.phones as Obj[] | undefined) ?? [])[0]?.phone));
        if (await salvarContato({ email, nome: str(c.name) || null, telefone: fone, origem: "rdstation", tags: ["rd-crm"], consentimento: "Importado do RD Station CRM" })) p.contatos++;
      }
      await salvar();
    }
  }
}
