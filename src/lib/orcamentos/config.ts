/** Configuração do agente de orçamento (sem servidor: usada também pela tela). */

export type FaixaDesconto = { min: number; descontoPct: number };
/** estoqueFixo: estoque que o agente considera para este produto (null = o do Omie). Serve para produto de fabricação própria. */
export type ProdutoOrcamento = { produtoId: string; rendimentoM2: number; faixas: FaixaDesconto[]; estoqueFixo?: number | null };

/** Condição para quem já é cliente no Omie: por etiqueta (tag) do cliente, desconto e/ou tabela de preço do Omie. */
export type RegraCliente = { tag: string; descontoPct: number; tabela: string | null };
export type ClientesOrcamento = { usar: boolean; cadastrar: boolean; descontoPct: number; regras: RegraCliente[]; vendedorDoCliente: boolean; checarAtraso: boolean };

export type ConfigOrcamento = {
  ligado: boolean;
  /** aprovar: o vendedor confere e envia; automatico: sai sozinho quando não há pendência. */
  modo: "aprovar" | "automatico";
  loja: "asfaltomulti" | "lojadoasfalto";
  produtos: ProdutoOrcamento[];
  validadeDias: number;
  prazo: string; // prazo de entrega/produção informado no orçamento
  pagamento: string; // condições de pagamento
  observacoes: string; // aparece no rodapé do PDF (ex.: impostos)
  retirada: string; // endereço para retirada (vazio = só entrega)
  cepOrigem?: string; // CEP de onde saem os produtos do agente (ex.: a usina); vazio = o de Fretes
  limiteSemAprovacao: number; // total acima disso vai para aprovação (0 = sem limite)
  contaEmail: string | null; // conta de envio do e-mail (vazio = SMTP da loja)
  clientes: ClientesOrcamento;
};

export const CONFIG_PADRAO: ConfigOrcamento = {
  ligado: false,
  modo: "aprovar",
  loja: "asfaltomulti",
  produtos: [],
  validadeDias: 7,
  prazo: "A combinar após a confirmação do pedido",
  pagamento: "PIX, boleto ou cartão. Condições especiais sob consulta.",
  observacoes: "Valores com impostos conforme a nota fiscal. Frete calculado para o CEP informado e sujeito à confirmação da transportadora.",
  retirada: "",
  limiteSemAprovacao: 0,
  contaEmail: null,
  clientes: { usar: true, cadastrar: true, descontoPct: 0, regras: [], vendedorDoCliente: true, checarAtraso: true },
};

export function lerConfig(json: string | null | undefined): ConfigOrcamento {
  try {
    const c = JSON.parse(json || "{}") as Partial<ConfigOrcamento>;
    return { ...CONFIG_PADRAO, ...c, produtos: Array.isArray(c.produtos) ? c.produtos : [], clientes: { ...CONFIG_PADRAO.clientes, ...(c.clientes ?? {}), regras: Array.isArray(c.clientes?.regras) ? c.clientes.regras : [] } };
  } catch {
    return { ...CONFIG_PADRAO };
  }
}

/** "10:5, 50:8" → [{min:10, descontoPct:5}, {min:50, descontoPct:8}] */
export function lerFaixas(txt: string): FaixaDesconto[] {
  return txt.split(/[,;\n]/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const [a, b] = p.split(/[:=]/).map((x) => Number(String(x ?? "").replace(",", ".").replace(/[^\d.]/g, "")));
    return { min: a, descontoPct: b };
  }).filter((f) => f.min > 0 && f.descontoPct > 0 && f.descontoPct < 100).sort((a, b) => a.min - b.min);
}
export const faixasTexto = (f: FaixaDesconto[]) => f.map((x) => `${x.min}:${x.descontoPct}`).join(", ");

/** Desconto (%) pela quantidade: vale a maior faixa alcançada. */
export function descontoPorQuantidade(f: FaixaDesconto[], qtd: number) {
  return f.filter((x) => qtd >= x.min).reduce((m, x) => Math.max(m, x.descontoPct), 0);
}

export const STATUS_ORCAMENTO: Record<string, string> = {
  coletando: "Coletando dados",
  aprovacao: "Aguardando aprovação",
  enviado: "Enviado",
  aceito: "Aceito",
  recusado: "Recusado",
  descartado: "Descartado",
};

export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "Revenda:5, Construtora:3:12345" → etiqueta : desconto % : código da tabela de preço do Omie (opcional). */
export function lerRegras(txt: string): RegraCliente[] {
  return txt.split(/[,;\n]/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const [tag, d, t] = p.split(":").map((x) => (x ?? "").trim());
    return { tag, descontoPct: Math.min(99, Math.max(0, Number((d ?? "").replace(",", ".")) || 0)), tabela: t && /^\d+$/.test(t) ? t : null };
  }).filter((r) => r.tag && (r.descontoPct > 0 || r.tabela));
}
export const regrasTexto = (r: RegraCliente[]) => r.map((x) => [x.tag, x.descontoPct || 0, ...(x.tabela ? [x.tabela] : [])].join(":")).join(", ");

/** A regra que vale para o cliente: a primeira cuja etiqueta ele tem. */
export const regraDoCliente = (regras: RegraCliente[], tags: string[]) => regras.find((r) => tags.some((t) => t.toLowerCase() === r.tag.toLowerCase())) ?? null;
