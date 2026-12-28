import "server-only";
import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { DadosOrcamento, ItemOrcamento } from "@/db/schema";
import type { ConfigOrcamento } from "./config";

/*
 * PDF do orçamento no mesmo modelo da impressão do Omie (o que a DW já manda aos clientes):
 * cabeçalho com logo + dados da empresa, "Orçamento Nº", informações do cliente, tabela laranja de itens,
 * vencimentos, outras informações, descrição dos produtos com fotos e "Gerado em ... / Página X de N" no rodapé.
 */

/** As fontes padrão do PDF só têm o alfabeto latino (WinAnsi): troca o que não cabe. */
function limpo(s: string) {
  return s.replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, "...").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
}

const ESCURO = rgb(0.13, 0.13, 0.13);
const CINZA = rgb(0.45, 0.45, 0.45);
const LARANJA = rgb(1, 0.686, 0.302); // cabeçalho da tabela (255,175,77)
const CLARO = rgb(1, 0.957, 0.91); // fundo das linhas e totais (255,244,232)
const BRANCO = rgb(1, 1, 1);

export type EmpresaPdf = {
  nome: string; site: string; logo?: string | null;
  razao?: string | null; cnpj?: string | null; ie?: string | null;
  endereco?: string | null; bairro?: string | null; cidade?: string | null; uf?: string | null; cep?: string | null; telefone?: string | null;
};
export type ClientePdf = {
  nome?: string | null; documento?: string | null; ie?: string | null; telefone?: string | null; email?: string | null;
  endereco?: string | null; bairro?: string | null; cidade?: string | null; uf?: string | null; cep?: string | null;
};
export type ProdutoPdf = { codigo: string | null; ncm?: string | null; detalhe?: string | null; imagem?: string | null };

