/**
 * Modelos de mensagem (templates) da API oficial da Meta: leitura da definição, campos que precisam
 * ser preenchidos, montagem do envio e prévia. Não importa nada do servidor (a tela também usa).
 */

export type ComponenteMeta = {
  type: string; // HEADER | BODY | FOOTER | BUTTONS
  format?: string; // TEXT | IMAGE | VIDEO | DOCUMENT | LOCATION
  text?: string;
  buttons?: { type: string; text?: string; url?: string }[];
};

export type ModeloMeta = {
  name: string;
  language: string;
  status: string;
  category?: string; // MARKETING | UTILITY | AUTHENTICATION
  parameter_format?: string; // POSITIONAL | NAMED
  components: ComponenteMeta[];
};

/** Um espaço para preencher. A chave identifica o campo no formulário. */
export type CampoModelo = { chave: string; rotulo: string; onde: "header" | "body" | "botao"; nome: string; indice?: number };
export type MidiaModelo = "imagem" | "video" | "documento";

export type ModeloPronto = {
  id: string; // "nome|idioma"
  nome: string;
  idioma: string;
  categoria: string;
  campos: CampoModelo[];
  midia: MidiaModelo | null; // arquivo obrigatório no cabeçalho
  cabecalho: string;
  corpo: string;
  rodape: string;
  botoes: string[];
  /** Preenchido quando o hub não sabe enviar este tipo de modelo. */
  motivo: string | null;
};

const VAR = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
const variaveisDe = (t: string) => [...new Set([...t.matchAll(VAR)].map((m) => m[1]))]
  .sort((a, b) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? Number(a) - Number(b) : 0));

const MIDIAS: Record<string, MidiaModelo> = { IMAGE: "imagem", VIDEO: "video", DOCUMENT: "documento" };

export const idModelo = (nome: string, idioma: string) => `${nome}|${idioma}`;

export function interpretarModelo(m: ModeloMeta): ModeloPronto {
  const comp = (t: string) => m.components.find((c) => c.type?.toUpperCase() === t);
  const header = comp("HEADER"), body = comp("BODY"), footer = comp("FOOTER"), buttons = comp("BUTTONS");
  const formato = header?.format?.toUpperCase() ?? "";
  const campos: CampoModelo[] = [];
  let motivo: string | null = null;

  if (m.category?.toUpperCase() === "AUTHENTICATION") motivo = "Modelos de código de verificação não são enviados pelo hub.";
  if (formato && formato !== "TEXT" && !MIDIAS[formato]) motivo = "O cabeçalho deste modelo (ex.: localização) não é suportado.";
  const tiposDeComponente = ["HEADER", "BODY", "FOOTER", "BUTTONS"];
  if (m.components.some((c) => !tiposDeComponente.includes(c.type?.toUpperCase()))) motivo = "Este formato de modelo (carrossel, oferta por tempo limitado etc.) não é suportado.";

  if (formato === "TEXT") for (const v of variaveisDe(header?.text ?? "")) campos.push({ chave: `h_${v}`, rotulo: `Cabeçalho {{${v}}}`, onde: "header", nome: v });
  for (const v of variaveisDe(body?.text ?? "")) campos.push({ chave: `b_${v}`, rotulo: `Texto {{${v}}}`, onde: "body", nome: v });
  (buttons?.buttons ?? []).forEach((b, i) => {
    const tipo = b.type?.toUpperCase();
    if (tipo === "URL" && variaveisDe(b.url ?? "").length) campos.push({ chave: `u_${i}`, rotulo: `Final do link do botão "${b.text ?? i + 1}"`, onde: "botao", nome: variaveisDe(b.url ?? "")[0], indice: i });
    else if (!["URL", "QUICK_REPLY", "PHONE_NUMBER"].includes(tipo)) motivo = "Este modelo tem um tipo de botão (copiar código, formulário, catálogo...) que o hub não envia.";
  });

  return {
    id: idModelo(m.name, m.language), nome: m.name, idioma: m.language, categoria: m.category?.toUpperCase() ?? "",
    campos, midia: MIDIAS[formato] ?? null,
    cabecalho: formato === "TEXT" ? header?.text ?? "" : "", corpo: body?.text ?? "", rodape: footer?.text ?? "",
    botoes: (buttons?.buttons ?? []).map((b) => b.text ?? "").filter(Boolean), motivo,
  };
}

