/**
 * Leitura do XML da NF-e do fornecedor (padrão SEFAZ, versão 4.00): cabeçalho e itens.
 * Sem dependências: o layout é fixo, então basta ler as tags conhecidas.
 */
export type NotaItem = { seq: number; codigo: string; descricao: string; unidade: string; quantidade: number; valorUnit: number; ean: string | null };
export type Nota = { chave: string; numero: string; serie: string; emissao: Date | null; valor: number; fornecedor: { nome: string; documento: string; fantasia: string | null }; itens: NotaItem[] };

const tag = (xml: string, nome: string) => {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1].trim() : "";
};
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const num = (s: string) => Number(s) || 0;

export function lerNotaXml(xml: string): Nota {
  if (!/<(?:\w+:)?infNFe[\s>]/.test(xml)) throw new Error("Esse arquivo não parece ser o XML de uma NF-e.");
  const idAttr = xml.match(/<(?:\w+:)?infNFe[^>]*\sId="NFe(\d{44})"/);
  const chave = idAttr?.[1] ?? tag(xml, "chNFe");
  if (!/^\d{44}$/.test(chave)) throw new Error("Não achei a chave de acesso de 44 números no XML.");
  const ide = tag(xml, "ide"), emit = tag(xml, "emit"), total = tag(xml, "ICMSTot");
  const itens: NotaItem[] = [];
  const re = /<(?:\w+:)?det\s[^>]*nItem="(\d+)"[^>]*>([\s\S]*?)<\/(?:\w+:)?det>/g;
  for (let m; (m = re.exec(xml)); ) {
    const prod = tag(m[2], "prod");
    const ean = tag(prod, "cEAN");
    itens.push({
      seq: Number(m[1]), codigo: decode(tag(prod, "cProd")), descricao: decode(tag(prod, "xProd")), unidade: decode(tag(prod, "uCom")),
      quantidade: num(tag(prod, "qCom")), valorUnit: num(tag(prod, "vUnCom")), ean: /^\d{8,14}$/.test(ean) ? ean : null,
    });
  }
  if (!itens.length) throw new Error("O XML não tem itens.");
  const emissao = tag(ide, "dhEmi") || tag(ide, "dEmi");
  return {
    chave, numero: tag(ide, "nNF"), serie: tag(ide, "serie"), emissao: emissao ? new Date(emissao) : null, valor: num(tag(total, "vNF")),
    fornecedor: { nome: decode(tag(emit, "xNome")), documento: tag(emit, "CNPJ") || tag(emit, "CPF"), fantasia: decode(tag(emit, "xFant")) || null },
    itens,
  };
}

/** Confere a chave de acesso (44 números, dígito verificador módulo 11). */
export function chaveValida(chave: string) {
  const c = chave.replace(/\D/g, "");
  if (c.length !== 44) return false;
  let soma = 0, peso = 2;
  for (let i = 42; i >= 0; i--) { soma += Number(c[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === Number(c[43]);
}

/** Da chave dá para tirar o CNPJ do emitente, a série e o número da nota. */
export function dadosDaChave(chave: string) {
  const c = chave.replace(/\D/g, "");
  return { documento: c.slice(6, 20), serie: String(Number(c.slice(22, 25))), numero: String(Number(c.slice(25, 34))) };
}
