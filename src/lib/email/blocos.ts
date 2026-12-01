/**
 * Montador de e-mail por blocos (estilo landing page): banner, destaque, textos, imagens, produtos, cupom...
 * O HTML usa tabelas e estilos inline para abrir bem no Gmail, Outlook e celular.
 * Arquivo sem "server-only": a pré-visualização roda no navegador.
 */
export type TipoBloco = "banner" | "destaque" | "titulo" | "texto" | "imagem" | "botao" | "imagem_texto" | "produtos" | "cupom" | "divisor" | "espaco";
export type Bloco = { id: string; tipo: TipoBloco; d: Record<string, string>; itens?: Record<string, string>[] };
export type Estilo = { cor?: string; fundo?: string; cabecalho?: "logo" | "nenhum"; fonte?: "arial" | "georgia" | "verdana" };

export type Campo = { k: string; rotulo: string; tipo: "texto" | "textarea" | "imagem" | "url" | "cor" | "select"; opcoes?: [string, string][]; dica?: string };

export const TIPOS: Record<TipoBloco, { rotulo: string; descricao: string; campos: Campo[]; itens?: { rotulo: string; campos: Campo[]; max: number } ; padrao: () => Pick<Bloco, "d" | "itens"> }> = {
  banner: {
    rotulo: "Banner (imagem do topo)", descricao: "Imagem grande de ponta a ponta, como o topo de uma landing page.",
    campos: [{ k: "imagem", rotulo: "Imagem", tipo: "imagem", dica: "1200 × 600 px funciona bem" }, { k: "link", rotulo: "Link ao clicar", tipo: "url" }, { k: "alt", rotulo: "Descrição da imagem", tipo: "texto", dica: "Aparece se a imagem não carregar" }],
    padrao: () => ({ d: { imagem: "", link: "", alt: "" } }),
  },
  destaque: {
    rotulo: "Destaque (título grande + botão)", descricao: "Faixa colorida com chamada principal, texto e botão.",
    campos: [{ k: "titulo", rotulo: "Título", tipo: "texto" }, { k: "texto", rotulo: "Texto", tipo: "textarea" }, { k: "botaoTexto", rotulo: "Texto do botão", tipo: "texto" }, { k: "botaoUrl", rotulo: "Link do botão", tipo: "url" },
      { k: "fundo", rotulo: "Cor de fundo", tipo: "cor" }, { k: "corTexto", rotulo: "Cor do texto", tipo: "cor" }],
    padrao: () => ({ d: { titulo: "Oferta especial para você, {{primeiro_nome}}", texto: "Asfalto frio pronto para usar, com entrega para todo o Brasil.", botaoTexto: "Quero aproveitar", botaoUrl: "{{site}}", fundo: "#2B2829", corTexto: "#FFFFFF" } }),
  },
  titulo: {
    rotulo: "Título", descricao: "Um título de seção.",
    campos: [{ k: "texto", rotulo: "Título", tipo: "texto" }, { k: "tamanho", rotulo: "Tamanho", tipo: "select", opcoes: [["grande", "Grande"], ["medio", "Médio"]] }, { k: "alinhamento", rotulo: "Alinhamento", tipo: "select", opcoes: [["esquerda", "Esquerda"], ["centro", "Centro"]] }],
    padrao: () => ({ d: { texto: "Título da seção", tamanho: "grande", alinhamento: "esquerda" } }),
  },
  texto: {
    rotulo: "Texto", descricao: "Parágrafos. Linha em branco separa; **texto** fica em negrito.",
    campos: [{ k: "texto", rotulo: "Texto", tipo: "textarea" }, { k: "alinhamento", rotulo: "Alinhamento", tipo: "select", opcoes: [["esquerda", "Esquerda"], ["centro", "Centro"]] }],
    padrao: () => ({ d: { texto: "Olá, {{primeiro_nome}}!\n\nEscreva aqui a sua mensagem.", alinhamento: "esquerda" } }),
  },
  imagem: {
    rotulo: "Imagem", descricao: "Foto dentro do conteúdo, com link opcional.",
    campos: [{ k: "imagem", rotulo: "Imagem", tipo: "imagem" }, { k: "link", rotulo: "Link ao clicar", tipo: "url" }, { k: "alt", rotulo: "Descrição da imagem", tipo: "texto" }, { k: "legenda", rotulo: "Legenda", tipo: "texto" }],
    padrao: () => ({ d: { imagem: "", link: "", alt: "", legenda: "" } }),
  },
  botao: {
    rotulo: "Botão", descricao: "Chamada para ação.",
    campos: [{ k: "texto", rotulo: "Texto do botão", tipo: "texto" }, { k: "url", rotulo: "Link", tipo: "url" }, { k: "cor", rotulo: "Cor", tipo: "cor" }, { k: "alinhamento", rotulo: "Alinhamento", tipo: "select", opcoes: [["centro", "Centro"], ["esquerda", "Esquerda"]] }],
    padrao: () => ({ d: { texto: "Comprar agora", url: "{{site}}", cor: "", alinhamento: "centro" } }),
  },
  imagem_texto: {
    rotulo: "Imagem + texto lado a lado", descricao: "Foto de um lado e texto do outro (no celular fica um embaixo do outro).",
    campos: [{ k: "imagem", rotulo: "Imagem", tipo: "imagem" }, { k: "titulo", rotulo: "Título", tipo: "texto" }, { k: "texto", rotulo: "Texto", tipo: "textarea" },
      { k: "botaoTexto", rotulo: "Texto do botão", tipo: "texto" }, { k: "botaoUrl", rotulo: "Link do botão", tipo: "url" }, { k: "lado", rotulo: "Imagem do lado", tipo: "select", opcoes: [["esquerda", "Esquerdo"], ["direita", "Direito"]] }],
    padrao: () => ({ d: { imagem: "", titulo: "Fácil de aplicar", texto: "Abra, aplique, compacte e libere o tráfego na hora.", botaoTexto: "Saiba mais", botaoUrl: "{{site}}", lado: "esquerda" } }),
  },
  produtos: {
    rotulo: "Vitrine de produtos", descricao: "2 ou 3 produtos por linha, com foto, preço e botão.",
    campos: [{ k: "colunas", rotulo: "Por linha", tipo: "select", opcoes: [["2", "2 produtos"], ["3", "3 produtos"]] }],
    itens: { rotulo: "Produto", max: 9, campos: [{ k: "imagem", rotulo: "Foto", tipo: "imagem" }, { k: "nome", rotulo: "Nome", tipo: "texto" }, { k: "precoAntigo", rotulo: "De (opcional)", tipo: "texto" },
      { k: "preco", rotulo: "Por", tipo: "texto" }, { k: "link", rotulo: "Link", tipo: "url" }, { k: "botao", rotulo: "Texto do botão", tipo: "texto" }] },
    padrao: () => ({ d: { colunas: "2" }, itens: [
      { imagem: "", nome: "Asfalto frio 25 kg", precoAntigo: "", preco: "R$ 0,00", link: "{{site}}", botao: "Comprar" },
      { imagem: "", nome: "Asfalto frio 50 kg", precoAntigo: "", preco: "R$ 0,00", link: "{{site}}", botao: "Comprar" }] }),
  },
  cupom: {
    rotulo: "Cupom de desconto", descricao: "Caixa destacada com o código do cupom.",
    campos: [{ k: "codigo", rotulo: "Código", tipo: "texto" }, { k: "texto", rotulo: "Texto", tipo: "texto" }],
    padrao: () => ({ d: { codigo: "BEMVINDO10", texto: "Use no carrinho e ganhe 10% de desconto." } }),
  },
  divisor: { rotulo: "Linha divisória", descricao: "Separa seções.", campos: [], padrao: () => ({ d: {} }) },
  espaco: { rotulo: "Espaço", descricao: "Respiro entre blocos.", campos: [{ k: "altura", rotulo: "Altura", tipo: "select", opcoes: [["16", "Pequeno"], ["32", "Médio"], ["56", "Grande"]] }], padrao: () => ({ d: { altura: "32" } }) },
};