type Dados = {
  numero: number;
  /** Número do orçamento no Omie, quando foi lançado lá (vale no lugar do número do hub). */
  numeroOmie?: string | null;
  data: Date;
  empresa: EmpresaPdf;
  /** Dados do cadastro do cliente (Omie); o que faltar vem do que ele informou na conversa. */
  cliente?: ClientePdf | null;
  /** NCM, descrição detalhada e foto de cada produto (Omie), pela ordem dos itens. */
  produtos?: (ProdutoPdf | null)[];
  vendedor?: string | null;
  geradoPor?: string | null;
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

async function imagem(pdf: PDFDocument, src?: string | null): Promise<PDFImage | null> {
  if (!src) return null;
  const embed = async (b: Buffer) => {
    try { return b[0] === 0x89 ? await pdf.embedPng(b) : await pdf.embedJpg(b); } catch { return null; }
  };
  if (/^https:\/\//.test(src)) {
    try {
      const r = await fetch(src, { signal: AbortSignal.timeout(8000), cache: "no-store" });
      return r.ok ? await embed(Buffer.from(await r.arrayBuffer())) : null;
    } catch { return null; }
  }
  for (const p of [path.join(process.cwd(), "public", src.replace(/^\//, "")), path.join("/app/public", src.replace(/^\//, ""))]) {
    try { const i = await embed(await readFile(p)); if (i) return i; } catch { /* tenta o próximo */ }
  }
  return null;
}

export const numeroFormatado = (n: number) => String(n).padStart(5, "0");
/** Número que o cliente vê: o do Omie (sem zeros à esquerda), se o orçamento foi lançado lá; senão o do hub. */
export const numeroExibido = (numero: number, omie?: string | null) => (omie ? omie.replace(/^0+(?=\d)/, "") : numeroFormatado(numero));

const dig = (s?: string | null) => String(s ?? "").replace(/\D/g, "");
export const formatarDoc = (s?: string | null) => {
  const d = dig(s);
  return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5")
    : d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : (s ?? "");
};
const formatarCep = (s?: string | null) => { const d = dig(s); return d.length === 8 ? d.replace(/(\d{5})(\d{3})/, "$1-$2") : (s ?? ""); };
const formatarTel = (s?: string | null) => {
  let d = dig(s);
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.length === 11 ? d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3") : d.length === 10 ? d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3") : (s ?? "");
};
const num = (n: number, casas = 2) => n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const dataBr = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const horaBr = (d: Date) => d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" });

export async function gerarPdf(d: Dados): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const nOrc = numeroExibido(d.numero, d.numeroOmie);
  pdf.setTitle(`Orçamento Nº ${nOrc}`);
  pdf.setAuthor(d.empresa.razao || d.empresa.nome);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const neg = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 30;
  const logo = await imagem(pdf, d.empresa.logo);
  const e = d.empresa;
  let page!: PDFPage;
  let y = 0;

  type O = { f?: PDFFont; t?: number; c?: ReturnType<typeof rgb> };
  const txt = (s: string, x: number, yy: number, o: O = {}) =>
    page.drawText(limpo(s), { x, y: yy, size: o.t ?? 9, font: o.f ?? reg, color: o.c ?? ESCURO });
  const direita = (s: string, xd: number, yy: number, o: O = {}) => txt(s, xd - (o.f ?? reg).widthOfTextAtSize(limpo(s), o.t ?? 9), yy, o);
  const larg = (s: string, f: PDFFont, t: number) => f.widthOfTextAtSize(limpo(s), t);

  // Cabeçalho (repete em todas as páginas)
  const cabecalho = () => {
    page = pdf.addPage([W, H]);
    let yy = H - 28;
    if (logo) {
      const h = 48, w = Math.min((logo.width / logo.height) * h, 160);
      page.drawImage(logo, { x: M + 2, y: yy - h, width: w, height: (w / logo.width) * logo.height });
    }
    direita(e.razao || e.nome, W - M, yy - 12, { f: neg, t: 12 });
    yy -= 30;
    if (e.cnpj) { direita(`CNPJ: ${formatarDoc(e.cnpj)}`, W - M, yy, { t: 7.5 }); yy -= 11; }
    if (e.ie) { direita(`Inscrição Estadual: ${e.ie}`, W - M, yy, { t: 7.5 }); yy -= 11; }
    yy -= 4;
    for (const l of [e.endereco, e.bairro, [e.cidade, e.uf].filter(Boolean).join(" - ") + (e.cep ? ` - CEP: ${formatarCep(e.cep)}` : ""), e.telefone && `Telefone: ${formatarTel(e.telefone)}`]) {
      if (l && l.trim()) { direita(l, W - M, yy, { t: 7.5 }); yy -= 11; }
    }
    txt(`Orçamento Nº ${nOrc}`, M + 2, H - 112, { f: neg, t: 15 });
    y = Math.min(yy, H - 120) - 22;
  };
  const precisa = (alt: number) => { if (y - alt < 60) cabecalho(); };
  const secao = (titulo: string, extra?: string) => {
    precisa(40);
    txt(titulo, M + 2, y, { f: neg, t: 12 });
    if (extra) txt(extra, M + 2 + larg(titulo, neg, 12) + 6, y, { t: 10 });
    y -= 20;
  };

  cabecalho();

  // Informações do Cliente
  const c = d.cliente ?? {};
  const docCli = c.documento || d.dados.documento || "";
  secao("Informações do Cliente");
  txt((c.nome || d.dados.nome || "Cliente").toUpperCase(), M + 2, y, { f: neg, t: 9.5 });
  y -= 15;
  const rotVal = (rot: string, val: string, x: number, yy: number) => {
    txt(`${rot}:`, x, yy, { f: neg, t: 8.5 });
    txt(val, x + larg(`${rot}:`, neg, 8.5) + 6, yy, { t: 8.5 });
  };
  const esq: [string, string][] = ([
    [dig(docCli).length === 14 ? "CNPJ" : "CPF", formatarDoc(docCli)],
    ["Inscrição Estadual", c.ie ?? ""],
    ["Telefone", formatarTel(c.telefone || d.telefone)],
    ["Email", c.email || d.dados.email || ""],
    ["A/C", d.dados.contato ?? ""],
  ] as [string, string][]).filter(([, v]) => v);
  const cidade = c.cidade || d.dados.cidade;
  const dir: [string, string][] = ([
    ["Endereço", c.endereco ?? ""],
    ["Bairro", c.bairro ?? ""],
    ["Cidade", [cidade, c.uf].filter(Boolean).join(" - ") + ((c.cep || d.dados.cep) ? `  -  CEP: ${formatarCep(c.cep || d.dados.cep)}` : "")],
  ] as [string, string][]).filter(([, v]) => v.trim());
  for (let i = 0; i < Math.max(esq.length, dir.length); i++) {
    if (esq[i]) rotVal(esq[i][0], esq[i][1], M + 2, y);
    if (dir[i]) rotVal(dir[i][0], dir[i][1], W / 2 + 4, y);
    y -= 13;
  }
  y -= 14;

  // Itens do Orçamento
  secao("Itens do Orçamento");
  const X = { cod: M, desc: M + 52, ncm: 330, qtd: 415, unit: 488, tot: W - M }; // ncm/qtd/unit/tot = borda direita
  const cabTabela = () => {
    page.drawRectangle({ x: M, y: y - 3, width: W - 2 * M, height: 12, color: LARANJA });
    const o = { t: 7, c: BRANCO };
    txt("Código", X.cod + 3, y, o); txt("Descrição", X.desc, y, o);
    direita("NCM", X.ncm, y, o); direita("Quant.", X.qtd, y, o); direita("Unit. (R$)", X.unit, y, o); direita("Valor Total (R$)", X.tot - 3, y, o);
    y -= 13;
  };
  cabTabela();
  d.itens.forEach((it, i) => {
    const linhas = quebrar(it.descricao, reg, 7, X.ncm - X.desc - 50);
    const alt = linhas.length * 9 + 4;
    if (y - alt < 70) { cabecalho(); cabTabela(); }
    page.drawRectangle({ x: M, y: y - alt + 9, width: W - 2 * M, height: alt, color: CLARO });
    const o = { t: 7 };
    txt(it.codigo ?? "", X.cod + 3, y, o);
    linhas.forEach((l, k) => txt(l, X.desc, y - k * 9, o));
    direita(d.produtos?.[i]?.ncm ?? "", X.ncm, y, o);
    direita(`${num(it.quantidade)} ${(it.unidade ?? "UN").toUpperCase()}`, X.qtd, y, o);
    direita(num(it.valorUnit, 4), X.unit, y, o);
    direita(num(it.total), X.tot - 3, y, o);
    if (it.descontoPct) { txt(`Desconto por quantidade: ${it.descontoPct}%`, X.desc, y - linhas.length * 9, { t: 6.5, c: CINZA }); y -= 8; }
    y -= alt + 1;
  });
  y -= 4;
  // Frete: valor fechado, R$ 0 na retirada ou "a confirmar" (o aproximado vai em Outras Informações).
  const freteTexto = d.frete ? num(d.frete) : d.dados.entrega === "retirada" ? num(0) : "a confirmar";
  const totais: [string, string][] = [
    ["Subtotal:", num(d.subtotal)],
    ...(d.desconto ? [["Desconto:", `- ${num(d.desconto)}`] as [string, string]] : []),
    ["Frete:", freteTexto],
    ["IPI:", num(0)],
    ["ICMS ST:", num(0)],
    ["Total:", num(d.total)],
  ];
  const caixa = 80;
  for (const [rot, val] of totais) {
    precisa(16);
    direita(rot, X.tot - caixa - 6, y, { f: neg, t: 8.5 });
    page.drawRectangle({ x: X.tot - caixa, y: y - 4, width: caixa, height: 13, color: CLARO });
    direita(val, X.tot - 3, y, { t: 7.5, f: rot === "Total:" ? neg : reg });
    y -= 15;
  }
  y -= 10;

  // Vencimentos
  const validade = new Date(d.data.getTime() + d.cfg.validadeDias * 86400_000);
  secao("Vencimentos", "A Vista");
  for (const [rot, val] of [["Parcela", "1"], ["Vencimento", dataBr(d.data)], ["Valor (R$)", num(d.total)]]) {
    precisa(16);
    page.drawRectangle({ x: M, y: y - 4, width: 58, height: 14, color: CLARO });
    direita(rot, M + 54, y, { f: neg, t: 7 });
    page.drawRectangle({ x: M + 59, y: y - 4, width: 52, height: 14, color: CLARO });
    txt(val, M + 63, y, { t: 7 });
    y -= 15;
  }
  y -= 12;

  // Outras Informações
  secao("Outras Informações");
  const linhaInfo = (rot: string, val: string) => { precisa(14); rotVal(rot, val, M + 2, y); y -= 12; };
  linhaInfo("Orçamento - incluído em", `${dataBr(d.data)} às ${horaBr(d.data)}`);
  linhaInfo("Previsão de Faturamento", dataBr(d.data));
  linhaInfo("Validade", `${d.cfg.validadeDias} dias (até ${dataBr(validade)})`);
  if (d.vendedor) linhaInfo("Vendedor", d.vendedor);
  y -= 8;
  const obs = [
    d.dados.entrega === "retirada" ? `FRETE FOB - RETIRADA${d.cfg.retirada ? `: ${d.cfg.retirada}` : ""}` : d.freteInfo ? `FRETE: ${d.freteInfo}` : "",
    d.dados.entrega !== "retirada" && d.dados.cep ? `ENTREGA: CEP ${formatarCep(d.dados.cep)}${cidade ? ` - ${cidade}` : ""}` : "",
    d.cfg.prazo ? `PRAZO: ${d.cfg.prazo}` : "",
    d.cfg.pagamento ? `CONDIÇÃO DE PAGAMENTO: ${d.cfg.pagamento}` : "",
    d.cfg.observacoes ?? "",
  ].filter(Boolean);
  for (const o of obs) {
    for (const l of quebrar(o, reg, 8, W - 2 * M - 4)) { precisa(12); txt(l, M + 2, y, { t: 8 }); y -= 11; }
    y -= 8;
  }

  // Produto(s): descrição detalhada e foto (Omie)
  const comDetalhe = d.itens.map((it, i) => ({ it, p: d.produtos?.[i] })).filter(({ p }) => p?.detalhe || p?.imagem);
  if (comDetalhe.length) {
    y -= 4;
    precisa(40);
    page.drawRectangle({ x: M, y: y - 5, width: W - 2 * M, height: 17, color: CLARO });
    txt("Produto", M + 2, y, { f: neg, t: 12 });
    y -= 24;
    for (const { it, p } of comDetalhe) {
      precisa(40);
      page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 14, color: rgb(0.97, 0.97, 0.97) });
      txt(`${it.codigo ? `${it.codigo} - ` : ""}${it.descricao}`.toUpperCase(), M + 2, y, { f: neg, t: 9.5 });
      y -= 14;
      if (p?.detalhe) for (const l of quebrar(p.detalhe, reg, 7.5, W - 2 * M - 4)) { precisa(11); txt(l, M + 2, y, { t: 7.5 }); y -= 10; }
      const foto = await imagem(pdf, p?.imagem);
      if (foto) {
        const h = 80, w = (foto.width / foto.height) * h;
        precisa(h + 30);
        y -= 20;
        page.drawImage(foto, { x: M + 2, y: y - h, width: Math.min(w, 200), height: h });
        y -= h + 10;
      }
      y -= 10;
    }
  }

  // Rodapé em todas as páginas
  const paginas = pdf.getPages();
  const gerado = `Gerado em ${dataBr(d.data)} às ${horaBr(d.data)}${d.geradoPor ? ` por ${d.geradoPor}` : ""}`;
  paginas.forEach((pg, i) => {
    page = pg;
    const centro = (s: string, yy: number) => txt(s, (W - larg(s, reg, 7)) / 2, yy, { t: 7, c: CINZA });
    centro(gerado, 30);
    centro(`Página ${i + 1} de ${paginas.length}`, 20);
  });

  return Buffer.from(await pdf.save());
}
