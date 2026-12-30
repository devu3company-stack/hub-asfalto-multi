import { boolean, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

export const roleEnum = pgEnum("role", ["ADMIN", "FINANCEIRO", "COMERCIAL", "ATENDIMENTO", "LOGISTICA", "MARKETING", "COMPRAS"]);

const id = () => text("id").primaryKey().$defaultFn(() => createId());

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("ATENDIMENTO"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const auditLogs = pgTable("audit_logs", {
  id: id(),
  userId: text("user_id").references(() => users.id),
  action: text("action").notNull(),
  details: text("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("audit_logs_created_at_idx").on(t.createdAt)]);

/** Credenciais de cada API, guardadas criptografadas (AES-256-GCM). */
export const integrations = pgTable("integrations", {
  id: id(),
  provider: text("provider").notNull().unique(), // omie | shopify | googleads | zappro
  config: text("config").notNull(), // JSON criptografado
  enabled: boolean("enabled").notNull().default(true),
  status: text("status").notNull().default("nao_testado"), // ok | erro | nao_testado
  lastError: text("last_error"),
  lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

/** Eventos recebidos por webhook (ZapPro, Shopify), para processamento. */
export const webhookEvents = pgTable("webhook_events", {
  id: id(),
  provider: text("provider").notNull(),
  payload: jsonb("payload").notNull(),
  processed: boolean("processed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("webhook_events_provider_processed_idx").on(t.provider, t.processed)]);

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  user: one(users, { fields: [auditLogs.userId], references: [users.id] }),
}));

/** Transportadoras com tabela de frete própria (motor de cálculo do hub). */
export const transportadoras = pgTable("transportadoras", {
  id: id(),
  nome: text("nome").notNull(),
  cnpj: text("cnpj"),
  fatorCubagem: doublePrecision("fator_cubagem").notNull().default(300), // kg por m³
  prazoExtra: integer("prazo_extra").notNull().default(0), // dias somados a todas as rotas (ex.: coleta)
  ativo: boolean("ativo").notNull().default(true),
  observacao: text("observacao"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Uma linha da tabela de frete: faixa de CEP de destino com preços por faixa de peso e taxas. */
export const freteRotas = pgTable("frete_rotas", {
  id: id(),
  transportadoraId: text("transportadora_id").notNull().references(() => transportadoras.id, { onDelete: "cascade" }),
  nome: text("nome").notNull(),
  cepInicio: text("cep_inicio").notNull(),
  cepFim: text("cep_fim").notNull(),
  prazoDias: integer("prazo_dias").notNull(),
  faixas: jsonb("faixas").notNull(), // [{ ateKg, valor }] em ordem crescente
  excedenteKg: doublePrecision("excedente_kg").notNull().default(0), // R$ por kg acima da última faixa
  freteMinimo: doublePrecision("frete_minimo").notNull().default(0),
  adValoremPct: doublePrecision("ad_valorem_pct").notNull().default(0), // frete-valor, % da NF
  grisPct: doublePrecision("gris_pct").notNull().default(0),
  grisMin: doublePrecision("gris_min").notNull().default(0),
  pedagioPor100kg: doublePrecision("pedagio_por_100kg").notNull().default(0),
  taxaDespacho: doublePrecision("taxa_despacho").notNull().default(0), // TAS / despacho, por embarque
  outrasTaxas: doublePrecision("outras_taxas").notNull().default(0), // TDE, TRT etc., por embarque
  icmsPct: doublePrecision("icms_pct").notNull().default(0), // calculado "por dentro"
  ativo: boolean("ativo").notNull().default(true),
}, (t) => [index("frete_rotas_cep_idx").on(t.cepInicio, t.cepFim), index("frete_rotas_transp_idx").on(t.transportadoraId)]);

export const transportadorasRelations = relations(transportadoras, ({ many }) => ({ rotas: many(freteRotas) }));
export const freteRotasRelations = relations(freteRotas, ({ one }) => ({
  transportadora: one(transportadoras, { fields: [freteRotas.transportadoraId], references: [transportadoras.id] }),
}));

/** Cotações de frete feitas no hub (itens e opções retornadas ficam em JSON). */
/** Produtos com dados de envio. Vêm do Omie (peso bruto e medidas) e podem ter paletização definida no hub. */
export const produtos = pgTable("produtos", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"), // lojas.ts
  omieId: text("omie_id"), // codigo_produto do Omie
  shopifyVariantId: text("shopify_variant_id"), // variante da Shopify (Loja do Asfalto)
  shopifyInventoryItemId: text("shopify_inventory_item_id"),
  estoque: doublePrecision("estoque"), // saldo no Omie (null = não consultado)
  estoqueMinimo: doublePrecision("estoque_minimo").notNull().default(0),
  estoqueEm: timestamp("estoque_em", { withTimezone: true }),
  codigo: text("codigo"), // código/SKU exibido no Omie
  descricao: text("descricao").notNull(),
  unidade: text("unidade"),
  pesoKg: doublePrecision("peso_kg").notNull().default(0), // peso bruto por unidade
  alturaCm: doublePrecision("altura_cm").notNull().default(0),
  larguraCm: doublePrecision("largura_cm").notNull().default(0),
  comprimentoCm: doublePrecision("comprimento_cm").notNull().default(0),
  valorUnit: doublePrecision("valor_unit").notNull().default(0),
  medidasNoHub: boolean("medidas_no_hub").notNull().default(false), // true = peso/medidas editados no hub; a sincronização não sobrescreve
  paleteQtd: integer("palete_qtd").notNull().default(0), // unidades por palete (0 = não paletiza)
  paletePesoKg: doublePrecision("palete_peso_kg").notNull().default(0), // peso do palete cheio (0 = calcula)
  paleteAlturaCm: doublePrecision("palete_altura_cm").notNull().default(0),
  paleteLarguraCm: doublePrecision("palete_largura_cm").notNull().default(0),
  paleteComprimentoCm: doublePrecision("palete_comprimento_cm").notNull().default(0),
  ativo: boolean("ativo").notNull().default(true),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("produtos_desc_idx").on(t.descricao),
  uniqueIndex("produtos_loja_omie_uq").on(t.loja, t.omieId),
  uniqueIndex("produtos_loja_shopify_uq").on(t.loja, t.shopifyVariantId),
]);

export const freteCotacoes = pgTable("frete_cotacoes", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"),
  userId: text("user_id").references(() => users.id),
  cliente: text("cliente"),
  cepOrigem: text("cep_origem").notNull(),
  cepDestino: text("cep_destino").notNull(),
  valorMercadoria: text("valor_mercadoria").notNull(),
  pesoTotal: text("peso_total").notNull(),
  itens: jsonb("itens").notNull(),
  opcoes: jsonb("opcoes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("frete_cotacoes_created_at_idx").on(t.createdAt)]);

export const freteCotacoesRelations = relations(freteCotacoes, ({ one }) => ({
  user: one(users, { fields: [freteCotacoes.userId], references: [users.id] }),
}));

/** Configurações simples do sistema (canal de envio do WhatsApp, IA ligada, instruções da IA...). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

/** Uma conversa do WhatsApp (um contato). `chat` = número só com dígitos (ou o identificador do WhatsApp). */
/** Cada número de WhatsApp conectado. "principal" é o número que já existia; os dos usuários são "u_<id>". */
export const waConexoes = pgTable("wa_conexoes", {
  id: text("id").primaryKey(),
  nome: text("nome").notNull(),
  tipo: text("tipo").notNull().default("qr"), // qr | oficial
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  iaLigada: boolean("ia_ligada").notNull().default(false), // IA e automações respondem neste número
  numero: text("numero"),
  phoneNumberId: text("phone_number_id"), // API oficial: ID do número na Meta
  tokenCripto: text("token_cripto"), // API oficial: token próprio deste número (opcional, criptografado)
  wabaId: text("waba_id"), // API oficial: conta do WhatsApp Business, se for diferente da de Integrações (modelos de mensagem)
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const waChats = pgTable("wa_chats", {
  conexaoId: text("conexao_id").notNull().default("principal"),
  chat: text("chat").notNull(),
  name: text("name"),
  channel: text("channel").notNull().default("qr"), // qr | oficial — por onde chegou a última mensagem
  aiPaused: boolean("ai_paused").notNull().default(false),
  optout: boolean("optout").notNull().default(false), // pediu para não receber mensagens de marketing (respondeu SAIR)
  status: text("status").notNull().default("aberto"), // aberto | finalizado
  foraEnviadoEm: timestamp("fora_enviado_em", { withTimezone: true }), // último aviso de fora do expediente
  npsEtapa: text("nps_etapa"), // nota | comentario (esperando resposta da pesquisa)
  npsId: text("nps_id"),
  lastText: text("last_text"),
  lastAt: timestamp("last_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.conexaoId, t.chat] }), index("wa_chats_last_at_idx").on(t.lastAt)]);

export const waMessages = pgTable("wa_messages", {
  id: text("id").primaryKey().$defaultFn(() => createId()), // id do WhatsApp quando houver
  conexaoId: text("conexao_id").notNull().default("principal"),
  chat: text("chat").notNull(),
  channel: text("channel").notNull(), // qr | oficial
  fromMe: boolean("from_me").notNull(),
  sentBy: text("sent_by").notNull(), // cliente | ia | humano
  userId: text("user_id"),
  text: text("text").notNull(),
  midia: text("midia"), // nome do arquivo em data/whatsapp
  midiaTipo: text("midia_tipo"), // imagem | audio | video | documento | figurinha
  midiaMime: text("midia_mime"),
  midiaNome: text("midia_nome"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("wa_messages_chat_idx").on(t.conexaoId, t.chat, t.createdAt)]);

/* ------------------------------- E-mail marketing ------------------------------- */

/** Contatos de e-mail (Shopify, Omie, WhatsApp, planilha, formulário). Um por e-mail. */
export const contatos = pgTable("contatos", {
  id: id(),
  email: text("email").notNull().unique(), // sempre minúsculo
  nome: text("nome"),
  telefone: text("telefone"),
  cidade: text("cidade"),
  uf: text("uf"),
  lojas: text("lojas").array().notNull().default([]), // lojas com que o contato tem relação
  origens: text("origens").array().notNull().default([]), // shopify | omie | whatsapp | planilha | formulario | manual
  tags: text("tags").array().notNull().default([]),
  consentimento: text("consentimento"), // como o contato aceitou receber (ex.: "formulário do site", "aceitou marketing na Shopify")
  descadastradoEm: timestamp("descadastrado_em", { withTimezone: true }),
  bounce: boolean("bounce").notNull().default(false), // e-mail inválido: não envia mais
  shopifyId: text("shopify_id"),
  omieId: text("omie_id"),
  totalPedidos: integer("total_pedidos").notNull().default(0),
  totalGasto: doublePrecision("total_gasto").notNull().default(0),
  ultimaCompraEm: timestamp("ultima_compra_em", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("contatos_ultima_compra_idx").on(t.ultimaCompraEm)]);

/** Contas de e-mail (SMTP) que podem enviar: cada campanha ou automação escolhe uma. */
export const emailContas = pgTable("email_contas", {
  id: id(),
  nome: text("nome").notNull(), // rótulo interno (ex.: "Vendas — Rodrigo")
  email: text("email").notNull(),
  config: text("config").notNull(), // SMTP criptografado
  ativo: boolean("ativo").notNull().default(true),
  status: text("status").notNull().default("nao_testado"), // nao_testado | ok | erro
  erro: text("erro"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Campanha manual (um e-mail para um segmento). */
export const emailCampanhas = pgTable("email_campanhas", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"),
  contaId: text("conta_id").references(() => emailContas.id, { onDelete: "set null" }),
  nome: text("nome").notNull(),
  assunto: text("assunto").notNull(),
  conteudo: jsonb("conteudo").notNull(), // EmailConteudo
  segmento: jsonb("segmento").notNull(), // Segmento
  status: text("status").notNull().default("rascunho"), // rascunho | agendada | enviando | enviada | cancelada
  agendadaPara: timestamp("agendada_para", { withTimezone: true }),
  totalDestinatarios: integer("total_destinatarios").notNull().default(0),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  enviadaEm: timestamp("enviada_em", { withTimezone: true }),
});

/** Configuração das automações (carrinho, pós-compra, reativação). */
export const emailAutomacoes = pgTable("email_automacoes", {
  chave: text("chave").primaryKey(), // carrinho@loja | poscompra@loja | reativacao@loja
  ativo: boolean("ativo").notNull().default(false),
  config: jsonb("config").notNull(), // passos e prazos
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Cada e-mail a enviar/enviado. Também é a fila. */
export const emailEnvios = pgTable("email_envios", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"), // define o servidor de envio (SMTP) usado quando não há conta
  contaId: text("conta_id").references(() => emailContas.id, { onDelete: "set null" }), // conta de e-mail escolhida
  remetenteNome: text("remetente_nome"), // nome que aparece como remetente (ex.: "Rodrigo | Asfalto Multi")
  contatoId: text("contato_id").notNull().references(() => contatos.id, { onDelete: "cascade" }),
  campanhaId: text("campanha_id").references(() => emailCampanhas.id, { onDelete: "cascade" }),
  automacao: text("automacao"), // chave da automação + passo (ex.: "carrinho:0")
  referencia: text("referencia"), // id do checkout/pedido que gerou (evita duplicar)
  assunto: text("assunto").notNull(),
  html: text("html").notNull(),
  status: text("status").notNull().default("fila"), // fila | enviado | erro | cancelado
  agendadoPara: timestamp("agendado_para", { withTimezone: true }).notNull().defaultNow(),
  tentativas: integer("tentativas").notNull().default(0),
  erro: text("erro"),
  enviadoEm: timestamp("enviado_em", { withTimezone: true }),
  abertoEm: timestamp("aberto_em", { withTimezone: true }),
  clicadoEm: timestamp("clicado_em", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("email_envios_fila_idx").on(t.status, t.agendadoPara),
  index("email_envios_campanha_idx").on(t.campanhaId),
  index("email_envios_contato_idx").on(t.contatoId),
]);

/** Checkouts da Shopify, para o carrinho abandonado. */
export const carrinhos = pgTable("carrinhos", {
  id: text("id").primaryKey(), // token do checkout na Shopify
  loja: text("loja").notNull().default("lojadoasfalto"),
  email: text("email"),
  nome: text("nome"),
  telefone: text("telefone"),
  url: text("url"),
  valor: doublePrecision("valor").notNull().default(0),
  itens: jsonb("itens").notNull().default([]),
  recuperado: boolean("recuperado").notNull().default(false),
  automacaoIniciada: boolean("automacao_iniciada").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailEnviosRelations = relations(emailEnvios, ({ one }) => ({
  contato: one(contatos, { fields: [emailEnvios.contatoId], references: [contatos.id] }),
  campanha: one(emailCampanhas, { fields: [emailEnvios.campanhaId], references: [emailCampanhas.id] }),
}));

/* ------------------------------ Fase 2: pedidos ------------------------------ */

/** Pedidos da Shopify e a situação do envio para o Omie. */
export const pedidos = pgTable("pedidos", {
  id: id(),
  loja: text("loja").notNull(),
  shopifyId: text("shopify_id").notNull(),
  numero: text("numero").notNull(), // #1001
  cliente: text("cliente"),
  email: text("email"),
  documento: text("documento"), // CPF/CNPJ
  total: doublePrecision("total").notNull().default(0),
  pagamento: text("pagamento"), // financial_status da Shopify
  status: text("status").notNull().default("pendente"), // pendente | enviado | erro | ignorado
  omieDestino: text("omie_destino"), // loja cujo Omie recebe
  omiePedido: text("omie_pedido"), // codigo_pedido no Omie
  omieNumero: text("omie_numero"),
  erro: text("erro"),
  tentativas: integer("tentativas").notNull().default(0),
  payload: jsonb("payload").notNull(),
  criadoNaLoja: timestamp("criado_na_loja", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("pedidos_loja_shopify_uq").on(t.loja, t.shopifyId), index("pedidos_status_idx").on(t.status)]);

/* ------------------------------ Fase 4: manuais ------------------------------ */

export const manuais = pgTable("manuais", {
  id: id(),
  titulo: text("titulo").notNull(),
  loja: text("loja"), // null = vale para as duas
  produtoId: text("produto_id").references(() => produtos.id, { onDelete: "set null" }),
  arquivo: text("arquivo").notNull(), // nome do arquivo salvo no volume
  nomeOriginal: text("nome_original").notNull(),
  tamanho: integer("tamanho").notNull(),
  paginas: integer("paginas").notNull().default(0),
  usarNaIA: boolean("usar_na_ia").notNull().default(true),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Texto do manual por página, para a busca e para a IA. */
export const manualTrechos = pgTable("manual_trechos", {
  id: id(),
  manualId: text("manual_id").notNull().references(() => manuais.id, { onDelete: "cascade" }),
  pagina: integer("pagina").notNull(),
  texto: text("texto").notNull(),
}, (t) => [index("manual_trechos_manual_idx").on(t.manualId)]);

export const manuaisRelations = relations(manuais, ({ one, many }) => ({
  produto: one(produtos, { fields: [manuais.produtoId], references: [produtos.id] }),
  trechos: many(manualTrechos),
}));

/* ------------------------------ CRM (funil de vendas) ------------------------------ */

export const crmFunis = pgTable("crm_funis", {
  id: id(),
  nome: text("nome").notNull(),
  ordem: integer("ordem").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const crmEtapas = pgTable("crm_etapas", {
  id: id(),
  funilId: text("funil_id").notNull().references(() => crmFunis.id, { onDelete: "cascade" }),
  nome: text("nome").notNull(),
  ordem: integer("ordem").notNull().default(0),
}, (t) => [index("crm_etapas_funil_idx").on(t.funilId)]);

export const crmNegociacoes = pgTable("crm_negociacoes", {
  id: id(),
  funilId: text("funil_id").notNull().references(() => crmFunis.id, { onDelete: "cascade" }),
  etapaId: text("etapa_id").notNull().references(() => crmEtapas.id, { onDelete: "restrict" }),
  titulo: text("titulo").notNull(),
  loja: text("loja").notNull().default("asfaltomulti"),
  contato: text("contato"),
  empresa: text("empresa"),
  telefone: text("telefone"), // só dígitos; liga com a conversa do WhatsApp
  documento: text("documento"), // CPF/CNPJ só dígitos
  email: text("email"),
  valor: doublePrecision("valor").notNull().default(0),
  qualificacao: integer("qualificacao").notNull().default(0), // 0 a 5 estrelas
  fonte: text("fonte"),
  previsaoFechamento: timestamp("previsao_fechamento", { withTimezone: true }),
  responsavelId: text("responsavel_id").references(() => users.id, { onDelete: "set null" }),
  status: text("status").notNull().default("andamento"), // andamento | ganha | perdida
  motivoPerda: text("motivo_perda"),
  cotacaoId: text("cotacao_id"),
  pedidoId: text("pedido_id"),
  ordem: doublePrecision("ordem").notNull().default(0), // posição dentro da etapa
  fechadaEm: timestamp("fechada_em", { withTimezone: true }),
  externoId: text("externo_id"), // id no sistema de origem (ex.: "rd:<id>" do RD Station CRM) para não duplicar na importação
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("crm_neg_funil_idx").on(t.funilId, t.status), index("crm_neg_tel_idx").on(t.telefone), uniqueIndex("crm_neg_externo_idx").on(t.externoId)]);

export const crmTarefas = pgTable("crm_tarefas", {
  id: id(),
  negociacaoId: text("negociacao_id").notNull().references(() => crmNegociacoes.id, { onDelete: "cascade" }),
  tipo: text("tipo").notNull().default("tarefa"), // ligacao | whatsapp | email | reuniao | visita | tarefa
  descricao: text("descricao").notNull(),
  quando: timestamp("quando", { withTimezone: true }).notNull(),
  responsavelId: text("responsavel_id").references(() => users.id, { onDelete: "set null" }),
  concluida: boolean("concluida").notNull().default(false),
  concluidaEm: timestamp("concluida_em", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("crm_tarefas_neg_idx").on(t.negociacaoId), index("crm_tarefas_quando_idx").on(t.concluida, t.quando)]);

export const crmHistorico = pgTable("crm_historico", {
  id: id(),
  negociacaoId: text("negociacao_id").notNull().references(() => crmNegociacoes.id, { onDelete: "cascade" }),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  tipo: text("tipo").notNull(), // nota | etapa | status | criada | tarefa | edicao
  texto: text("texto").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("crm_hist_neg_idx").on(t.negociacaoId)]);

export const crmNegociacoesRelations = relations(crmNegociacoes, ({ one, many }) => ({
  etapa: one(crmEtapas, { fields: [crmNegociacoes.etapaId], references: [crmEtapas.id] }),
  responsavel: one(users, { fields: [crmNegociacoes.responsavelId], references: [users.id] }),
  tarefas: many(crmTarefas),
  historico: many(crmHistorico),
}));
export const crmTarefasRelations = relations(crmTarefas, ({ one }) => ({
  negociacao: one(crmNegociacoes, { fields: [crmTarefas.negociacaoId], references: [crmNegociacoes.id] }),
  responsavel: one(users, { fields: [crmTarefas.responsavelId], references: [users.id] }),
}));
export const crmHistoricoRelations = relations(crmHistorico, ({ one }) => ({
  negociacao: one(crmNegociacoes, { fields: [crmHistorico.negociacaoId], references: [crmNegociacoes.id] }),
  user: one(users, { fields: [crmHistorico.userId], references: [users.id] }),
}));
export const crmEtapasRelations = relations(crmEtapas, ({ one }) => ({ funil: one(crmFunis, { fields: [crmEtapas.funilId], references: [crmFunis.id] }) }));

// ───────── Histórico de fretes (base da análise, veio da planilha "Histórico de Preços Fretes") ─────────

export const freteHistorico = pgTable("frete_historico", {
  id: id(),
  data: timestamp("data", { withTimezone: true }).notNull(),
  cidade: text("cidade"),
  uf: text("uf"),
  produto: text("produto"),
  qtd: doublePrecision("qtd"),
  kg: doublePrecision("kg").notNull(),
  distanciaKm: doublePrecision("distancia_km").notNull(),
  veiculo: text("veiculo").notNull(),
  orcamento: doublePrecision("orcamento").notNull(), // valor que o freteiro pediu
  custo: doublePrecision("custo").notNull(), // valor pago no fim
  origem: text("origem").notNull().default("planilha"), // planilha | entrega | manual
  entregaId: text("entrega_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("frete_hist_veiculo_idx").on(t.veiculo)]);

// ───────── Entregadores externos e fretes publicados para eles ─────────

export const entregadores = pgTable("entregadores", {
  id: id(),
  nome: text("nome").notNull(),
  telefone: text("telefone").notNull().unique(), // só dígitos, com 55
  documento: text("documento"),
  placa: text("placa"),
  veiculos: text("veiculos").array().notNull().default([]), // vazio = recebe todos
  ativo: boolean("ativo").notNull().default(true),
  pinHash: text("pin_hash").notNull(),
  ultimoAcesso: timestamp("ultimo_acesso", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const entregas = pgTable("entregas", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"),
  origem: text("origem").notNull().default("Mogi Mirim-SP"),
  destino: text("destino").notNull(), // cidade
  uf: text("uf"),
  endereco: text("endereco"),
  cliente: text("cliente"),
  contatoCliente: text("contato_cliente"),
  telefoneCliente: text("telefone_cliente"), // WhatsApp do cliente para os avisos da entrega
  produto: text("produto"),
  qtd: doublePrecision("qtd"),
  kg: doublePrecision("kg").notNull().default(0),
  distanciaKm: doublePrecision("distancia_km").notNull().default(0),
  veiculo: text("veiculo"),
  valor: doublePrecision("valor").notNull(), // pago ao entregador
  descarga: text("descarga").notNull().default("destinatario"), // destinatario | motorista | ajudante
  ajudantes: integer("ajudantes").notNull().default(0),
  valorDescarga: doublePrecision("valor_descarga").notNull().default(0), // adicional de descarga pago ao entregador
  coletaEm: timestamp("coleta_em", { withTimezone: true }),
  observacao: text("observacao"),
  status: text("status").notNull().default("publicado"), // publicado | aceito | coletado | entregue | cancelado
  entregadorId: text("entregador_id").references(() => entregadores.id, { onDelete: "set null" }),
  aceitoEm: timestamp("aceito_em", { withTimezone: true }),
  coletadoEm: timestamp("coletado_em", { withTimezone: true }),
  entregueEm: timestamp("entregue_em", { withTimezone: true }),
  canhoto: text("canhoto"), // arquivo em data/entregas
  recebedor: text("recebedor"),
  entregaLat: doublePrecision("entrega_lat"),
  entregaLng: doublePrecision("entrega_lng"),
  entregaPrecisao: doublePrecision("entrega_precisao"),
  avisados: integer("avisados").notNull().default(0),
  criadoPor: text("criado_por").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("entregas_status_idx").on(t.status)]);

export const entregasRelations = relations(entregas, ({ one }) => ({
  entregador: one(entregadores, { fields: [entregas.entregadorId], references: [entregadores.id] }),
  autor: one(users, { fields: [entregas.criadoPor], references: [users.id] }),
}));

// ───────── Automações (regras "Quando → Então"; o editor visual usa a mesma estrutura) ─────────

export const automacoes = pgTable("automacoes", {
  id: id(),
  nome: text("nome").notNull(),
  grupo: text("grupo").notNull().default("geral"), // followup | duvidas | frete | remarketing | geral
  ativa: boolean("ativa").notNull().default(false),
  gatilho: text("gatilho").notNull(),
  gatilhoConfig: jsonb("gatilho_config").$type<Record<string, unknown>>().notNull().default({}),
  passos: jsonb("passos").$type<{ id: string; tipo: string; config: Record<string, unknown> }[]>().notNull().default([]),
  modelo: text("modelo"),
  /** Por onde e como a automação fala: número do WhatsApp, conta de e-mail, como chama o cliente e como se identifica. */
  envio: jsonb("envio").$type<EnvioAutomacao>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type EnvioAutomacao = {
  conexao?: string; // número do WhatsApp que recebe e envia ("" = automático)
  emailConta?: string; // conta de e-mail que envia ("" = a da loja)
  cliente?: "primeiro" | "completo" | "fixo"; // como chamar o cliente
  clienteFixo?: string;
  semNome?: string; // quando não sabe o nome
  assinatura?: "" | "vendedor" | "dono" | "fixo"; // como se identificar
  assinaturaFixa?: string;
};

export const automacaoExecucoes = pgTable("automacao_execucoes", {
  id: id(),
  automacaoId: text("automacao_id").notNull().references(() => automacoes.id, { onDelete: "cascade" }),
  chave: text("chave").notNull(), // evita rodar duas vezes para o mesmo evento
  contexto: jsonb("contexto").$type<Record<string, string | number | null | undefined>>().notNull(),
  passo: integer("passo").notNull().default(0),
  status: text("status").notNull().default("ativa"), // ativa | esperando | rodando | concluida | cancelada | erro
  proximaEm: timestamp("proxima_em", { withTimezone: true }).notNull().defaultNow(),
  log: jsonb("log").$type<{ em: string; texto: string }[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("auto_exec_chave_uq").on(t.automacaoId, t.chave), index("auto_exec_fila_idx").on(t.status, t.proximaEm)]);

export const automacaoAprovacoes = pgTable("automacao_aprovacoes", {
  id: id(),
  execucaoId: text("execucao_id").references(() => automacaoExecucoes.id, { onDelete: "cascade" }),
  automacaoId: text("automacao_id").references(() => automacoes.id, { onDelete: "cascade" }),
  conexaoId: text("conexao_id"),
  chat: text("chat").notNull(),
  nome: text("nome"),
  pedido: text("pedido"), // o que o cliente escreveu
  texto: text("texto").notNull(), // mensagem sugerida
  status: text("status").notNull().default("pendente"), // pendente | enviada | descartada
  decididaPor: text("decidida_por").references(() => users.id, { onDelete: "set null" }),
  decididaEm: timestamp("decidida_em", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const automacaoExecucoesRelations = relations(automacaoExecucoes, ({ one }) => ({
  automacao: one(automacoes, { fields: [automacaoExecucoes.automacaoId], references: [automacoes.id] }),
}));
export const automacaoAprovacoesRelations = relations(automacaoAprovacoes, ({ one }) => ({
  automacao: one(automacoes, { fields: [automacaoAprovacoes.automacaoId], references: [automacoes.id] }),
}));

// ───────── Disparos em massa pelo WhatsApp ─────────

export const disparos = pgTable("disparos", {
  id: id(),
  nome: text("nome").notNull(),
  status: text("status").notNull().default("rascunho"), // rascunho | enviando | pausado | concluido | cancelado
  motivoPausa: text("motivo_pausa"),
  mensagens: jsonb("mensagens").$type<string[]>().notNull().default([]), // variações (sorteia uma por contato)
  midia: text("midia"),
  midiaTipo: text("midia_tipo"),
  midiaMime: text("midia_mime"),
  midiaNome: text("midia_nome"),
  rodapeSair: boolean("rodape_sair").notNull().default(true),
  /** Preenchido = o disparo usa um modelo aprovado da API oficial (os valores aceitam {{primeiro_nome}} etc.). */
  modelo: jsonb("modelo").$type<{ nome: string; idioma: string; valores: Record<string, string> }>(),
  conexoes: text("conexoes").array().notNull().default([]), // números que disparam (revezando)
  intervaloMin: integer("intervalo_min").notNull().default(40), // segundos entre mensagens, por número
  intervaloMax: integer("intervalo_max").notNull().default(90),
  loteTamanho: integer("lote_tamanho").notNull().default(20), // depois de X mensagens...
  lotePausa: integer("lote_pausa").notNull().default(15), // ...pausa de Y minutos
  limiteDia: integer("limite_dia").notNull().default(150), // por número, somando todos os disparos
  janelaInicio: integer("janela_inicio").notNull().default(9),
  janelaFim: integer("janela_fim").notNull().default(19),
  sabado: boolean("sabado").notNull().default(true),
  domingo: boolean("domingo").notNull().default(false),
  conferirNumero: boolean("conferir_numero").notNull().default(true), // confere se o número tem WhatsApp antes
  inicioEm: timestamp("inicio_em", { withTimezone: true }),
  criadoPor: text("criado_por").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const disparoContatos = pgTable("disparo_contatos", {
  id: id(),
  disparoId: text("disparo_id").notNull().references(() => disparos.id, { onDelete: "cascade" }),
  telefone: text("telefone").notNull(), // 55 + DDD + número
  nome: text("nome"),
  empresa: text("empresa"),
  vars: jsonb("vars").$type<Record<string, string>>().notNull().default({}),
  status: text("status").notNull().default("pendente"), // pendente | enviando | enviado | falhou | pulado | incerto
  conexaoId: text("conexao_id"),
  erro: text("erro"),
  enviadoEm: timestamp("enviado_em", { withTimezone: true }),
  ordem: integer("ordem").notNull().default(0),
}, (t) => [uniqueIndex("disparo_contato_uq").on(t.disparoId, t.telefone), index("disparo_contato_fila_idx").on(t.disparoId, t.status, t.ordem)]);

// ───────── NPS e transferências de atendimento ─────────

export const npsRespostas = pgTable("nps_respostas", {
  id: id(),
  conexaoId: text("conexao_id").notNull(),
  chat: text("chat").notNull(),
  nome: text("nome"),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }), // quem atendeu
  origem: text("origem").notNull().default("atendimento"), // atendimento | automacao
  nota: integer("nota"),
  comentario: text("comentario"),
  respondidaEm: timestamp("respondida_em", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("nps_criado_idx").on(t.createdAt)]);

export const waTransferencias = pgTable("wa_transferencias", {
  id: id(),
  chat: text("chat").notNull(),
  nome: text("nome"),
  deConexao: text("de_conexao").notNull(),
  deUserId: text("de_user_id").references(() => users.id, { onDelete: "set null" }),
  paraUserId: text("para_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  paraConexao: text("para_conexao"),
  nota: text("nota"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("wa_transf_para_idx").on(t.paraUserId, t.chat)]);

export const npsRespostasRelations = relations(npsRespostas, ({ one }) => ({ user: one(users, { fields: [npsRespostas.userId], references: [users.id] }) }));
export const waTransferenciasRelations = relations(waTransferencias, ({ one }) => ({
  de: one(users, { fields: [waTransferencias.deUserId], references: [users.id], relationName: "transf_de" }),
  para: one(users, { fields: [waTransferencias.paraUserId], references: [users.id], relationName: "transf_para" }),
}));


/* ============================ Compras e estoque ============================ */

/** Fornecedores (vêm do Omie: clientes com a etiqueta "Fornecedor"; podem ser criados no hub). */
export const fornecedores = pgTable("fornecedores", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"), // qual Omie (empresa)
  omieId: text("omie_id"), // codigo_cliente_omie
  nome: text("nome").notNull(),
  documento: text("documento"), // CNPJ/CPF só dígitos
  telefone: text("telefone"),
  email: text("email"),
  ativo: boolean("ativo").notNull().default(true),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("fornecedores_loja_omie_uq").on(t.loja, t.omieId), index("fornecedores_doc_idx").on(t.documento)]);

/** Pedido de compra. status: aberto | no_omie | parcial | recebido | cancelado */
export const comprasPedidos = pgTable("compras_pedidos", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"),
  fornecedorId: text("fornecedor_id").references(() => fornecedores.id, { onDelete: "set null" }),
  status: text("status").notNull().default("aberto"),
  previsao: timestamp("previsao", { withTimezone: true }),
  observacao: text("observacao"),
  total: doublePrecision("total").notNull().default(0),
  omieId: text("omie_id"), // nCodPed
  omieNumero: text("omie_numero"), // cNumero
  omieErro: text("omie_erro"),
  criadoPor: text("criado_por").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("compras_pedidos_status_idx").on(t.status, t.createdAt)]);

export const comprasItens = pgTable("compras_itens", {
  id: id(),
  pedidoId: text("pedido_id").notNull().references(() => comprasPedidos.id, { onDelete: "cascade" }),
  produtoId: text("produto_id").references(() => produtos.id, { onDelete: "set null" }),
  descricao: text("descricao").notNull(),
  unidade: text("unidade"),
  quantidade: doublePrecision("quantidade").notNull(),
  valorUnit: doublePrecision("valor_unit").notNull().default(0),
  recebido: doublePrecision("recebido").notNull().default(0),
}, (t) => [index("compras_itens_pedido_idx").on(t.pedidoId)]);

/**
 * Recebimento de mercadoria (conferência no pátio).
 * status: conferindo | divergente | liberado | bloqueado
 * omieStatus: pendente | concluido | erro | fora (não vai ao Omie, ex.: sem nota)
 */
export const recebimentos = pgTable("recebimentos", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"),
  pedidoId: text("pedido_id").references(() => comprasPedidos.id, { onDelete: "set null" }),
  fornecedorId: text("fornecedor_id").references(() => fornecedores.id, { onDelete: "set null" }),
  fornecedorNome: text("fornecedor_nome"),
  fornecedorDoc: text("fornecedor_doc"),
  nfNumero: text("nf_numero"),
  nfChave: text("nf_chave"),
  nfEmissao: timestamp("nf_emissao", { withTimezone: true }),
  nfValor: doublePrecision("nf_valor").notNull().default(0),
  xml: text("xml"), // arquivo salvo
  status: text("status").notNull().default("conferindo"),
  fotos: jsonb("fotos").$type<string[]>().notNull().default([]),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  observacao: text("observacao"),
  conferidoPor: text("conferido_por").references(() => users.id, { onDelete: "set null" }),
  conferidoEm: timestamp("conferido_em", { withTimezone: true }),
  liberadoPor: text("liberado_por").references(() => users.id, { onDelete: "set null" }),
  liberadoEm: timestamp("liberado_em", { withTimezone: true }),
  omieIdReceb: text("omie_id_receb"),
  omieStatus: text("omie_status").notNull().default("pendente"),
  omieErro: text("omie_erro"),
  criadoPor: text("criado_por").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("recebimentos_chave_uq").on(t.nfChave), index("recebimentos_status_idx").on(t.status, t.createdAt)]);

export const recebimentoItens = pgTable("recebimento_itens", {
  id: id(),
  recebimentoId: text("recebimento_id").notNull().references(() => recebimentos.id, { onDelete: "cascade" }),
  seq: integer("seq").notNull(),
  codigo: text("codigo"),
  descricao: text("descricao").notNull(),
  unidade: text("unidade"),
  qtdNota: doublePrecision("qtd_nota").notNull().default(0),
  qtdRecebida: doublePrecision("qtd_recebida"), // null = ainda não conferido
  qtdAvaria: doublePrecision("qtd_avaria").notNull().default(0),
  valorUnit: doublePrecision("valor_unit").notNull().default(0),
  observacao: text("observacao"),
  produtoId: text("produto_id").references(() => produtos.id, { onDelete: "set null" }),
}, (t) => [index("recebimento_itens_rec_idx").on(t.recebimentoId)]);

/** Receita do asfalto: quanto de cada insumo vai em 1 unidade do produto fabricado. */
export const receitas = pgTable("receitas", {
  id: id(),
  produtoId: text("produto_id").notNull().references(() => produtos.id, { onDelete: "cascade" }).unique(),
  itens: jsonb("itens").$type<{ produtoId: string; quantidade: number }[]>().notNull().default([]),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
});

/** Apontamento de produção (asfalto fabricado). omieStatus: pendente | enviado | erro | fora */
export const producoes = pgTable("producoes", {
  id: id(),
  loja: text("loja").notNull().default("asfaltomulti"),
  produtoId: text("produto_id").notNull().references(() => produtos.id, { onDelete: "restrict" }),
  quantidade: doublePrecision("quantidade").notNull(),
  data: timestamp("data", { withTimezone: true }).notNull().defaultNow(),
  lote: text("lote"),
  observacao: text("observacao"),
  insumos: jsonb("insumos").$type<{ produtoId: string; descricao: string; quantidade: number }[]>().notNull().default([]),
  omieStatus: text("omie_status").notNull().default("pendente"),
  omieErro: text("omie_erro"),
  criadoPor: text("criado_por").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("producoes_data_idx").on(t.data)]);

// ───────── Orçamentos feitos pelo agente comercial (WhatsApp e e-mail) ─────────

export type DadosOrcamento = {
  produtoId?: string | null; quantidade?: number | null; areaM2?: number | null;
  entrega?: "entrega" | "retirada" | null; cep?: string | null; cidade?: string | null;
  nome?: string | null; documento?: string | null; email?: string | null; semEmail?: boolean;
  /** Empresa (CNPJ): nome da pessoa que está conversando em nome dela. */
  contato?: string | null;
  ultimaPergunta?: string | null; perguntas?: number;
  /** Pedido que chegou por e-mail: telefone lido no texto e a troca de e-mails (para ler as respostas e responder na mesma conversa). */
  telefone?: string | null;
  /** Já é cliente no Omie (achado pelo telefone, e-mail ou CPF/CNPJ). */
  clienteOmie?: { codigo: string; nome: string; tags: string[]; vendedorEmail: string | null } | null;
  /** Já procurou no Omie com estes dados (para não procurar de novo a cada mensagem). */
  buscaOmie?: string | null;
  /** Cliente cadastrado no Omie por este orçamento; já pediu o CPF/CNPJ uma vez. */
  clienteNovo?: boolean; pediuDocumento?: boolean; pediuContato?: boolean;
  /** Cliente novo: já conhece/já usou o produto? (perguntado uma vez) */
  conhece?: boolean | null; pediuConhece?: boolean; avisouRecesso?: boolean;
  /** Frete aproximado pelo histórico (não entra no total) e de onde veio. */
  freteEstimado?: number | null; regraFrete?: string | null;
  /** De onde veio o preço (tabela, último preço do cliente, mediana do histórico) — só para a equipe. */
  regraPreco?: string | null;
  /** Título que o agente deu à negociação (só troca de novo se ninguém mudou). */
  tituloLead?: string | null;
  emails?: { deCliente: boolean; texto: string; assunto: string; messageId: string | null; em: string }[];
  /** Orçamento lançado no Omie da loja (etapa 00): código e número do Omie e o total lançado. */
  omie?: { codigo: string; numero: string | null; total: number } | null;
  /** Acompanhamento depois do envio: quantas mensagens já foram e quando foi a última. */
  followups?: number; ultimoFollowup?: string | null;
};
export type ItemOrcamento = { produtoId: string; codigo: string | null; descricao: string; unidade: string | null; quantidade: number; valorUnit: number; descontoPct: number; total: number };

export const orcamentos = pgTable("orcamentos", {
  id: id(),
  numero: serial("numero").notNull(),
  loja: text("loja").notNull().default("asfaltomulti"),
  status: text("status").notNull().default("coletando"), // coletando | aprovacao | enviado | aceito | recusado | descartado
  canal: text("canal").notNull().default("whatsapp"), // whatsapp | email | manual
  conexaoId: text("conexao_id"),
  chat: text("chat"),
  dados: jsonb("dados").$type<DadosOrcamento>().notNull().default({}),
  itens: jsonb("itens").$type<ItemOrcamento[]>().notNull().default([]),
  subtotal: doublePrecision("subtotal").notNull().default(0),
  desconto: doublePrecision("desconto").notNull().default(0),
  frete: doublePrecision("frete").notNull().default(0),
  freteInfo: text("frete_info"),
  total: doublePrecision("total").notNull().default(0),
  pendencias: text("pendencias").array().notNull().default([]), // por que precisa de aprovação
  pdf: text("pdf"), // arquivo em data/orcamentos
  negociacaoId: text("negociacao_id"),
  decididoPor: text("decidido_por").references(() => users.id, { onDelete: "set null" }),
  enviadoEm: timestamp("enviado_em", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("orcamentos_numero_uq").on(t.numero), index("orcamentos_chat_idx").on(t.conexaoId, t.chat, t.status)]);

/** Cópia dos clientes do Omie (atualizada a cada 6 h) para o agente saber se quem pede orçamento já é cliente. */
export const omieClientes = pgTable("omie_clientes", {
  id: text("id").primaryKey(), // `${loja}:${codigo}`
  loja: text("loja").notNull(), // de qual Omie veio
  codigo: text("codigo").notNull(), // codigo_cliente_omie
  documento: text("documento"), // CPF/CNPJ só dígitos
  nome: text("nome").notNull(),
  email: text("email"),
  telefones: text("telefones").array().notNull().default([]), // DDD + número, só dígitos (com e sem o 9)
  cep: text("cep"),
  cidade: text("cidade"),
  uf: text("uf"),
  tags: text("tags").array().notNull().default([]),
  vendedorCodigo: text("vendedor_codigo"),
  vendedorEmail: text("vendedor_email"),
  inativo: boolean("inativo").notNull().default(false),
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("omie_clientes_doc_idx").on(t.documento),
  index("omie_clientes_email_idx").on(t.email),
]);

/** Itens dos pedidos e orçamentos do Omie (cópia), para o agente orçar perto do preço já praticado. */
export const omieVendas = pgTable("omie_vendas", {
  id: text("id").primaryKey(), // `${loja}:${codigo_pedido}:${item}`
  loja: text("loja").notNull(),
  codigoPedido: text("codigo_pedido").notNull(),
  etapa: text("etapa"), // 00 orçamento, 10.. pedido, 60/70 faturado
  clienteCodigo: text("cliente_codigo"),
  data: timestamp("data", { withTimezone: true }),
  produtoOmie: text("produto_omie").notNull(), // codigo_produto do Omie
  quantidade: doublePrecision("quantidade").notNull(),
  valorUnit: doublePrecision("valor_unit").notNull(), // já com o desconto do item
  atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("omie_vendas_prod_idx").on(t.loja, t.produtoOmie),
  index("omie_vendas_cli_idx").on(t.clienteCodigo),
]);
