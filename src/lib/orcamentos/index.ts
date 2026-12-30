import "server-only";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { and, asc, desc, eq, gt, ilike, inArray, sql } from "drizzle-orm";
import { db, schema } from "../db";
import type { DadosOrcamento, ItemOrcamento } from "@/db/schema";
import { getSetting, setSetting } from "../settings";
import { getConfig } from "../integrations/store";
import { AI_PROVIDERS, extrairJson, type AiProvider } from "../ai";
import { acharDocumento, garantirFunil, negociacoesDoTelefone, registrar } from "../crm";
import { cotar, cepOrigemPadrao } from "../frete";
import { semMedidas, volumes } from "../produtos";
import { emailValido } from "../email/contatos";
import { enviarEmailDireto, marcaDa } from "../email/envio";
import { LOJA_PADRAO, LOJAS, lojaValida, nomeLoja, type LojaId } from "../lojas";
import { brl, descontoPorQuantidade, lerConfig, precoPorQuantidade, regraDoCliente, type ConfigOrcamento } from "./config";
import { acharClienteOmie, cadastrarClienteOmie, enderecoDoCep, precoNaTabela, titulosEmAtraso, usuarioDoVendedor } from "../omie-clientes";
import { estimarFrete } from "../frete/historico";
import { precoPraticado } from "../omie-vendas";
import { gerarPdf, numeroExibido, numeroFormatado, type ClientePdf, type EmpresaPdf, type ProdutoPdf } from "./pdf";
import { lancarOrcamentoOmie } from "./omie";
import { recesso } from "../ia-treino";
import { omieDaLoja } from "../lojas-server";
import { call } from "../integrations/omie";

/*
 * Agente de orçamento: o cliente pede um orçamento no WhatsApp, o agente pergunta só o que falta
 * (produto, quantidade ou área, entrega ou retirada, CEP, nome/CPF/CNPJ, e-mail), o hub calcula
 * preço, desconto por quantidade, estoque e frete — a IA só entende as respostas, não calcula nada —
 * e gera o PDF numerado. Sem pendência e no modo automático, envia sozinho; senão vai para aprovação.
 */

const O = schema.orcamentos, N = schema.crmNegociacoes;

/*
 * Uma configuração por loja (setting orcamento.config.<loja>). A antiga "orcamento.config" vale para a loja que ela indicava.
 * Cada loja escolhe em quais números do WhatsApp o agente dela responde; o orçamento usa o Omie, os produtos e a marca dessa loja.
 */
export async function configOrcamento(loja: LojaId = LOJA_PADRAO): Promise<ConfigOrcamento> {
  const propria = await getSetting(`orcamento.config.${loja}`);
  if (propria) return { ...lerConfig(propria), loja };
  const antiga = lerConfig(await getSetting("orcamento.config"));
  if (antiga.loja === loja) return antiga;
  return { ...lerConfig(null), loja };
}
export async function salvarConfigOrcamento(c: ConfigOrcamento) { await setSetting(`orcamento.config.${c.loja}`, JSON.stringify(c)); }
export async function configsOrcamento() { return Promise.all(LOJAS.map((l) => configOrcamento(l.id))); }

/** Qual loja atende este número: a que escolheu o número; se nenhuma escolheu, a que não escolheu número nenhum. */
export async function configDaConexao(conexaoId: string): Promise<ConfigOrcamento | null> {
  const todas = (await configsOrcamento()).filter((c) => c.ligado && c.produtos.length);
  return todas.find((c) => c.conexoes.includes(conexaoId))
    ?? todas.find((c) => !c.conexoes.length && !(todas.some((o) => o.conexoes.includes(conexaoId))))
    ?? null;
}
const cfgDo = (o: { loja: string }) => configOrcamento(lojaValida(o.loja));

const pasta = () => path.join(path.dirname(process.env.MANUAIS_DIR ?? "/app/data/manuais"), "orcamentos");
export async function lerPdf(arquivo: string) { return readFile(path.join(pasta(), path.basename(arquivo))); }

/** Vontade de comprar (sem pedir preço): "tenho interesse", "quero 100 sacos", "preciso de emulsão"... */
export const COMPRA = /interess|\bquero\b|\bqueria\b|\bpreciso\b|gostaria|\bcomprar\b|encomend|fazer (um )?pedido|\d+\s*(sacos?|sc|unidades?|un\b|baldes?|tambor(es)?|barril|barris|lombadas?|m2|m²|metros?)/i;
/** Assunto de pós-venda: não abre orçamento só por citar o produto. */
const POSVENDA = /chegou|entreg(ue|aram|a de)|reclama|problema|defeito|nota fiscal|\bnf\b|boleto|rastre|troca|devolu/i;
export const INTENCAO = /or[çc]amento|cota[çc][ãa]o|\bcotar\b|pre[çc]o|quanto (custa|sai|fica|[ée]|que [ée])\b|qual (o|é o|e o) valor|valor (do|da|de|dos|das)\b|tabela de pre|\bpre[çc]os\b/i;
const soDig = (s?: string | null) => String(s ?? "").replace(/\D/g, "");
/** É empresa quando o documento é CNPJ. */
const ehEmpresa = (d: DadosOrcamento) => soDig(d.documento).length === 14;
/** Como chamar a pessoa: o nome de quem conversa (empresa) ou o primeiro nome (pessoa física). Vazio quando não sabe. */
export const primeiroNome = (d: DadosOrcamento) => {
  const n = d.contato || (ehEmpresa(d) ? "" : d.nome) || "";
  const p = n.trim().split(/\s+/)[0] ?? "";
  return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : "";
};
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/**
 * Chamado a cada mensagem do cliente (números com IA ligada). Devolve o id do orçamento quando o
 * agente de orçamento cuida da mensagem (há uma coleta aberta ou o cliente pediu preço/orçamento).
 */
export async function orcamentoDaMensagem(conexaoId: string, chat: string, texto: string): Promise<string | null> {
  const cfg = await configDaConexao(conexaoId);
  if (!cfg) return null;
  const aberto = await db.query.orcamentos.findFirst({
    where: and(eq(O.conexaoId, conexaoId), eq(O.chat, chat), eq(O.status, "coletando"), gt(O.updatedAt, new Date(Date.now() - 48 * 3600_000))),
    orderBy: desc(O.createdAt),
  });
  if (aberto) return aberto.id;
  if (!INTENCAO.test(texto) && !(await querComprar(cfg, texto))) return null;
  const [o] = await db.insert(O).values({ loja: cfg.loja, canal: "whatsapp", conexaoId, chat, status: "coletando", dados: { perguntas: 0 } }).returning({ id: O.id });
  return o.id;
}

/** Abre orçamento sem a palavra "preço": quando o cliente diz que quer comprar ou cita um produto do agente (fora de pós-venda). */
async function querComprar(cfg: ConfigOrcamento, texto: string) {
  if (POSVENDA.test(texto)) return false;
  if (COMPRA.test(texto)) return true;
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const t = norm(texto);
  const comuns = new Set(["multi", "para", "com", "cm", "kg", "de", "da", "do"]);
  const lista = await produtosDoAgente(cfg);
  return lista.some(({ p }) => norm(p.descricao).split(/[^a-z0-9]+/).some((w) => w.length >= 5 && !comuns.has(w) && t.includes(w)));
}

/* ───────────────────────── Coleta dos dados ───────────────────────── */

type Extraido = {
  produto_id?: string | null; quantidade?: number | null; area_m2?: number | null; entrega?: string | null; cep?: string | null;
  cidade?: string | null; nome?: string | null; contato?: string | null; conhece_produto?: boolean | null; documento?: string | null; email?: string | null; sem_email?: boolean; quer_humano?: boolean; desistiu?: boolean;
};

async function produtosDoAgente(cfg: ConfigOrcamento) {
  const ids = cfg.produtos.map((p) => p.produtoId);
  if (!ids.length) return [];
  const rows = await db.query.produtos.findMany({ where: inArray(schema.produtos.id, ids) });
  return cfg.produtos.map((c) => ({ c, p: rows.find((r) => r.id === c.produtoId) })).filter((x): x is { c: typeof x.c; p: NonNullable<typeof x.p> } => Boolean(x.p && x.p.ativo));
}

async function conversa(conexaoId: string, chat: string, desde: Date) {
  const M = schema.waMessages;
  const msgs = await db.query.waMessages.findMany({
    where: and(eq(M.conexaoId, conexaoId), eq(M.chat, chat), gt(M.createdAt, new Date(desde.getTime() - 10 * 60_000))),
    orderBy: desc(M.createdAt), limit: 20,
  });
  return msgs.reverse();
}

