/** Regras do checkout abandonado que não dependem do servidor. */

export type CheckoutShopify = {
  token?: string; email?: string | null; phone?: string | null; abandoned_checkout_url?: string; total_price?: string;
  created_at?: string; updated_at?: string; completed_at?: string | null;
  shipping_address?: { phone?: string } | null;
  customer?: { first_name?: string | null; last_name?: string | null; phone?: string | null } | null;
  billing_address?: { first_name?: string; last_name?: string; city?: string; province_code?: string; phone?: string } | null;
  line_items?: { title?: string; quantity?: number }[];
};

/** O que o hub guarda de um checkout (webhook ou busca na Shopify). */
export function dadosDoCheckout(c: CheckoutShopify) {
  const nome = [c.customer?.first_name ?? c.billing_address?.first_name, c.customer?.last_name ?? c.billing_address?.last_name].filter(Boolean).join(" ") || null;
  return {
    email: c.email?.toLowerCase() || null, nome,
    telefone: c.phone || c.billing_address?.phone || c.shipping_address?.phone || c.customer?.phone || null,
    url: c.abandoned_checkout_url || null, valor: Number(c.total_price) || 0,
    itens: (c.line_items ?? []).map((i) => ({ titulo: i.title, qtd: i.quantity })),
  };
}

/** Meia-noite de hoje no horário de Brasília. */
export function inicioDeHojeSP(agora = new Date()) {
  return new Date(`${agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })}T00:00:00-03:00`);
}

/**
 * Dos checkouts em aberto desde `desde`, fica um por cliente (o mais recente), para ninguém receber a mesma sequência duas vezes.
 * Quem não deixou e-mail nem telefone fica de fora.
 */
export function escolherCheckouts(lista: CheckoutShopify[], desde: Date) {
  const abertos = lista.filter((c) => c.token && !c.completed_at && c.created_at && new Date(c.created_at) >= desde)
    .sort((a, b) => new Date(b.updated_at ?? b.created_at!).getTime() - new Date(a.updated_at ?? a.created_at!).getTime());
  const vistos = new Set<string>();
  const escolhidos: CheckoutShopify[] = [];
  let semContato = 0, repetidos = 0;
  for (const c of abertos) {
    const d = dadosDoCheckout(c);
    const chaves = [d.email, d.telefone?.replace(/\D/g, "").slice(-8)].filter(Boolean) as string[];
    if (!chaves.length) { semContato++; continue; }
    const jaVeio = chaves.some((k) => vistos.has(k));
    chaves.forEach((k) => vistos.add(k));
    if (jaVeio) repetidos++; else escolhidos.push(c);
  }
  return { escolhidos, semContato, repetidos };
}

const ENVIOU = /^(WhatsApp enviado|Mensagem aguardando aprovação|E-mail na fila|Orçamento montado|Pedido de orçamento enviado|Respondeu com o manual|A IA respondeu|Pesquisa NPS enviada|Tarefa criada)/;

/**
 * A execução terminou sem mandar nada (pulou o passo ou deu erro) e pode rodar de novo sem repetir mensagem.
 * Erro por tempo esgotado fica de fora: a mensagem pode ter saído.
 */
export function podeRodarDeNovo(status: string, log: { texto: string }[]) {
  if (status !== "concluida" && status !== "erro") return false;
  return !log.some((l) => ENVIOU.test(l.texto) || /timeout|timed out|aborted|não confirmou/i.test(l.texto));
}