export const FONTES: Record<NonNullable<Estilo["fonte"]>, string> = { arial: "Arial,Helvetica,sans-serif", georgia: "Georgia,'Times New Roman',serif", verdana: "Verdana,Geneva,sans-serif" };
export const COR_PADRAO = "#C25A14";

type Ctx = { t: (s?: string) => string; r: (u: string) => string; img: (u: string) => string; esc: (s: string) => string; cor: string; fonte: string };

const corOk = (c?: string, padrao = "") => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : padrao);
const negrito = (h: string) => h.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");

function paragrafos(x: Ctx, texto: string, cor = "#3E3B3C", alinhar = "left") {
  return texto.trim().split(/\n\s*\n/).filter(Boolean).map((p) =>
    `<p style="margin:0 0 14px;font-family:${x.fonte};font-size:16px;line-height:1.6;color:${cor};text-align:${alinhar}">${negrito(x.esc(p))}</p>`).join("");
}

function botao(x: Ctx, texto: string, url: string, cor: string, alinhar = "center", corTexto = "#FFFFFF") {
  if (!texto || !url) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" align="${alinhar === "left" ? "left" : "center"}" style="margin:6px ${alinhar === "left" ? "0" : "auto"} 6px"><tr>
<td style="border-radius:999px;background:${cor}"><a href="${x.esc(x.r(x.t(url)))}" style="display:inline-block;padding:14px 30px;font-family:${x.fonte};font-size:16px;font-weight:bold;color:${corTexto};text-decoration:none;border-radius:999px">${x.esc(x.t(texto))}</a></td></tr></table>`;
}

function comLink(x: Ctx, html: string, link?: string) {
  return link ? `<a href="${x.esc(x.r(x.t(link)))}" style="text-decoration:none">${html}</a>` : html;
}

const linha = (conteudo: string, pad = "0 32px") => `<tr><td style="padding:${pad}">${conteudo}</td></tr>`;

function bloco(b: Bloco, x: Ctx): string {
  const d = b.d ?? {};
  const alinhar = d.alinhamento === "centro" ? "center" : "left";
  switch (b.tipo) {
    case "banner":
      return d.imagem ? `<tr><td style="padding:0">${comLink(x, `<img src="${x.esc(x.img(d.imagem))}" alt="${x.esc(x.t(d.alt))}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0">`, d.link)}</td></tr>` : "";
    case "destaque": {
      const fundo = corOk(d.fundo, "#2B2829"), corT = corOk(d.corTexto, "#FFFFFF");
      return `<tr><td style="padding:40px 32px;background:${fundo};text-align:center">
<h1 style="margin:0 0 14px;font-family:${x.fonte};font-size:30px;line-height:1.2;color:${corT}">${x.esc(x.t(d.titulo))}</h1>
${d.texto ? paragrafos(x, x.t(d.texto), corT, "center") : ""}${botao(x, d.botaoTexto, d.botaoUrl, x.cor)}</td></tr>`;
    }
    case "titulo": {
      const grande = d.tamanho !== "medio";
      return linha(`<h${grande ? 1 : 2} style="margin:8px 0 12px;font-family:${x.fonte};font-size:${grande ? 26 : 20}px;line-height:1.3;color:#2B2829;text-align:${alinhar}">${x.esc(x.t(d.texto))}</h${grande ? 1 : 2}>`);
    }
    case "texto":
      return linha(paragrafos(x, x.t(d.texto), "#3E3B3C", alinhar));
    case "imagem":
      return d.imagem ? linha(`${comLink(x, `<img src="${x.esc(x.img(d.imagem))}" alt="${x.esc(x.t(d.alt))}" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:12px">`, d.link)}${
        d.legenda ? `<p style="margin:8px 0 0;font-family:${x.fonte};font-size:13px;color:#6B6768;text-align:center">${x.esc(x.t(d.legenda))}</p>` : ""}`, "8px 32px") : "";
    case "botao":
      return linha(botao(x, d.texto, d.url, corOk(d.cor, x.cor), alinhar === "left" ? "left" : "center"), "8px 32px");
    case "imagem_texto": {
      const img = d.imagem ? `<div style="display:inline-block;width:100%;max-width:256px;vertical-align:middle"><div style="padding:8px">${comLink(x, `<img src="${x.esc(x.img(d.imagem))}" alt="" width="240" style="display:block;width:100%;max-width:240px;height:auto;border:0;border-radius:12px">`, d.botaoUrl)}</div></div>` : "";
      const txt = `<div style="display:inline-block;width:100%;max-width:${img ? 280 : 536}px;vertical-align:middle;text-align:left"><div style="padding:8px">
${d.titulo ? `<h2 style="margin:0 0 10px;font-family:${x.fonte};font-size:20px;line-height:1.3;color:#2B2829">${x.esc(x.t(d.titulo))}</h2>` : ""}${paragrafos(x, x.t(d.texto))}${botao(x, d.botaoTexto, d.botaoUrl, x.cor, "left")}</div></div>`;
      return linha(`<div style="text-align:center;font-size:0">${d.lado === "direita" ? txt + img : img + txt}</div>`, "8px 24px");
    }
    case "produtos": {
      const cols = d.colunas === "3" ? 3 : 2;
      const w = cols === 3 ? 178 : 268;
      const itens = (b.itens ?? []).filter((i) => i.nome || i.imagem).map((i) => `<div style="display:inline-block;width:100%;max-width:${w}px;vertical-align:top"><div style="padding:8px;text-align:center">
${i.imagem ? comLink(x, `<img src="${x.esc(x.img(i.imagem))}" alt="${x.esc(x.t(i.nome))}" width="${w - 16}" style="display:block;width:100%;max-width:${w - 16}px;height:auto;border:0;border-radius:10px;margin:0 auto 10px">`, i.link) : ""}
<p style="margin:0 0 6px;font-family:${x.fonte};font-size:15px;font-weight:bold;line-height:1.35;color:#2B2829">${x.esc(x.t(i.nome))}</p>
${i.precoAntigo ? `<p style="margin:0;font-family:${x.fonte};font-size:13px;color:#8A8687;text-decoration:line-through">${x.esc(x.t(i.precoAntigo))}</p>` : ""}
${i.preco ? `<p style="margin:0 0 10px;font-family:${x.fonte};font-size:18px;font-weight:bold;color:${x.cor}">${x.esc(x.t(i.preco))}</p>` : ""}
${botao(x, i.botao, i.link, x.cor)}</div></div>`).join("");
      return itens ? linha(`<div style="text-align:center;font-size:0">${itens}</div>`, "8px 24px") : "";
    }
    case "cupom":
      return linha(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border:2px dashed ${x.cor};border-radius:12px;padding:18px;text-align:center">
<p style="margin:0 0 6px;font-family:${x.fonte};font-size:14px;color:#3E3B3C">${x.esc(x.t(d.texto))}</p>
<p style="margin:0;font-family:'Courier New',monospace;font-size:26px;font-weight:bold;letter-spacing:3px;color:${x.cor}">${x.esc(x.t(d.codigo))}</p></td></tr></table>`, "12px 32px");
    case "divisor":
      return linha(`<div style="border-top:1px solid #E6E3E2;font-size:0;line-height:0;margin:12px 0">&nbsp;</div>`);
    case "espaco":
      return `<tr><td style="height:${Number(d.altura) || 32}px;font-size:0;line-height:0">&nbsp;</td></tr>`;
  }
}

export function renderBlocos(blocos: Bloco[], x: Omit<Ctx, "cor" | "fonte">, estilo: Estilo = {}) {
  const ctx: Ctx = { ...x, cor: corOk(estilo.cor, COR_PADRAO), fonte: FONTES[estilo.fonte ?? "arial"] ?? FONTES.arial };
  // respiro em cima e embaixo, menos quando o e-mail começa/termina com banner ou destaque (ficam colados na borda)
  const colado = (b?: Bloco) => b?.tipo === "banner" || b?.tipo === "destaque";
  const topo = colado(blocos[0]) ? "" : `<tr><td style="height:16px;font-size:0">&nbsp;</td></tr>`;
  const fim = colado(blocos[blocos.length - 1]) ? "" : `<tr><td style="height:24px;font-size:0">&nbsp;</td></tr>`;
  return `${topo}${blocos.map((b) => bloco(b, ctx)).join("\n")}${fim}`;
}

/** Texto puro a partir dos blocos (versão sem HTML do e-mail). */
export function textoDosBlocos(blocos: Bloco[], t: (s?: string) => string) {
  const out: string[] = [];
  for (const b of blocos) {
    const d = b.d ?? {};
    if (b.tipo === "destaque") out.push(t(d.titulo), t(d.texto), d.botaoUrl ? `${t(d.botaoTexto)}: ${t(d.botaoUrl)}` : "");
    else if (b.tipo === "titulo" || b.tipo === "texto") out.push(t(d.texto).replace(/\*\*/g, ""));
    else if (b.tipo === "botao" && d.url) out.push(`${t(d.texto)}: ${t(d.url)}`);
    else if (b.tipo === "imagem_texto") out.push(t(d.titulo), t(d.texto), d.botaoUrl ? `${t(d.botaoTexto)}: ${t(d.botaoUrl)}` : "");
    else if (b.tipo === "cupom") out.push(`${t(d.texto)} Cupom: ${t(d.codigo)}`);
    else if (b.tipo === "produtos") for (const i of b.itens ?? []) out.push(`${t(i.nome)} ${t(i.preco)}${i.link ? ` — ${t(i.link)}` : ""}`);
  }
  return out.filter(Boolean).join("\n\n");
}