/** Lê as respostas do cliente com a IA (se houver) e confere tudo com regras. */
async function extrair(cfg: ConfigOrcamento, dados: DadosOrcamento, lista: Awaited<ReturnType<typeof produtosDoAgente>>, msgs: { fromMe: boolean; text: string }[]) {
  const doCliente = msgs.filter((m) => !m.fromMe).map((m) => m.text);
  const ultima = doCliente[doCliente.length - 1] ?? "";
  const tudo = doCliente.join("\n");
  const novo: DadosOrcamento = {};
  let querHumano = false, desistiu = false;

  // 1) IA: entende linguagem natural ("uns 30 sacos", "retiro aí", "pode mandar no meu email").
  const provider = (await getSetting("ia.provedor")) as AiProvider;
  const iaCfg = AI_PROVIDERS.includes(provider) ? await getConfig(provider) : null;
  if (iaCfg) {
    const produtosTxt = lista.map(({ c, p }, i) => `${i + 1}) id=${p.id} | ${p.descricao} | unidade ${p.unidade ?? "un"}${c.rendimentoM2 ? ` | rende ${c.rendimentoM2} m² por unidade` : ""}`).join("\n");
    const system =
      "Você lê uma conversa (WhatsApp ou e-mail) de um cliente pedindo orçamento e extrai os dados que ELE informou. Não invente nada: o que o cliente não disse fica null.\n" +
      `Produtos que podem ser orçados (use o id exato). O cliente fala o produto com as palavras dele (nome, apelido, marca ou para que vai usar): escolha o produto que corresponde; se ficar entre dois ou mais, ou não corresponder a nenhum, deixe null:\n${produtosTxt}\n` +
      `Dados já anotados: ${JSON.stringify(dados)}. A última pergunta feita foi sobre: ${dados.ultimaPergunta ?? "nada ainda"}.\n` +
      "Campos: produto_id (string|null), quantidade (número de unidades|null), area_m2 (número|null, quando o cliente der a área em vez da quantidade), " +
      "entrega (\"entrega\"|\"retirada\"|null), cep (8 dígitos|null), cidade (string|null), nome (nome da pessoa ou da empresa que vai no orçamento|null), contato (nome da PESSOA que está conversando, quando o orçamento é para uma empresa; nunca o nome da empresa|null), documento (CPF ou CNPJ só dígitos|null), " +
      "conhece_produto (true se disse que já conhece/já usou o produto, false se não conhece|null), email (string|null), sem_email (true se ele disse que não quer por e-mail), quer_humano (true SÓ se pediu claramente para falar com uma pessoa, atendente ou vendedor; reclamação ou pedido de desconto não contam), " +
      "desistiu (true se disse que não quer mais o orçamento).";
    const j = await extrairJson<Extraido>(provider, iaCfg, system, msgs.map((m) => `${m.fromMe ? "Atendente" : "Cliente"}: ${m.text}`).join("\n")).catch(() => null);
    if (j) {
      if (j.produto_id && lista.some((x) => x.p.id === j.produto_id)) novo.produtoId = j.produto_id;
      if (Number(j.quantidade) > 0 && Number(j.quantidade) < 1e6) novo.quantidade = Math.ceil(Number(j.quantidade));
      if (Number(j.area_m2) > 0 && Number(j.area_m2) < 1e7) novo.areaM2 = Number(j.area_m2);
      if (j.entrega === "entrega" || j.entrega === "retirada") novo.entrega = j.entrega;
      if (soDig(j.cep).length === 8) novo.cep = soDig(j.cep);
      if (j.cidade) novo.cidade = String(j.cidade).slice(0, 60);
      if (j.nome && String(j.nome).trim().length >= 2) novo.nome = String(j.nome).trim().slice(0, 80);
      if (j.contato && String(j.contato).trim().length >= 2) novo.contato = String(j.contato).trim().slice(0, 60);
      const d = j.documento ? acharDocumento(String(j.documento)) : null;
      if (d) novo.documento = d.numero;
      if (j.email && emailValido(String(j.email).trim().toLowerCase())) novo.email = String(j.email).trim().toLowerCase();
      if (j.sem_email) novo.semEmail = true;
      if (typeof j.conhece_produto === "boolean") novo.conhece = j.conhece_produto;
      querHumano = Boolean(j.quer_humano);
      desistiu = Boolean(j.desistiu);
    }
  }

  // 2) Regras: confirmam e completam o que dá para ler sem IA.
  const cep = tudo.match(/\b\d{5}-?\d{3}\b/g)?.pop();
  if (cep) novo.cep = soDig(cep);
  const doc = acharDocumento(tudo);
  if (doc) novo.documento = doc.numero;
  const em = tudo.match(EMAIL_RE)?.[0]?.toLowerCase();
  if (em && emailValido(em)) novo.email = em;
  const ult = ultima.trim().toLowerCase();
  switch (dados.ultimaPergunta) {
    case "produto": {
      const n = Number(ult.match(/^\d{1,2}$/)?.[0]);
      if (n >= 1 && n <= lista.length) novo.produtoId = lista[n - 1].p.id;
      if (!novo.produtoId) {
        const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const achados = lista.filter(({ p }) => semAcento(p.descricao).split(/[^a-z0-9]+/).filter((w) => w.length > 3).some((w) => semAcento(ult).includes(w)));
        if (achados.length === 1) novo.produtoId = achados[0].p.id;
      }
      break;
    }
    case "quantidade": {
      const num = Number((ult.match(/\d+(?:[.,]\d+)?/)?.[0] ?? "").replace(",", "."));
      if (num > 0 && novo.quantidade == null && novo.areaM2 == null) {
        if (/m\s*²|m2|metro/.test(ult)) novo.areaM2 = num; else novo.quantidade = Math.ceil(num);
      }
      break;
    }
    case "entrega":
      if (!novo.entrega) novo.entrega = /retir|busco|buscar|pego|pegar/.test(ult) ? "retirada" : /entreg|envi|mand/.test(ult) ? "entrega" : undefined;
      break;
    case "conhece":
      if (novo.conhece == null) novo.conhece = /\b(sim|j[áa]|conhe[çc]o|usei|uso|compro|comprei)\b/.test(ult) && !/\bn[ãa]o\b|nunca/.test(ult) ? true : /\bn[ãa]o\b|nunca|primeira vez/.test(ult) ? false : undefined;
      break;
    case "email":
      if (!novo.email && /\bn[ãa]o\b|dispenso|s[óo] (pelo|no) (whats|zap)/.test(ult)) novo.semEmail = true;
      break;
    case "contato":
      if (!novo.contato) {
        const n = ultima.replace(/^(sou (o|a)|aqui [ée] (o|a)|meu nome [ée]|[ée] (o|a)|fala com (o|a)|com (o|a))\s+/i, "").replace(/[^\p{L}\s'-]/gu, " ").replace(/\s+/g, " ").trim();
        if (n.length >= 2 && n.length <= 60 && !/\d/.test(ultima)) novo.contato = n;
      }
      break;
    case "nome":
      if (!novo.nome && !iaCfg) {
        const n = ultima.replace(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, "").replace(/[^\p{L}\s.&-]/gu, " ").replace(/\s+/g, " ").trim();
        if (n.length >= 2) novo.nome = n.slice(0, 80);
      }
      break;
  }
  if (lista.length === 1 && !novo.produtoId && !dados.produtoId) novo.produtoId = lista[0].p.id;
  if (/(falar|conversar) com (uma |um |o |a )?(pessoa|atendente|vendedor|vendedora|humano|algu[ée]m)|atendente humano|quero (um|uma) (atendente|pessoa|vendedor)/i.test(ultima)) querHumano = true;
  return { novo, querHumano, desistiu };
}

function proximaPergunta(cfg: ConfigOrcamento, d: DadosOrcamento, rendimento: number) {
  if (!d.produtoId) return "produto";
  // Quem ainda não é cliente: pergunta uma vez se já conhece/já usou o produto (se não, a IA explica antes de seguir).
  if (!d.clienteOmie && d.conhece == null && !d.pediuConhece && !d.emails) return "conhece"; // por e-mail não pergunta
  if (!d.quantidade && !(d.areaM2 && rendimento)) return "quantidade";
  if (!d.entrega && cfg.retirada) return "entrega";
  // Sem endereço de retirada é sempre entrega: o CEP é obrigatório para o frete.
  if ((d.entrega ?? "entrega") === "entrega" && !d.cep) return "cep";
  if (!d.nome) return "nome";
  // Para cadastrar no Omie antes do orçamento é preciso o CPF/CNPJ: pede uma vez; se não vier, segue e o vendedor completa.
  if (cfg.clientes.usar && cfg.clientes.cadastrar && !d.clienteOmie && !d.documento && d.ultimaPergunta !== "documento" && !d.pediuDocumento) return "documento";
  // Empresa (CNPJ): o nome é o da empresa; pergunta com quem está falando (uma vez).
  if (ehEmpresa(d) && !d.contato && !d.pediuContato) return "contato";
  if (!d.email && !d.semEmail) return "email";
  return null;
}

function textoPergunta(qual: string, lista: Awaited<ReturnType<typeof produtosDoAgente>>, rendimento: number, unidade: string) {
  switch (qual) {
    case "produto":
      return "Qual produto você precisa? Pode me dizer o nome ou para que vai usar que eu te ajudo.";
    case "quantidade":
      return rendimento
        ? `Quantos ${unidade} você precisa? Se preferir, me diga o tamanho da área em m² que eu calculo a quantidade.`
        : `Quantos ${unidade} você precisa?`;
    case "entrega": return "Vai ser entrega no endereço ou retirada aqui na fábrica?";
    case "cep": return "Qual o CEP do local de entrega?";
    case "nome": return "Para o orçamento, me passa seu nome (ou o nome da empresa) e, se tiver, o CPF ou CNPJ.";
    case "documento": return "Para emitir o orçamento em seu nome, me passa o CPF ou o CNPJ, por favor.";
    case "conhece": return "Você já conhece ou já usou esse produto?";
    case "contato": return "E com quem eu estou falando? Me diz seu nome, por favor.";
    case "email": return "Quer receber o orçamento também por e-mail? Se sim, me manda o e-mail. Se não precisar, é só responder \"não\".";
    default: return "";
  }
}

const emAndamento = new Set<string>();

/**
 * Já é cliente? Procura no Omie pelo CPF/CNPJ, e-mail ou telefone (só quando algum desses muda) e,
 * se achar, completa os dados para o agente não perguntar de novo.
 */
async function verCliente(cfg: ConfigOrcamento, loja: string, dados: DadosOrcamento, telefone: string | null) {
  if (!cfg.clientes.usar) return;
  const chave = [soDig(dados.documento), dados.email ?? "", soDig(telefone)].join("|");
  if (dados.buscaOmie === chave || (dados.clienteOmie && dados.buscaOmie)) return;
  dados.buscaOmie = chave;
  const c = await acharClienteOmie(lojaValida(loja), { documento: dados.documento, email: dados.email, telefone }).catch((e) => { console.error("orçamento/Omie:", e instanceof Error ? e.message : e); return null; });
  if (!c) return;
  dados.clienteOmie = { codigo: c.codigo, nome: c.nome, tags: c.tags, vendedorEmail: c.vendedorEmail };
  if (soDig(c.documento).length === 14) {
    // Empresa: o orçamento sai no nome do cadastro; o nome que a pessoa deu é de quem está conversando.
    if (dados.nome && dados.nome !== c.nome && !dados.contato) dados.contato = dados.nome;
    dados.nome = c.nome;
  } else if (!dados.nome) dados.nome = c.nome;
  if (!dados.documento && c.documento) dados.documento = c.documento;
  if (!dados.email && !dados.semEmail && c.email) dados.email = c.email;
  if (!dados.cidade && c.cidade) dados.cidade = c.cidade;
}

/**
 * Conversa natural: a IA responde ao que o cliente disse (dúvidas de uso, aplicação, entrega…) e conduz para a próxima
 * informação, com as palavras dela. Preço, estoque, prazo e frete ficam só no PDF. Se a resposta sair com valor, sem a
 * lista de produtos ou longa demais, usa a pergunta pronta.
 */
async function falaNatural(conexaoId: string, chat: string, d: DadosOrcamento, produto: string | null, base: string, explicar = false, prazo = "") {
  if (process.env.ORCAMENTO_SEM_FALA_NATURAL) return null;
  const sabemos = [d.clienteOmie ? "já é cliente da loja (tem cadastro)" : "cliente novo (ainda não comprou)",
    explicar && "acabou de dizer que NÃO conhece o produto: explique em 2 ou 3 frases o que é, para que serve e como se aplica, antes de seguir",
    d.conhece === false && !explicar && "não conhecia o produto (já foi explicado)",
    d.conhece === true && "já conhece o produto", produto && `produto: ${produto}`, d.quantidade && `quantidade: ${d.quantidade}`, d.areaM2 && `área: ${d.areaM2} m²`,
    d.cep && `CEP: ${d.cep}`, d.nome && `cliente: ${d.nome}`, d.contato && `quem conversa: ${d.contato}`].filter(Boolean).join("; ") || "nada ainda";
  const lista = base.split("\n").filter((l) => /^\s*\d+[.)-]\s/.test(l));
  const extra = `AGORA VOCÊ ESTÁ AJUDANDO ESTE CLIENTE COM UM ORÇAMENTO. Já sabemos: ${sabemos}.
Escreva UMA mensagem de WhatsApp, curta e natural, como um vendedor atencioso (não um formulário):
1) Primeiro, responda ou comente o que o cliente acabou de dizer. Se ele fez uma pergunta (uso do produto, aplicação, rendimento, entrega, prazo de cura etc.), responda com base nas informações da empresa. Nunca fale preço, valor, desconto, estoque ou valor de frete: isso vai no orçamento em PDF. Prazo de entrega: ${prazo ? `pode dizer "${prazo}" (o vendedor confirma a data)` : "diga que o vendedor confirma junto com o frete"}.
2) Depois, peça com as suas palavras só esta informação: "${base.replace(/"/g, "'")}".${lista.length ? "\nInclua a lista numerada exatamente como está, uma opção por linha." : ""}
Não liste nem enumere os produtos da loja: deixe o cliente dizer o que precisa com as palavras dele (se ele perguntar o que vendemos, cite no máximo 2 ou 3 exemplos numa frase). Não peça outras informações, não cumprimente de novo se a conversa já começou, não use markdown e não passe de 4 frases fora da lista.`;
  const { gerarResposta } = await import("../whatsapp/service");
  const r = await gerarResposta(conexaoId, chat, extra);
  const t = r?.text?.trim();
  if (!t || r?.handoff || /^[{\[]/.test(t)) return null;
  if (/R\$|\d+,\d{2}\b|reais/i.test(t)) return null;
  if (lista.some((l) => !t.includes(l.trim()))) return null;
  if (t.length > 700 + lista.join("\n").length) return null;
  return t;
}

/** Continua a coleta do orçamento depois de uma mensagem do cliente. */
export async function continuarOrcamento(id: string, extra: { vendedorId?: string | null } = {}) {
  if (emAndamento.has(id)) return;
  emAndamento.add(id);
  try {
    // Junta mensagens que o cliente manda em sequência.
    const { tempoResposta } = await import("../ia-treino");
    const ms = process.env.ORCAMENTO_ESPERA_MS ? Number(process.env.ORCAMENTO_ESPERA_MS) : (await tempoResposta()).esperaSeg * 1000;
    await new Promise((r) => setTimeout(r, ms));
    const o = await db.query.orcamentos.findFirst({ where: eq(O.id, id) });
    if (!o || o.status !== "coletando" || !o.chat || !o.conexaoId) return;
    const { sendMessage, setAiPaused } = await import("../whatsapp/service");
    const chatRow = await db.query.waChats.findFirst({ where: and(eq(schema.waChats.conexaoId, o.conexaoId), eq(schema.waChats.chat, o.chat)) });
    if (chatRow?.aiPaused) return; // atendente humano assumiu
    const msgs = await conversa(o.conexaoId, o.chat, o.createdAt);
    if (!msgs.length || msgs[msgs.length - 1].fromMe) return; // já respondido
    const cfg = await cfgDo(o);
    const lista = await produtosDoAgente(cfg);
    if (!lista.length) return;

    const { novo, querHumano, desistiu } = await extrair(cfg, o.dados, lista, msgs);
    const dados: DadosOrcamento = { ...o.dados };
    for (const [k, v] of Object.entries(novo)) if (v !== undefined && v !== null) (dados as Record<string, unknown>)[k] = v;
    await verCliente(cfg, o.loja, dados, o.chat);
    const itemAtual = lista.find((x) => x.p.id === dados.produtoId);
    await sincronizarLead({ ...o, dados }, itemAtual?.p.descricao ?? null).catch((e) => console.error("orçamento/lead:", e instanceof Error ? e.message : e));
    const enviar = (t: string) => sendMessage(o.chat!, t, "ia", { conexao: o.conexaoId });

    if (desistiu) {
      await db.update(O).set({ status: "descartado", dados, updatedAt: new Date() }).where(eq(O.id, id));
      await enviar("Tudo bem! Se precisar de um orçamento depois, é só chamar aqui. 🙂");
      return;
    }
    const emRecesso = querHumano && (dados.perguntas ?? 0) < 20 ? await recesso() : null;
    if (emRecesso?.ligado) {
      // Sem ninguém para assumir: avisa do recesso uma vez e segue o orçamento normalmente.
      if (!dados.avisouRecesso) { await enviar(emRecesso.mensagem); dados.avisouRecesso = true; }
    } else if (querHumano || (dados.perguntas ?? 0) >= 20) {
      await db.update(O).set({ status: "aprovacao", dados, pendencias: ["O cliente pediu atendimento de uma pessoa"], updatedAt: new Date() }).where(eq(O.id, id));
      await enviar("Certo! Vou pedir para um vendedor continuar seu atendimento por aqui. 🙂");
      await setAiPaused(o.chat, true, o.conexaoId);
      return;
    }

    const item = lista.find((x) => x.p.id === dados.produtoId);
    const rend = item?.c.rendimentoM2 ?? 0;
    const qual = proximaPergunta(cfg, dados, rend);
    if (qual) {
      const intro = (dados.perguntas ?? 0) > 0 ? "" : dados.clienteOmie
        ? (primeiroNome(dados) ? `Oi, ${primeiroNome(dados)}! Que bom falar com você de novo. ` : `Olá! Que bom falar com a ${dados.nome} de novo. `) + "Vou montar seu orçamento agora mesmo. "
        : "Oi! Vou montar seu orçamento agora mesmo. ";
      if (qual === "documento") dados.pediuDocumento = true;
      if (qual === "contato") dados.pediuContato = true;
      if (qual === "conhece") dados.pediuConhece = true;
      dados.ultimaPergunta = qual;
      dados.perguntas = (dados.perguntas ?? 0) + 1;
      await db.update(O).set({ dados, updatedAt: new Date() }).where(eq(O.id, id));
      const base = intro + textoPergunta(qual, lista, rend, (item?.p.unidade || "unidades").toLowerCase().replace(/^un$/, "unidades").replace(/^sc$/, "sacos"));
      const explicar = o.dados.ultimaPergunta === "conhece" && dados.conhece === false;
      await enviar((await falaNatural(o.conexaoId, o.chat, dados, item?.p.descricao ?? null, base, explicar, cfg.prazoEntrega).catch(() => null)) ?? base);
      return;
    }

    if (!dados.entrega) dados.entrega = "entrega";
    dados.ultimaPergunta = null;
    await db.update(O).set({ dados, updatedAt: new Date() }).where(eq(O.id, id));
    await enviar("Perfeito, já tenho tudo! Estou calculando o valor e o frete, um instante...");
    await montarOrcamento(id, { vendedorId: extra.vendedorId ?? null });
  } finally {
    emAndamento.delete(id);
  }
}

const TEL_RE = /(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/;

/**
 * Pedido que chegou por e-mail (ver ./email.ts). No e-mail o agente pergunta tudo o que falta de uma vez,
 * no máximo duas vezes; depois disso, ou se a caixa não responde sozinha, passa para um vendedor.
 */
export async function continuarOrcamentoEmail(id: string, perguntar: boolean) {
  const o = await db.query.orcamentos.findFirst({ where: eq(O.id, id) });
  if (!o || o.status !== "coletando" || o.canal !== "email") return;
  const emails = o.dados.emails ?? [];
  if (!emails.length || !emails[emails.length - 1].deCliente) return;
  const cfg = await cfgDo(o);
  const lista = await produtosDoAgente(cfg);
  const { responderCliente } = await import("./email");
  const responder = (t: string) => responderCliente(id, t).catch((e) => { console.error("orçamento/e-mail:", e); return false; });
  const paraVendedor = async (motivo: string, dados: DadosOrcamento) => {
    await db.update(O).set({ status: "aprovacao", dados, pendencias: [motivo], updatedAt: new Date() }).where(eq(O.id, id));
    const nid = await negociacaoDoOrcamento({ ...o, dados }, 0, null).catch(() => null);
    if (nid) {
      await db.update(O).set({ negociacaoId: nid }).where(eq(O.id, id));
      await registrar(nid, null, "nota", `Pedido de orçamento por e-mail (${o.dados.email}): ${motivo}.`);
    }
  };
  if (!cfg.ligado || !lista.length) return paraVendedor("Agente de orçamento desligado ou sem produtos configurados", o.dados);

  const msgs = emails.map((e) => ({ fromMe: !e.deCliente, text: `${e.assunto ? `[${e.assunto}] ` : ""}${e.texto}` }));
  const { novo, querHumano, desistiu } = await extrair(cfg, o.dados, lista, msgs);
  const dados: DadosOrcamento = { ...o.dados };
  for (const [k, v] of Object.entries(novo)) if (v !== undefined && v !== null) (dados as Record<string, unknown>)[k] = v;
  if (!dados.telefone) {
    const t = emails.filter((e) => e.deCliente).map((e) => e.texto).join("\n").match(TEL_RE)?.[0];
    if (t) dados.telefone = soDig(t).replace(/^55(?=\d{10,11}$)/, "");
  }
  await verCliente(cfg, o.loja, dados, dados.telefone ?? null);
  if (desistiu) { await db.update(O).set({ status: "descartado", dados, updatedAt: new Date() }).where(eq(O.id, id)); return; }
  if (querHumano) return paraVendedor("O cliente pediu atendimento de uma pessoa ou condição especial", dados);

  const item = lista.find((x) => x.p.id === dados.produtoId);
  const rend = item?.c.rendimentoM2 ?? 0;
  // Tudo o que falta, na ordem do WhatsApp (sem perguntar o e-mail: já temos).
  const faltando: string[] = [];
  // Sem endereço de retirada não se pergunta entrega/retirada: é entrega (como no WhatsApp), e aí entra o CEP.
  const teste: DadosOrcamento = { ...dados, semEmail: true, entrega: dados.entrega ?? (cfg.retirada ? null : "entrega") };
  for (let q = proximaPergunta(cfg, teste, rend); q && faltando.length < 6; q = proximaPergunta(cfg, teste, rend)) {
    faltando.push(q);
    if (q === "produto") teste.produtoId = "?"; else if (q === "quantidade") teste.quantidade = 1; else if (q === "entrega") teste.entrega = "retirada"; else if (q === "cep") teste.cep = "0"; else if (q === "nome") teste.nome = "?"; else if (q === "documento") teste.pediuDocumento = true;
  }
  if (faltando.length) {
    if (!perguntar) return paraVendedor(`Faltam dados: ${faltando.join(", ")}`, dados);
    if ((dados.perguntas ?? 0) >= 2) return paraVendedor(`O cliente não completou os dados (${faltando.join(", ")})`, dados);
    const unidade = (item?.p.unidade || "unidades").toLowerCase().replace(/^un$/, "unidades").replace(/^sc$/, "sacos");
    const perguntas = faltando.map((q, i) => `${i + 1}. ${textoPergunta(q, lista, rend, unidade)}`);
    dados.perguntas = (dados.perguntas ?? 0) + 1;
    dados.ultimaPergunta = faltando[0];
    if (faltando.includes("documento")) dados.pediuDocumento = true;
    if (faltando.includes("contato")) dados.pediuContato = true;
    if (faltando.includes("conhece")) dados.pediuConhece = true;
    await db.update(O).set({ dados, updatedAt: new Date() }).where(eq(O.id, id));
    const ok = await responder(`Olá${primeiroNome(dados) ? `, ${primeiroNome(dados)}` : ""}! Obrigado pelo contato. Para montar seu orçamento, preciso só destas informações:\n\n${perguntas.join("\n\n")}\n\nÉ só responder este e-mail.`);
    if (!ok) return paraVendedor(`Faltam dados (${faltando.join(", ")}) e a resposta automática falhou`, dados);
    return;
  }
  if (!dados.entrega) dados.entrega = "entrega";
  dados.ultimaPergunta = null;
  await db.update(O).set({ dados, updatedAt: new Date() }).where(eq(O.id, id));
  await montarOrcamento(id);
}

/* ───────────────────────── Cálculo, PDF e envio ───────────────────────── */

/** Calcula preço, desconto, estoque e frete, gera o PDF e decide se envia ou vai para aprovação. */
export async function montarOrcamento(id: string, extra: { vendedorId?: string | null } = {}) {
  const o = await db.query.orcamentos.findFirst({ where: eq(O.id, id) });
  if (!o) throw new Error("Orçamento não encontrado.");
  const cfg = await cfgDo(o);
  const d = o.dados;
  const pc = cfg.produtos.find((x) => x.produtoId === d.produtoId);
  const p = d.produtoId ? await db.query.produtos.findFirst({ where: eq(schema.produtos.id, d.produtoId) }) : null;
  if (!p) throw new Error("Produto do orçamento não encontrado.");
  const pend: string[] = [];
  // Cliente novo: cadastra no Omie antes de montar o orçamento (precisa do CPF/CNPJ).
  if (cfg.clientes.usar && cfg.clientes.cadastrar && !d.clienteOmie) {
    if (!d.documento) pend.push("Cliente sem CPF/CNPJ: não deu para cadastrar no Omie");
    else {
      try {
        const c = await cadastrarClienteOmie(lojaValida(o.loja), { nome: d.nome ?? "Cliente", documento: d.documento, email: d.email ?? null, telefone: o.chat ?? d.telefone ?? null, cep: d.cep ?? null, cidade: d.cidade ?? null, contato: d.contato ?? null });
        d.clienteOmie = { codigo: c.codigo, nome: c.nome, tags: c.tags, vendedorEmail: c.vendedorEmail };
        d.clienteNovo = c.novo;
        await db.update(O).set({ dados: d }).where(eq(O.id, o.id));
      } catch (e) { pend.push(`Não consegui cadastrar o cliente no Omie (${e instanceof Error ? e.message : e})`); }
    }
  }
  const qtd = d.quantidade ?? (d.areaM2 && pc?.rendimentoM2 ? Math.ceil(d.areaM2 / pc.rendimentoM2) : 0);
  if (!qtd) pend.push("Quantidade não informada");
  const precoTabela = precoPorQuantidade(pc?.precos, qtd || 1);
  if (!p.valorUnit && !precoTabela && !(cfg.clientes.usar && d.clienteOmie && regraDoCliente(cfg.clientes.regras, d.clienteOmie.tags)?.tabela)) pend.push("Produto sem preço no cadastro (Omie)");
  // Quem já é cliente no Omie: condição pela etiqueta (desconto e/ou tabela de preço) e títulos em atraso.
  const cli = cfg.clientes.usar ? d.clienteOmie : null;
  const regra = cli ? regraDoCliente(cfg.clientes.regras, cli.tags) : null;
  // Tabela de preço por quantidade do agente (a da loja) vale no lugar do preço do Omie.
  let valorUnit = precoTabela ?? p.valorUnit;
  if (regra?.tabela) {
    const preco = await precoNaTabela(lojaValida(o.loja), regra.tabela, p.omieId).catch(() => null);
    if (preco) valorUnit = preco;
    else pend.push(`Não achei o preço na tabela ${regra.tabela} do Omie (cliente com a etiqueta ${regra.tag})`);
  }
  // Preço praticado no Omie: último preço deste cliente ou mediana de pedidos com volume parecido, perto da tabela.
  if (!regra?.tabela && cfg.precoHistorico.usar && valorUnit > 0 && qtd > 0) {
    const mins = (pc?.precos ?? []).map((x) => x.min).sort((a, b) => a - b);
    const lo = mins.filter((m) => m <= qtd).pop();
    const faixa = lo != null ? { min: lo, max: mins.find((m) => m > lo) ?? null } : { min: Math.max(1, Math.floor(qtd / 2)), max: qtd * 2 };
    const r = await precoPraticado({ loja: lojaValida(o.loja), produtoOmie: p.omieId, quantidade: qtd, clienteCodigo: cli?.codigo ?? null, base: valorUnit, faixa, variacaoPct: cfg.precoHistorico.variacaoPct }).catch(() => null);
    if (r) { valorUnit = r.preco; d.regraPreco = `${brl(r.preco)}/un: ${r.regra}`; }
  }
  if (cli && cfg.clientes.checarAtraso) {
    const t = await titulosEmAtraso(lojaValida(o.loja), cli.codigo);
    if (t?.quantidade) pend.push(`Cliente com ${t.quantidade} título(s) em atraso no Omie (${brl(t.total)})`);
  }
  const pct = Math.max(precoTabela ? 0 : descontoPorQuantidade(pc?.faixas ?? [], qtd), cli ? (regra ? regra.descontoPct : cfg.clientes.descontoPct) : 0);
  const bruto = Math.round(qtd * valorUnit * 100) / 100;
  const desconto = Math.round(bruto * pct) / 100;
  const itens: ItemOrcamento[] = [{ produtoId: p.id, codigo: p.codigo, descricao: p.descricao, unidade: p.unidade, quantidade: qtd, valorUnit, descontoPct: pct, total: Math.round((bruto - desconto) * 100) / 100 }];
  const estoque = pc?.estoqueFixo ?? p.estoque;
  if (estoque !== null && estoque < qtd) pend.push(`Estoque insuficiente: ${estoque} disponíveis${pc?.estoqueFixo != null ? " (estoque do agente)" : " no Omie"}`);

  let frete = 0, freteInfo: string | null = null;
  if (d.entrega !== "retirada") {
    if (semMedidas(p)) pend.push("Produto sem peso e medidas: frete não calculado");
    else {
      const origem = soDig(cfg.cepOrigem) || (await cepOrigemPadrao(o.loja));
      const c = origem && d.cep ? await cotar(origem, d.cep, volumes(p, qtd).itens.map((it) => ({ descricao: p.descricao, ...it }))).catch(() => null) : null;
      const melhor = c?.opcoes[0];
      if (melhor) {
        frete = Math.round(melhor.valor * 100) / 100;
        freteInfo = [melhor.transportadora, melhor.servico, melhor.prazoDias ? `${melhor.prazoDias} dia(s) úteis` : cfg.prazoEntrega].filter(Boolean).join(" · ");
      } else if (origem && cfg.freteSemCotacao === "combinar") {
        // Sem transportadora: frete aproximado pelo histórico de fretes (mesma cidade/UF, peso parecido). Não entra no total.
        const end = await enderecoDoCep(d.cep).catch(() => null);
        const est = await estimarFrete({ cidade: end?.cidade ?? d.cidade, uf: end?.uf, kg: (p.pesoKg ?? 0) * qtd }).catch(() => null);
        d.freteEstimado = est ? est.valor : null;
        freteInfo = est
          ? `Frete aproximado: ${brl(est.valor)} (estimativa; o vendedor confirma o valor final)`
          : "Frete a combinar com o vendedor";
        if (cfg.prazoEntrega) freteInfo += ` · Prazo: ${cfg.prazoEntrega}`;
        if (est) d.regraFrete = est.base;
      }
      else pend.push(origem ? "Nenhuma transportadora cadastrada atende esse CEP" : "CEP de origem não configurado em Fretes");
    }
  }
  const total = Math.round((bruto - desconto + frete) * 100) / 100;
  if (cfg.limiteSemAprovacao > 0 && total > cfg.limiteSemAprovacao) pend.push(`Total acima de ${brl(cfg.limiteSemAprovacao)}`);
  // Lança no Omie da loja como Orçamento de Venda (etapa 00) e passa a usar o número do Omie.
  if (cfg.lancarOmie) {
    if (!d.clienteOmie) pend.push("Cliente sem cadastro no Omie: o orçamento não foi lançado no Omie");
    else if (qtd && valorUnit) {
      try {
        d.omie = await lancarOrcamentoOmie({ ...o, loja: lojaValida(o.loja), dados: d }, { itens, frete, total, validadeDias: cfg.validadeDias, observacoes: cfg.observacoes });
        await db.update(O).set({ dados: d }).where(eq(O.id, o.id));
      } catch (e) { pend.push(`Não consegui lançar o orçamento no Omie da ${nomeLoja(o.loja)} (${e instanceof Error ? e.message : e})`); }
    }
  }
  if (cfg.modo === "aprovar") pend.push("Modo de aprovação: o vendedor confere antes de enviar");

  const marca = await marcaDa(lojaValida(o.loja));
  const lojaId = lojaValida(o.loja);
  const carteiraPdf = cli && cfg.clientes.vendedorDoCliente ? await usuarioDoVendedor(cli.vendedorEmail).catch(() => null) : null;
  const vendedorPdf = carteiraPdf ?? (extra.vendedorId ? await db.query.users.findFirst({ where: eq(schema.users.id, extra.vendedorId) }) : null);
  const [empresaPdf, clientePdf, produtosPdf] = await Promise.all([
    empresaDoPdf(lojaId),
    clienteDoPdf(lojaId, d.clienteOmie?.codigo),
    Promise.all(itens.map(async (it) => {
      const pr = await db.query.produtos.findFirst({ where: eq(schema.produtos.id, it.produtoId) });
      return produtoDoPdf(lojaId, pr?.omieId);
    })),
  ]);
  const pdf = await gerarPdf({
    numero: o.numero, numeroOmie: d.omie?.numero ?? null, data: new Date(), empresa: { nome: marca.nome, site: marca.site, ...empresaPdf },
    cliente: clientePdf, produtos: produtosPdf, vendedor: vendedorPdf?.name ?? null, geradoPor: vendedorPdf?.name ?? "Atendimento online",
    dados: d, telefone: o.chat ?? d.telefone ?? null, itens, subtotal: bruto, desconto, frete, freteInfo, total, cfg,
  });
  await mkdir(pasta(), { recursive: true });
  const arquivo = `orcamento-${numeroExibido(o.numero, d.omie?.numero)}-${o.id.slice(0, 6)}.pdf`;
  await writeFile(path.join(pasta(), arquivo), pdf);

  // O vendedor que já atende o cliente no Omie fica como responsável (se tiver usuário no hub com o mesmo e-mail).
  const carteira = cli && cfg.clientes.vendedorDoCliente ? await usuarioDoVendedor(cli.vendedorEmail) : null;
  const negociacaoId = await negociacaoDoOrcamento({ ...o, dados: d }, total, carteira?.id ?? extra.vendedorId ?? null).catch((e) => { console.error("orçamento/CRM:", e); return o.negociacaoId; });
  await db.update(O).set({ itens, subtotal: bruto, desconto, frete, freteInfo, total, pendencias: pend, pdf: arquivo, negociacaoId, status: pend.length ? "aprovacao" : o.status, updatedAt: new Date() }).where(eq(O.id, id));

  if (!pend.length) return enviarOrcamento(id, null);
  if (negociacaoId && cli && !o.negociacaoId) await registrar(negociacaoId, null, "nota", `${d.clienteNovo ? "Cadastrado agora no Omie" : "Já é cliente no Omie"}: ${cli.nome} (código ${cli.codigo})${cli.tags.length ? `, etiquetas ${cli.tags.join(", ")}` : ""}${carteira ? `. Vendedor da carteira: ${carteira.name}` : ""}.`);
  if (negociacaoId) await registrar(negociacaoId, null, "nota", `Orçamento nº ${numeroExibido(o.numero, d.omie?.numero)}${d.omie ? " (Omie)" : ""} (${brl(total)}) aguardando aprovação: ${pend.join("; ")}.${d.regraPreco ? ` Preço: ${d.regraPreco}.` : ""}${d.regraFrete ? ` Frete aproximado pelo histórico: ${d.regraFrete}.` : ""}`);
  if (o.canal === "email" && o.status === "coletando" && d.email) {
    const { responderCliente } = await import("./email");
    await responderCliente(o.id, `Obrigado${primeiroNome(d) ? `, ${primeiroNome(d)}` : ""}! Já recebi tudo. Um vendedor vai conferir os valores e o frete e te envio o orçamento em seguida por aqui.`).catch(() => {});
  } else if (o.chat && o.conexaoId && o.status === "coletando") {
    const { sendMessage } = await import("../whatsapp/service");
    await sendMessage(o.chat, `Prontinho${primeiroNome(d) ? `, ${primeiroNome(d)}` : ""}! Um vendedor vai conferir os valores e te envio o orçamento em seguida por aqui.`, "ia", { conexao: o.conexaoId });
  }
  return null;
}

/** Envia o PDF ao cliente (WhatsApp e, se tiver, e-mail) e atualiza o CRM. */
export async function enviarOrcamento(id: string, userId: string | null) {
  const o = await db.query.orcamentos.findFirst({ where: eq(O.id, id) });
  if (!o) throw new Error("Orçamento não encontrado.");
  if (!o.pdf) throw new Error("O PDF ainda não foi gerado.");
  const cfg = await cfgDo(o);
  // Com "lançar no Omie" ligado, nada sai para o cliente antes de o orçamento existir no Omie.
  if (cfg.lancarOmie && !o.dados.omie?.codigo) throw new Error("O orçamento ainda não foi lançado no Omie. Use Recalcular para lançar e veja o motivo nas pendências.");
  const pdf = await lerPdf(o.pdf);
  const num = numeroExibido(o.numero, o.dados.omie?.numero);
  const validade = new Date(Date.now() + cfg.validadeDias * 86400_000).toLocaleDateString("pt-BR");
  // Valores só no PDF: a mensagem não traz preço, desconto, frete nem total.
  const linhas = [
    `Segue seu orçamento nº ${num}${primeiroNome(o.dados) ? `, ${primeiroNome(o.dados)}` : ""}. Os produtos, os valores e o frete estão no PDF abaixo.`,
    "",
    o.dados.entrega !== "retirada" && !o.frete
      ? `O frete ${o.dados.freteEstimado ? "está como aproximado no PDF e " : ""}é confirmado pelo vendedor. Enquanto isso, me conta: o valor fica dentro do que você está precisando?`
      : `Válido até ${validade}. Para fechar o pedido ou tirar uma dúvida, é só responder aqui. 🙂`,
  ];
  const enviados: string[] = [];
  const erros: string[] = [];
  if (o.chat) {
    try {
      const { sendMessage } = await import("../whatsapp/service");
      await sendMessage(o.chat, linhas.join("\n"), "auto", { conexao: o.conexaoId });
      await sendMessage(o.chat, "", "auto", { conexao: o.conexaoId, midia: { buffer: pdf, mime: "application/pdf", nome: `Orcamento-${num}.pdf`, tipo: "documento" } });
      enviados.push("WhatsApp");
    } catch (e) { erros.push(`WhatsApp: ${e instanceof Error ? e.message : e}`); }
  }
  if (o.dados.email && o.canal === "email") {
    // Pedido que chegou por e-mail: responde na mesma conversa, pela caixa da loja.
    try {
      const { responderCliente } = await import("./email");
      const ok = await responderCliente(o.id, linhas.join("\n").replace("responder aqui", "responder este e-mail") + "\n\nO orçamento completo está no PDF em anexo.", [{ nome: `Orcamento-${num}.pdf`, conteudo: pdf, mime: "application/pdf" }]);
      if (ok) enviados.push("e-mail");
    } catch (e) { erros.push(`E-mail: ${e instanceof Error ? e.message : e}`); }
  }
  if (o.dados.email && !enviados.includes("e-mail")) {
    try {
      const marca = await marcaDa(lojaValida(o.loja));
      const texto = linhas.join("\n").replace(/\*/g, "") + `\n\n${marca.nome}`;
      const envio = {
        loja: lojaValida(o.loja), contaId: cfg.contaEmail, para: o.dados.email,
        assunto: `Orçamento nº ${num} — ${marca.nome}`, texto,
        html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;line-height:1.5">${texto.split("\n").map((l) => l ? l.replace(/&/g, "&amp;").replace(/</g, "&lt;") : "").join("<br>")}<p style="color:#666;font-size:13px">O orçamento completo está no PDF em anexo.</p></div>`,
        anexos: [{ nome: `Orcamento-${num}.pdf`, conteudo: pdf, mime: "application/pdf" }],
      };
      // Sem servidor de e-mail da loja, usa a caixa do Gmail de cotações da loja (Integrações › E-mail de cotações).
      const { enviarPeloGmail } = await import("./email");
      const peloGmail = !cfg.contaEmail && (await enviarPeloGmail(envio).catch(() => false));
      if (!peloGmail) await enviarEmailDireto(envio);
      enviados.push("e-mail");
    } catch (e) { erros.push(`E-mail: ${e instanceof Error ? e.message : e}`); }
  }
  if (!enviados.length) throw new Error(erros.join(" | ") || "Sem WhatsApp nem e-mail para enviar.");
  await db.update(O).set({ status: "enviado", enviadoEm: new Date(), decididoPor: userId, dados: { ...o.dados, followups: 0, ultimoFollowup: null }, updatedAt: new Date() }).where(eq(O.id, id));
  if (o.negociacaoId) {
    await moverParaOrcamentoEnviado(o.negociacaoId, o.total);
    await registrar(o.negociacaoId, userId, "nota", `Orçamento nº ${num} enviado por ${enviados.join(" e ")}: ${brl(o.total)}.${o.dados.regraPreco ? ` Preço: ${o.dados.regraPreco}.` : ""}${o.dados.freteEstimado ? ` Frete aproximado ${brl(o.dados.freteEstimado)} (${o.dados.regraFrete}): confirmar com o cliente.` : ""}${erros.length ? ` Falhou: ${erros.join(" | ")}` : ""}`);
  }
  return { enviados, erros };
}

/**
 * Quem emite o orçamento no PDF: a logo cadastrada da loja (Integrações › Lojas; a Asfalto Multi usa a do hub) e a razão
 * social + CNPJ da empresa no Omie da loja (DW CONSTRUCOES na Loja do Asfalto). Guarda a empresa em setting por 7 dias.
 */
async function empresaDoPdf(loja: LojaId): Promise<Omit<EmpresaPdf, "nome" | "site">> {
  const logo = (await getSetting(`loja.${loja}.logo`)) || (loja === "asfaltomulti" ? "/logo.png" : loja === "lojadoasfalto" ? "/logo-dw.png" : null);
  const chave = `omie.empresa2.${loja}`;
  type Emp = Omit<EmpresaPdf, "nome" | "site" | "logo"> & { em: number };
  let emp: Emp | null = null;
  try { emp = JSON.parse((await getSetting(chave)) ?? "null"); } catch { emp = null; }
  if (!emp || Date.now() - emp.em > 7 * 86400_000) {
    try {
      const { cfg } = await omieDaLoja(loja);
      if (cfg) {
        type R = { razao_social?: string; cnpj?: string; inscricao_estadual?: string; endereco?: string; endereco_numero?: string; complemento?: string;
          bairro?: string; cidade?: string; estado?: string; cep?: string; telefone1_ddd?: string; telefone1_numero?: string };
        const r = await call<{ empresas_cadastro?: R[] }>(cfg, "geral/empresas/", "ListarEmpresas", { pagina: 1, registros_por_pagina: 1 });
        const e = r.empresas_cadastro?.[0];
        if (e?.razao_social) {
          emp = {
            razao: e.razao_social, cnpj: e.cnpj ?? null, ie: e.inscricao_estadual ?? null,
            endereco: [e.endereco, e.endereco_numero].filter(Boolean).join(", ") + (e.complemento ? ` - ${e.complemento}` : ""),
            bairro: e.bairro ?? null, cidade: (e.cidade ?? "").replace(/\s*\([A-Z]{2}\)\s*$/, "") || null, uf: e.estado ?? null, cep: e.cep ?? null,
            telefone: [e.telefone1_ddd, e.telefone1_numero].filter(Boolean).join("") || null, em: Date.now(),
          };
          await setSetting(chave, JSON.stringify(emp));
        }
      }
    } catch (e) { console.error("orçamento/empresa Omie:", e instanceof Error ? e.message : e); }
  }
  const { em: _em, ...resto } = emp ?? { em: 0 };
  void _em;
  return { logo, ...resto };
}

/** Cadastro completo do cliente no Omie para o PDF (endereço, IE, telefone, e-mail). */
async function clienteDoPdf(loja: LojaId, codigo?: string | null): Promise<ClientePdf | null> {
  if (!codigo) return null;
  try {
    const { cfg } = await omieDaLoja(loja);
    if (!cfg) return null;
    const c = await call<{ razao_social?: string; cnpj_cpf?: string; inscricao_estadual?: string; telefone1_ddd?: string; telefone1_numero?: string; email?: string;
      endereco?: string; endereco_numero?: string; complemento?: string; bairro?: string; cidade?: string; estado?: string; cep?: string }>(cfg, "geral/clientes/", "ConsultarCliente", { codigo_cliente_omie: Number(codigo) });
    return {
      nome: c.razao_social ?? null, documento: c.cnpj_cpf ?? null, ie: c.inscricao_estadual ?? null,
      telefone: [c.telefone1_ddd, c.telefone1_numero].filter(Boolean).join("") || null, email: c.email ?? null,
      endereco: [c.endereco, c.endereco_numero].filter(Boolean).join(", ") + (c.complemento ? ` - ${c.complemento}` : "") || null,
      bairro: c.bairro ?? null, cidade: (c.cidade ?? "").replace(/\s*\([A-Z]{2}\)\s*$/, "") || null, uf: c.estado ?? null, cep: c.cep ?? null,
    };
  } catch (e) { console.error("orçamento/cliente Omie:", e instanceof Error ? e.message : e); return null; }
}

/** NCM, descrição detalhada e foto do produto no Omie (guardado 7 dias por produto). */
async function produtoDoPdf(loja: LojaId, omieId?: string | null): Promise<ProdutoPdf | null> {
  if (!omieId) return null;
  const chave = `omie.produto.${loja}.${omieId}`;
  try {
    const salvo = JSON.parse((await getSetting(chave)) ?? "null") as (ProdutoPdf & { em: number }) | null;
    if (salvo && Date.now() - salvo.em < 7 * 86400_000) return salvo;
    const { cfg } = await omieDaLoja(loja);
    if (!cfg) return null;
    const p = await call<{ codigo?: string; ncm?: string; descr_detalhada?: string; imagens?: { url_imagem?: string }[] }>(cfg, "geral/produtos/", "ConsultarProduto", { codigo_produto: Number(omieId) });
    const r = { codigo: p.codigo ?? null, ncm: p.ncm ?? null, detalhe: p.descr_detalhada?.trim() || null, imagem: p.imagens?.find((i) => i.url_imagem?.startsWith("https://"))?.url_imagem ?? null, em: Date.now() };
    await setSetting(chave, JSON.stringify(r));
    return r;
  } catch (e) { console.error("orçamento/produto Omie:", e instanceof Error ? e.message : e); return null; }
}

/* ───────────────────────── CRM ───────────────────────── */

async function negociacaoDoOrcamento(o: typeof schema.orcamentos.$inferSelect, total: number, vendedorId: string | null) {
  const d = o.dados;
  const tel = soDig(o.chat ?? d.telefone).replace(/^55(?=\d{10,11}$)/, "");
  let nid = o.negociacaoId ?? (tel ? (await negociacoesDoTelefone(tel))[0]?.id : null) ?? null;
  if (!nid) {
    const [funil] = await garantirFunil();
    const etapa = await db.query.crmEtapas.findFirst({ where: eq(schema.crmEtapas.funilId, funil.id), orderBy: asc(schema.crmEtapas.ordem) });
    if (!etapa) return null;
    const [{ m }] = await db.select({ m: sql<number>`coalesce(max(${N.ordem}), 0)` }).from(N).where(eq(N.etapaId, etapa.id));
    const [n] = await db.insert(N).values({
      funilId: funil.id, etapaId: etapa.id, titulo: `${d.nome || tel || "Cliente"} — Orçamento`, loja: o.loja, contato: d.contato ?? d.nome ?? null,
      telefone: tel || null, documento: d.documento ?? null, email: d.email ?? null, fonte: o.canal === "email" ? "Outro" : "WhatsApp",
      valor: total, ordem: Number(m) + 1, responsavelId: vendedorId,
    }).returning({ id: N.id });
    nid = n.id;
    await registrar(nid, null, "criada", `Negociação criada pelo agente de orçamento (orçamento nº ${numeroFormatado(o.numero)}).`);
  } else {
    await db.update(N).set({
      valor: total, updatedAt: new Date(),
      ...(vendedorId ? { responsavelId: sql`coalesce(${N.responsavelId}, ${vendedorId})` } : {}),
      ...(d.documento ? { documento: sql`coalesce(${N.documento}, ${d.documento})` } : {}),
      ...(d.email ? { email: sql`coalesce(${N.email}, ${d.email})` } : {}),
      ...(d.contato || d.nome ? { contato: sql`coalesce(${N.contato}, ${d.contato ?? d.nome})` } : {}),
    }).where(eq(N.id, nid));
  }
  return nid;
}

/**
 * Durante a conversa do agente: mantém a negociação do funil em dia (quem é, empresa, documento, e-mail, o que quer)
 * e tira do "Sem contato" para a etapa seguinte. Cria a negociação se ainda não existir.
 */
async function sincronizarLead(o: typeof schema.orcamentos.$inferSelect, produto: string | null) {
  const d = o.dados;
  const tel = soDig(o.chat ?? d.telefone).replace(/^55(?=\d{10,11}$)/, "");
  let nid = o.negociacaoId ?? (tel ? (await negociacoesDoTelefone(tel))[0]?.id : null) ?? null;
  if (!nid) {
    nid = await negociacaoDoOrcamento(o, 0, null);
    if (!nid) return;
  }
  const n = await db.query.crmNegociacoes.findFirst({ where: eq(N.id, nid) });
  if (!n) return;
  const empresa = ehEmpresa(d) ? d.nome ?? null : null;
  const pessoa = d.contato || (!ehEmpresa(d) ? d.nome : null) || null;
  const interesse = produto ? `${d.quantidade ? `${d.quantidade} × ` : d.areaM2 ? `${d.areaM2} m² · ` : ""}${produto}` : null;
  const automatico = n.titulo === d.tituloLead || / — (WhatsApp|Orçamento)$/.test(n.titulo);
  const titulo = automatico && (interesse || empresa || pessoa) ? `${empresa || pessoa || n.contato || tel} — ${interesse ?? "WhatsApp"}`.slice(0, 120) : null;
  await db.update(N).set({
    updatedAt: new Date(), loja: n.loja ?? o.loja,
    ...(pessoa ? { contato: pessoa } : {}),
    ...(empresa ? { empresa: sql`coalesce(${N.empresa}, ${empresa})` } : {}),
    ...(d.documento ? { documento: sql`coalesce(${N.documento}, ${d.documento})` } : {}),
    ...(d.email ? { email: sql`coalesce(${N.email}, ${d.email})` } : {}),
    ...(titulo ? { titulo } : {}),
  }).where(eq(N.id, nid));
  if (titulo) d.tituloLead = titulo;
  // Primeira etapa ("Sem contato") → a seguinte ("Contato feito"): o agente já está conversando.
  const etapas = await db.query.crmEtapas.findMany({ where: eq(schema.crmEtapas.funilId, n.funilId), orderBy: asc(schema.crmEtapas.ordem) });
  if (etapas.length > 1 && etapas[0].id === n.etapaId) {
    const [{ m }] = await db.select({ m: sql<number>`coalesce(max(${N.ordem}), 0)` }).from(N).where(eq(N.etapaId, etapas[1].id));
    await db.update(N).set({ etapaId: etapas[1].id, ordem: Number(m) + 1 }).where(eq(N.id, nid));
    await registrar(nid, null, "nota", `O agente de orçamento começou a atender${interesse ? ` (${interesse})` : ""}. Movido para "${etapas[1].nome}".`);
  }
  if (!o.negociacaoId) await db.update(O).set({ negociacaoId: nid }).where(eq(O.id, o.id));
}

async function moverParaOrcamentoEnviado(nid: string, total: number) {
  const n = await db.query.crmNegociacoes.findFirst({ where: eq(N.id, nid) });
  if (!n) return;
  const etapa = await db.query.crmEtapas.findFirst({ where: and(eq(schema.crmEtapas.funilId, n.funilId), ilike(schema.crmEtapas.nome, "%or_amento%envi%")) });
  if (!etapa || etapa.id === n.etapaId) { await db.update(N).set({ valor: total, updatedAt: new Date() }).where(eq(N.id, nid)); return; }
  const [{ m }] = await db.select({ m: sql<number>`coalesce(max(${N.ordem}), 0)` }).from(N).where(eq(N.etapaId, etapa.id));
  await db.update(N).set({ etapaId: etapa.id, ordem: Number(m) + 1, valor: total, updatedAt: new Date() }).where(eq(N.id, nid));
}

/* ───────────────────────── Tela ───────────────────────── */

export async function listarOrcamentos(status?: string) {
  return db.query.orcamentos.findMany({
    where: status ? eq(O.status, status) : sql`(${O.status} <> 'coletando' or ${O.updatedAt} > now() - interval '2 days')`,
    orderBy: desc(O.createdAt), limit: 100,
  });
}

export async function descartarOrcamento(id: string, userId: string) {
  await db.update(O).set({ status: "descartado", decididoPor: userId, updatedAt: new Date() }).where(eq(O.id, id));
}

export async function marcarResultado(id: string, status: "aceito" | "recusado", userId: string) {
  await db.update(O).set({ status, decididoPor: userId, updatedAt: new Date() }).where(eq(O.id, id));
}

/* ───────────────────────── Acompanhamento (follow-up) ───────────────────────── */

const TEXTOS_FOLLOWUP = [
  (nome: string, num: string) => `Oi${nome ? `, ${nome}` : ""}! Conseguiu ver o orçamento nº ${num}? Ficou alguma dúvida? Estou por aqui para ajudar. 🙂`,
  (nome: string, num: string) => `${nome ? `${nome}, p` : "P"}assando para saber se o orçamento nº ${num} ficou claro. Se quiser, ajusto a quantidade, a entrega ou o frete.`,
  (nome: string, num: string, validade: string) => `Oi${nome ? `, ${nome}` : ""}! Só lembrando que o orçamento nº ${num} vale até ${validade}. Para fechar o pedido ou tirar uma dúvida, é só responder aqui.`,
];

/**
 * Roda a cada minuto (worker de e-mail): orçamento enviado pelo WhatsApp sem resposta do cliente recebe uma mensagem
 * a cada N horas, até o máximo configurado. Só das 8h às 20h; para quando o cliente responde, quando uma pessoa
 * assume a conversa (IA pausada), quando ele pediu SAIR ou quando o orçamento sai de "enviado".
 */
export async function acompanharOrcamentos() {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }));
  if ((h < 8 || h >= 20) && !process.env.ORCAMENTO_FOLLOWUP_QUALQUER_HORA) return; // a variável é só para testes
  const M = schema.waMessages;
  for (const cfg of await configsOrcamento()) {
    const f = cfg.followup;
    if (!f.ligado || f.max < 1) continue;
    const lista = await db.query.orcamentos.findMany({
      where: and(eq(O.loja, cfg.loja), eq(O.status, "enviado"), sql`${O.chat} is not null and ${O.conexaoId} is not null`, gt(O.enviadoEm, new Date(Date.now() - 7 * 86400_000))),
      limit: 200,
    });
    for (const o of lista) {
      const feitos = o.dados.followups ?? 0;
      const base = new Date(o.dados.ultimoFollowup ?? o.enviadoEm ?? o.updatedAt);
      if (feitos >= f.max || Date.now() - base.getTime() < Math.max(0.25, f.horas) * 3600_000) continue;
      const chat = await db.query.waChats.findFirst({ where: and(eq(schema.waChats.conexaoId, o.conexaoId!), eq(schema.waChats.chat, o.chat!)) });
      if (!chat || chat.optout || chat.aiPaused) continue;
      const respondeu = await db.query.waMessages.findFirst({ where: and(eq(M.conexaoId, o.conexaoId!), eq(M.chat, o.chat!), eq(M.fromMe, false), gt(M.createdAt, o.enviadoEm ?? o.updatedAt)) });
      if (respondeu) continue;
      const num = numeroExibido(o.numero, o.dados.omie?.numero);
      const validade = new Date((o.enviadoEm ?? o.updatedAt).getTime() + cfg.validadeDias * 86400_000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
      const texto = TEXTOS_FOLLOWUP[Math.min(feitos, TEXTOS_FOLLOWUP.length - 1)](primeiroNome(o.dados), num, validade);
      // Marca antes de enviar: se o envio travar, não repete a mesma mensagem no minuto seguinte.
      await db.update(O).set({ dados: { ...o.dados, followups: feitos + 1, ultimoFollowup: new Date().toISOString() } }).where(eq(O.id, o.id));
      try {
        const { sendMessage } = await import("../whatsapp/service");
        await sendMessage(o.chat!, texto, "auto", { conexao: o.conexaoId });
        if (o.negociacaoId) await registrar(o.negociacaoId, null, "nota", `Acompanhamento ${feitos + 1} de ${f.max} do orçamento nº ${num} enviado no WhatsApp.`);
      } catch (e) { console.error("orçamento/follow-up:", e instanceof Error ? e.message : e); }
    }
  }
}