/** A Meta recusa parâmetro com quebra de linha, tabulação ou muitos espaços seguidos. */
export const limparParametro = (v: string) => v.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 1024);

export function camposVazios(m: ModeloPronto, valores: Record<string, string>) {
  return m.campos.filter((c) => !limparParametro(valores[c.chave] ?? ""));
}

/** Monta o "components" do envio. `midiaId` é o arquivo já enviado à Meta (cabeçalho com foto, vídeo ou documento). */
export function componentesDoEnvio(m: ModeloPronto, valores: Record<string, string>, midia?: { id: string; nome?: string | null }) {
  const faltam = camposVazios(m, valores);
  if (faltam.length) throw new Error(`Preencha: ${faltam.map((c) => c.rotulo).join(", ")}.`);
  if (m.midia && !midia) throw new Error("Este modelo pede um arquivo no cabeçalho.");
  const param = (c: CampoModelo) => ({
    type: "text", text: limparParametro(valores[c.chave]),
    ...(/^\d+$/.test(c.nome) ? {} : { parameter_name: c.nome }),
  });
  const out: Record<string, unknown>[] = [];
  if (m.midia && midia) {
    const tipo = m.midia === "imagem" ? "image" : m.midia === "video" ? "video" : "document";
    out.push({ type: "header", parameters: [{ type: tipo, [tipo]: { id: midia.id, ...(tipo === "document" ? { filename: midia.nome || "arquivo" } : {}) } }] });
  } else {
    const h = m.campos.filter((c) => c.onde === "header");
    if (h.length) out.push({ type: "header", parameters: h.map(param) });
  }
  const b = m.campos.filter((c) => c.onde === "body");
  if (b.length) out.push({ type: "body", parameters: b.map(param) });
  for (const c of m.campos.filter((x) => x.onde === "botao")) {
    out.push({ type: "button", sub_type: "url", index: String(c.indice), parameters: [{ type: "text", text: limparParametro(valores[c.chave]) }] });
  }
  return out;
}

/** Texto que o cliente vai ler (para a prévia e para o histórico da conversa). */
export function previaModelo(m: ModeloPronto, valores: Record<string, string>) {
  const trocar = (t: string, p: "h" | "b") => t.replace(VAR, (orig, v: string) => limparParametro(valores[`${p}_${v}`] ?? "") || orig);
  return [m.cabecalho && `*${trocar(m.cabecalho, "h")}*`, trocar(m.corpo, "b"), m.rodape && `_${m.rodape}_`, ...m.botoes.map((b) => `[${b}]`)]
    .filter(Boolean).join("\n\n");
}

/** O arquivo escolhido serve para o cabeçalho do modelo? */
export function arquivoServe(tipo: MidiaModelo, mime: string) {
  if (tipo === "imagem") return /^image\/(jpeg|png)$/.test(mime);
  if (tipo === "video") return /^video\/(mp4|3gpp)$/.test(mime);
  return mime === "application/pdf";
}
export const ACEITA_MIDIA: Record<MidiaModelo, string> = { imagem: "image/jpeg,image/png", video: "video/mp4,video/3gpp", documento: "application/pdf" };
export const ROTULO_MIDIA: Record<MidiaModelo, string> = { imagem: "Foto do cabeçalho (JPG ou PNG)", video: "Vídeo do cabeçalho (MP4)", documento: "Documento do cabeçalho (PDF)" };
export const ROTULO_CATEGORIA: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };
