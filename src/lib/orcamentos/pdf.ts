import "server-only";
import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { DadosOrcamento, ItemOrcamento } from "@/db/schema";
import { brl, type ConfigOrcamento } from "./config";

/** As fontes padrão do PDF só têm o alfabeto latino (WinAnsi): troca o que não cabe. */
function limpo(s: string) {
  return s.replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, "...").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
}

const LARANJA = rgb(0.91, 0.47, 0.13);
const ESCURO = rgb(0.13, 0.13, 0.13);
const CINZA = rgb(0.4, 0.4, 0.4);
const LINHA = rgb(0.87, 0.87, 0.87);

type Dados = {
  numero: number;
  /** Número do orçamento no Omie, quando foi lançado lá (vale no lugar do número do hub). */
  numeroOmie?: string | null;
  data: Date;
  /** logo: link https da logo da loja ou "/logo.png" (a da Asfalto Multi); sem logo, sai o nome em texto. razao/cnpj: da empresa no Omie. */
  empresa: { nome: string; site: string; logo?: string | null; razao?: string | null; cnpj?: string | null };
  dados: DadosOrcamento;
  telefone: string | null;
  itens: ItemOrcamento[];
  subtotal: number;
  desconto: number;
  frete: number;
  freteInfo: string | null;
  total: number;
  cfg: ConfigOrcamento;
};

function quebrar(texto: string, font: PDFFont, tam: number, larg: number) {
  const linhas: string[] = [];
  for (const par of limpo(texto).split("\n")) {
    let atual = "";
    for (const p of par.split(/\s+/)) {
      const t = (atual ? atual + " " : "") + p;
      if (font.widthOfTextAtSize(t, tam) <= larg) atual = t;
      else { if (atual) linhas.push(atual); atual = p; }
    }
    linhas.push(atual);
  }
  return linhas;
}

async function logo(pdf: PDFDocument, src?: string | null) {
  if (!src) return null;
  if (/^https:\/\//.test(src)) {
    try {
      const r = await fetch(src, { signal: AbortSignal.timeout(8000), cache: "no-store" });
      if (!r.ok) return null;
      const b = Buffer.from(await r.arrayBuffer());
      return b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b);
    } catch { return null; }
  }
  for (const p of [path.join(process.cwd(), "public", src.replace(/^\//, "")), path.join("/app/public", src.replace(/^\//, ""))]) {
    try { return await pdf.embedPng(await readFile(p)); } catch { /* tenta o próximo */ }
  }
  return null;
}

export const numeroFormatado = (n: number) => String(n).padStart(5, "0");
/** Número que o cliente vê: o do Omie (sem zeros à esquerda), se o orçamento foi lançado lá; senão o do hub. */
export const numeroExibido = (numero: number, omie?: string | null) => (omie ? omie.replace(/^0+(?=\d)/, "") : numeroFormatado(numero));

export async function gerarPdf(d: Dados): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Orçamento ${numeroExibido(d.numero, d.numeroOmie)}`);
  pdf.setAuthor(d.empresa.nome);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const neg = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 42;
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const txt = (s: string, x: number, yy: number, o: { f?: PDFFont; t?: number; c?: ReturnType<typeof rgb> } = {}) =>
    page.drawText(limpo(s), { x, y: yy, size: o.t ?? 10, font: o.f ?? reg, color: o.c ?? ESCURO });
  const direita = (s: string, xd: number, yy: number, o: { f?: PDFFont; t?: number; c?: ReturnType<typeof rgb> } = {}) => {
    const f = o.f ?? reg, t = o.t ?? 10;
    txt(s, xd - f.widthOfTextAtSize(limpo(s), t), yy, o);
  };
  const novaPagina = () => { page = pdf.addPage([W, H]); y = H - M; };

  // Cabeçalho
  const img = await logo(pdf, d.empresa.logo);
  if (img) {
    const h = 46, w = Math.min((img.width / img.height) * h, 220);
    page.drawImage(img, { x: M, y: y - h, width: w, height: (w / img.width) * img.height });
  } else {
    txt(d.empresa.razao || d.empresa.nome, M, y - 26, { f: neg, t: d.empresa.razao && d.empresa.razao.length > 28 ? 13 : 18 });
  }
  if (d.empresa.razao || d.empresa.cnpj) txt([d.empresa.razao, d.empresa.cnpj && `CNPJ ${d.empresa.cnpj}`].filter(Boolean).join(" · "), M, y - 58, { t: 8, c: CINZA });
  direita("ORÇAMENTO", W - M, y - 14, { f: neg, t: 16, c: LARANJA });
  direita(`Nº ${numeroExibido(d.numero, d.numeroOmie)}`, W - M, y - 30, { f: neg, t: 12 });
  direita(`Emitido em ${d.data.toLocaleDateString("pt-BR")}`, W - M, y - 44, { t: 9, c: CINZA });
  const validade = new Date(d.data.getTime() + d.cfg.validadeDias * 86400_000);
  direita(`Válido até ${validade.toLocaleDateString("pt-BR")}`, W - M, y - 56, { t: 9, c: CINZA });
  y -= 72;
  page.drawRectangle({ x: M, y, width: W - 2 * M, height: 2, color: LARANJA });
  y -= 22;

  // Cliente e entrega
  const doc = d.dados.documento ?? "";
  const docFmt = doc.length === 14 ? doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5")
    : doc.length === 11 ? doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : "";
  txt("CLIENTE", M, y, { f: neg, t: 8, c: CINZA });
  txt("ENTREGA", W / 2 + 10, y, { f: neg, t: 8, c: CINZA });
  y -= 14;
  const cli = [d.dados.nome || "Cliente", docFmt && `${doc.length === 14 ? "CNPJ" : "CPF"} ${docFmt}`, d.dados.contato && `A/C ${d.dados.contato}`, d.telefone && `WhatsApp ${d.telefone}`, d.dados.email].filter(Boolean) as string[];
  const ent = d.dados.entrega === "retirada"
    ? ["Retirada na fábrica", ...(d.cfg.retirada ? quebrar(d.cfg.retirada, reg, 10, W / 2 - M - 10) : [])]
    : [`CEP ${(d.dados.cep ?? "").replace(/(\d{5})(\d{3})/, "$1-$2")}${d.dados.cidade ? ` - ${d.dados.cidade}` : ""}`, d.freteInfo ?? ""].filter(Boolean);
  for (let i = 0; i < Math.max(cli.length, ent.length); i++) {
    if (cli[i]) txt(cli[i], M, y, { f: i === 0 ? neg : reg });
    if (ent[i]) txt(ent[i], W / 2 + 10, y, { f: i === 0 ? neg : reg });
    y -= 14;
  }
  y -= 12;

  // Itens
  const cols = { cod: M, desc: M + 62, qtd: 300, unit: 400, tot: W - M };
  page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.96, 0.95, 0.94) });
  txt("CÓDIGO", cols.cod + 4, y, { f: neg, t: 8, c: CINZA });
  txt("PRODUTO", cols.desc, y, { f: neg, t: 8, c: CINZA });
  direita("QTD", cols.qtd + 30, y, { f: neg, t: 8, c: CINZA });
  direita("VALOR UN.", cols.unit + 60, y, { f: neg, t: 8, c: CINZA });
  direita("TOTAL", cols.tot - 4, y, { f: neg, t: 8, c: CINZA });
  y -= 24;
  for (const it of d.itens) {
    if (y < 200) novaPagina();
    const linhas = quebrar(it.descricao, reg, 10, cols.qtd - cols.desc - 30);
    txt(it.codigo ?? "", cols.cod + 4, y, { t: 9, c: CINZA });
    linhas.forEach((l, i) => txt(l, cols.desc, y - i * 12));
    direita(`${it.quantidade.toLocaleString("pt-BR")} ${(it.unidade ?? "un").toLowerCase()}`, cols.qtd + 30, y);
    direita(brl(it.valorUnit), cols.unit + 60, y);
    direita(brl(it.total), cols.tot - 4, y, { f: neg });
    if (it.descontoPct) txt(`Desconto por quantidade: ${it.descontoPct}%`, cols.desc, y - linhas.length * 12, { t: 8, c: LARANJA });
    y -= Math.max(linhas.length, 1) * 12 + (it.descontoPct ? 12 : 0) + 8;
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.5, color: LINHA });
    y -= 6;
  }

  // Totais
  y -= 6;
  const linhaTotal = (rot: string, val: string, forte = false) => {
    direita(rot, cols.unit + 50, y, { f: forte ? neg : reg, t: forte ? 12 : 10, c: forte ? ESCURO : CINZA });
    direita(val, cols.tot - 4, y, { f: forte ? neg : reg, t: forte ? 12 : 10 });
    y -= forte ? 20 : 15;
  };
  linhaTotal("Subtotal", brl(d.subtotal));
  if (d.desconto) linhaTotal("Desconto", `- ${brl(d.desconto)}`);
  linhaTotal(d.dados.entrega === "retirada" ? "Frete (retirada)" : "Frete", d.frete ? brl(d.frete) : d.dados.entrega === "retirada" ? brl(0) : d.dados.freteEstimado ? `aprox. ${brl(d.dados.freteEstimado)} (a confirmar)` : "a confirmar");
  page.drawRectangle({ x: cols.unit - 10, y: y + 12, width: cols.tot - cols.unit + 10, height: 1, color: LARANJA });
  y -= 4;
  linhaTotal("TOTAL", brl(d.total), true);
  y -= 10;

  // Condições
  if (y < 170) novaPagina();
  txt("CONDIÇÕES", M, y, { f: neg, t: 8, c: CINZA });
  y -= 14;
  const cond = [
    `Pagamento: ${d.cfg.pagamento}`,
    `Prazo: ${d.cfg.prazo}`,
    `Validade: ${d.cfg.validadeDias} dias (até ${validade.toLocaleDateString("pt-BR")}).`,
    d.cfg.observacoes,
  ].filter(Boolean);
  for (const c of cond) for (const l of quebrar(c, reg, 9.5, W - 2 * M)) { txt(l, M, y, { t: 9.5 }); y -= 13; }

  // Rodapé
  page.drawLine({ start: { x: M, y: 50 }, end: { x: W - M, y: 50 }, thickness: 0.5, color: LINHA });
  txt(`${d.empresa.razao || d.empresa.nome}${d.empresa.site ? ` - ${d.empresa.site.replace(/^https?:\/\//, "")}` : ""}`, M, 36, { t: 8, c: CINZA });
  direita("Para confirmar o pedido, responda pelo WhatsApp ou por e-mail.", W - M, 36, { t: 8, c: CINZA });

  return Buffer.from(await pdf.save());
}