/** Modelos para começar. */
export const MODELOS_LP: { id: string; nome: string; estilo: Estilo; blocos: () => Bloco[] }[] = [
  { id: "promocao", nome: "Promoção", estilo: { cor: COR_PADRAO }, blocos: () => [
    novoBloco("banner"), novoBloco("destaque"), novoBloco("produtos"), novoBloco("cupom"), novoBloco("botao")] },
  { id: "lancamento", nome: "Lançamento de produto", estilo: { cor: COR_PADRAO }, blocos: () => [
    novoBloco("banner"), { ...novoBloco("titulo"), d: { texto: "Chegou a novidade que você esperava", tamanho: "grande", alinhamento: "centro" } },
    novoBloco("texto"), novoBloco("imagem_texto"), { ...novoBloco("imagem_texto"), d: { ...TIPOS.imagem_texto.padrao().d, lado: "direita", titulo: "Rende mais" } }, novoBloco("botao")] },
  { id: "novidades", nome: "Novidades / newsletter", estilo: { cor: COR_PADRAO }, blocos: () => [
    novoBloco("titulo"), novoBloco("texto"), novoBloco("imagem"), novoBloco("divisor"), novoBloco("imagem_texto"), novoBloco("botao")] },
];

let seq = 0;
export function novoBloco(tipo: TipoBloco): Bloco {
  seq++;
  return { id: `${Date.now().toString(36)}${seq}`, tipo, ...TIPOS[tipo].padrao() };
}

/** Confere e limpa o que veio do formulário. */
export function lerBlocos(json: string): Bloco[] {
  let bruto: unknown;
  try { bruto = JSON.parse(json || "[]"); } catch { return []; }
  if (!Array.isArray(bruto)) return [];
  const str = (v: unknown) => String(v ?? "").slice(0, 4000);
  return bruto.slice(0, 40).filter((b) => b && typeof b === "object" && (b as Bloco).tipo in TIPOS).map((b, i) => {
    const bb = b as Bloco; const def = TIPOS[bb.tipo];
    const d: Record<string, string> = {};
    for (const c of def.campos) d[c.k] = str(bb.d?.[c.k]);
    const itens = def.itens ? (bb.itens ?? []).slice(0, def.itens.max).map((it) => Object.fromEntries(def.itens!.campos.map((c) => [c.k, str(it?.[c.k])]))) : undefined;
    return { id: str(bb.id) || `b${i}`, tipo: bb.tipo, d, ...(itens ? { itens } : {}) };
  });
}
