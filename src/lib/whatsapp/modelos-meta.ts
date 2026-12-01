import "server-only";
import { createHash } from "crypto";
import type { Config } from "../integrations/store";
import type { Midia } from "./midia";
import { graph, enviarParaMeta, subirMidia } from "./oficial";
import { arquivoServe, componentesDoEnvio, idModelo, interpretarModelo, previaModelo, type ModeloMeta, type ModeloPronto } from "./modelos";

export type EnvioModelo = { nome: string; idioma: string; valores: Record<string, string> };

const g = globalThis as unknown as { __waModelos?: Map<string, { ate: number; lista: ModeloPronto[] }>; __waModeloMidia?: Map<string, { ate: number; id: string }> };
const listas = (g.__waModelos ??= new Map());
const midias = (g.__waModeloMidia ??= new Map());
const hash = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");

/** Modelos aprovados da conta do WhatsApp Business (guardados por 2 minutos). */
export async function listarModelos(cfg: Config): Promise<ModeloPronto[]> {
  const waba = String(cfg.wabaId ?? "").replace(/\D/g, "");
  if (!waba) throw new Error("Falta o ID da conta do WhatsApp Business (WABA). Preencha em Integrações › WhatsApp API oficial ou no cadastro do número.");
  const chave = `${waba}:${hash(cfg.accessToken ?? "")}`;
  const guardado = listas.get(chave);
  if (guardado && guardado.ate > Date.now()) return guardado.lista;

  const raiz = graph(cfg);
  let url: string | null = `${raiz}/${waba}/message_templates?fields=name,language,status,category,parameter_format,components&limit=100`;
  const todos: ModeloMeta[] = [];
  for (let i = 0; url && i < 20; i++) {
    const r: Response = await fetch(url, { headers: { Authorization: `Bearer ${cfg.accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`A Meta não listou os modelos: ${d?.error?.message ?? r.status}. Confira o ID da conta (WABA) e se o token tem a permissão whatsapp_business_management.`);
    todos.push(...((d.data ?? []) as ModeloMeta[]));
    // o token só vai para o próprio endereço da Meta
    const prox = String(d.paging?.next ?? "");
    url = prox.startsWith("https://graph.facebook.com/") ? prox : null;
  }
  const lista = todos.filter((m) => m.status === "APPROVED").map(interpretarModelo).sort((a, b) => a.nome.localeCompare(b.nome));
  listas.set(chave, { ate: Date.now() + 120_000, lista });
  return lista;
}

export async function modeloAprovado(cfg: Config, nome: string, idioma: string) {
  const m = (await listarModelos(cfg)).find((x) => x.id === idModelo(nome, idioma));
  if (!m) throw new Error(`O modelo "${nome}" (${idioma}) não está aprovado nesta conta da Meta.`);
  if (m.motivo) throw new Error(m.motivo);
  return m;
}

/** Sobe o arquivo do cabeçalho uma vez por número e reaproveita por um dia (útil nos disparos). */
async function midiaId(cfg: Config, arquivo: Midia) {
  const chave = `${cfg.phoneNumberId}:${hash(arquivo.buffer)}`;
  const ja = midias.get(chave);
  if (ja && ja.ate > Date.now()) return ja.id;
  const id = await subirMidia(cfg, arquivo);
  midias.set(chave, { ate: Date.now() + 86400_000, id });
  return id;
}

/** Envia um modelo aprovado. A definição vem sempre da Meta: da tela chegam só o nome, o idioma e os valores. */
export async function enviarModelo(cfg: Config, para: string, m: ModeloPronto, valores: Record<string, string>, arquivo?: Midia) {
  if (m.midia && (!arquivo || !arquivoServe(m.midia, arquivo.mime))) throw new Error("Anexe o arquivo do tipo que o modelo pede no cabeçalho.");
  componentesDoEnvio(m, valores, m.midia ? { id: "conferencia" } : undefined); // confere os campos antes de subir o arquivo
  const midia = m.midia && arquivo ? { id: await midiaId(cfg, arquivo), nome: arquivo.nome } : undefined;
  const componentes = componentesDoEnvio(m, valores, midia);
  const r = await enviarParaMeta(cfg, para, { type: "template", template: { name: m.nome, language: { code: m.idioma }, ...(componentes.length ? { components: componentes } : {}) } });
  return { id: r.id, texto: previaModelo(m, valores) };
}
