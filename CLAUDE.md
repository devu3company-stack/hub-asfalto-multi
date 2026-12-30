# Hub Asfalto Multi — contexto do projeto

Leia este arquivo antes de mexer no código. Ele resume o que já foi feito, como o sistema está montado e o que ainda falta.
Responda sempre em **português do Brasil**.

## O que é
Hub interno da Asfalto Multi (cliente da U3 Company / Jesimiel). Atende **duas lojas: Asfalto Multi e LojaDoAsfalto**. A Asfalto Multi **não tem Shopify** por enquanto (só landing page e site): `LOJAS[].shopify = false` esconde a integração.
Junta ERP Omie, Shopify, WhatsApp, CRM, fretes, entregas, e-mail marketing, automações e disparos num só sistema.

- Produção: https://hub.u3company.com
- VPS Hostinger: `2.25.121.252` (srv2121935.hstgr.cloud, Ubuntu). **O plano vence em 2026-12-02: renovar.**
- Repositório: github.com/devu3company-stack/hub-asfalto-multi (branch principal)

## Stack
- Next.js 14 (App Router, `output: standalone`), Server Actions com `useFormState`, Tailwind
- Drizzle ORM + postgres-js; migrações em `drizzle/` (0000–0021), rodadas por `scripts/migrate.ts`
- Gateway do WhatsApp em `whatsapp-gateway/index.mjs` (Baileys 7.3), container separado. Com o 6.7.x as mensagens recebidas paravam de chegar ("Bad MAC" nos contatos `@lid`): no 7 o número real vem em `key.remoteJidAlt`, no evento `lid-mapping.update` e em `signalRepository.lidMapping.getPNForLID`.
- Docker Compose: `docker-compose.yml` + `docker-compose.caddy.yml` (Caddy faz o HTTPS). Projeto compose: `hub-asfalto`
- `src/instrumentation.ts` liga dois workers: e-mail + automações (a cada 60 s) e disparos (a cada 5 s)
- O Dockerfile instala ffmpeg (conversão de áudio). O `next.config.mjs` tem `serverActions.bodySizeLimit = 20mb` e
  `outputFileTracingIncludes: ./node_modules/*/require.mjs`. **Não remova esse include**, senão o exceljs quebra no standalone.

## Começar no seu computador
O repositório é **privado**: o `git clone` pede o login do GitHub.
```bash
git clone https://github.com/devu3company-stack/hub-asfalto-multi.git && cd hub-asfalto-multi
bash scripts/continuar.sh                                        # Mac / Linux / Git Bash
powershell -ExecutionPolicy Bypass -File scripts\continuar.ps1    # Windows
```
A VPS baixa o código com uma deploy key só de leitura (`/root/.ssh/hub_deploy`, host `github-hub`), criada por `scripts/vps-chave-github.sh`.
Baixa ou atualiza o código, instala, cria o `.env.local` (segredos gerados na hora, nunca vão para o GitHub),
sobe um Postgres local no Docker (porta 54329, container `hub-db-local`), roda migrações e seed e abre o Claude Code.
Abre o Claude Code; para abrir o Codex use `scripts/codex.ps1` / `scripts/codex.sh` (ou `HUB_AGENTE=codex`) (o Codex lê o `AGENTS.md`, que aponta para este arquivo).
Login local: `admin@local.test` (senha no `.env.local`). Para ver: `npm run dev` → http://localhost:3000.

## Como publicar (deploy)
Do seu computador (pede a senha do root ou usa sua chave SSH):
```bash
bash scripts/publicar.sh               # ou: powershell -File scripts\publicar.ps1
bash scripts/publicar.sh --whatsapp    # também reconstrói o gateway do WhatsApp
```

Pelo terminal da VPS (hPanel → VPS → Gerenciar → Console web, ou SSH):
```bash
# app + migrações (roda em segundo plano e grava o log)
setsid nohup /root/atualizar-hub.sh > /root/hub-update.out 2>&1 < /dev/null &
tail -f /root/hub-update.out        # termina com FIM-0 quando deu certo

# só quando mexer no gateway do WhatsApp:
cd /opt/hub-asfalto-multi && docker compose -p hub-asfalto -f docker-compose.yml -f docker-compose.caddy.yml up -d --build whatsapp
```
O `.env` fica **só na VPS**: nunca commitar segredos. As variáveis estão em `.env.example`.

Para checar antes de subir: `npx tsc --noEmit -p .` e `npx next lint --dir src`.

## Perfis e módulos
- Perfis (`src/lib/permissions.ts`): ADMIN, FINANCEIRO, COMERCIAL, ATENDIMENTO, LOGISTICA, MARKETING, COMPRAS ("Compras e estoque", para o Cad).
- Módulos: painel, crm, pedidos, estoque, compras, relatorios, financeiro, fretes, entregas, automacoes, disparos, email, manuais, whatsapp, integracoes, usuarios.
- Para checar acesso: `requireModule(modulo, "view" | "edit")` e `can(role, modulo, nivel)`.
- Integrações e tabelas de transportadora exigem `integracoes: edit`, ou seja, só o admin.

## O que já existe (por área)

### CRM (`src/lib/crm.ts`, `src/app/(app)/crm`)
- Kanban no estilo RD Station: funis, etapas, motivos de perda, tarefas e histórico.
- Lead manual rápido, para contatos por telefone, WhatsApp ou na loja.
- Lead automático quando o cliente manda CPF/CNPJ válido no WhatsApp (`leadDoWhatsApp`). Nos números com IA ligada (os de venda), **toda conversa nova** vira lead na primeira etapa (`todaConversa`); grupos/listas não. Conversa de quem já tem negociação aberta só atualiza (contato, documento, data).
  - O agente de orçamento mantém a negociação em dia a cada resposta (`sincronizarLead`): contato (pessoa), empresa (CNPJ), documento, e-mail, título "Quem — 100 × Produto" (só se ninguém mudou o título) e move de "Sem contato" para a etapa seguinte; no envio vai para "Orçamento enviado".
  - Cada conversa é processada em fila, para não duplicar o lead.
  - Pode ser ligado e desligado em CRM → config.
- Busca por nome, telefone ou documento (busca por dígitos a partir de 3).
- **Importação do RD Station CRM** (`src/lib/rdstation.ts`, CRM → Configurações): API v1 com token do usuário (não fica salvo).
  - Traz funis e etapas (mesmos nomes), negociações e contatos. Roda em segundo plano; o andamento fica no setting `rd.importacao`.
  - Não duplica: `crm_negociacoes.externo_id = "rd:<id>"`. Para testar com servidor falso: `RD_CRM_BASE`.
  - Leads do RD Marketing: exportar CSV no RD e importar em E-mail › Contatos (origem `rdstation`).

### WhatsApp (`src/lib/whatsapp/*`, `src/app/(app)/whatsapp`)
- **Uma conexão por usuário** (tabela `wa_conexoes`).
  - ids: `principal`, `u_<userId>` (QR), `of_<phoneNumberId>` (API oficial).
  - Cada usuário vê as suas conexões; o admin vê todas e configura a de qualquer usuário em `/whatsapp/conectar?u=<id>`.
- `conexaoPara()` decide por qual número enviar e **sempre prefere um número conectado** (`numeroParaEnviar`/`conexoesConectadas`): o que foi pedido → o conectado do usuário → o da última conversa → o padrão (setting `whatsapp.conexaoPadrao`) → qualquer conectado.
- Mensagens do sistema (senha e avisos de frete dos entregadores) saem pelo WhatsApp conectado de quem clicou; se falhar, a tela mostra o motivo e a senha.
- As conversas têm chave composta `(conexao_id, chat)`.
- QR (Baileys):
  - Várias sessões: `/s/:id/{status,start,send,check,contato,logout}`, `GET /sessoes`, `MAX_SESSOES=15`.
  - A sessão `principal` fica em `/data/auth`; as demais em `/data/sessoes/<id>` (volume `wa_sessoes`).
- Gateway guarda as mensagens enviadas (`enviadas.json` na pasta da sessão) e responde aos pedidos de reenvio (`getMessage`). Sem isso, o cliente vê "Aguardando mensagem".
- Contatos `@lid`:
  - Viram o número real (`senderPn` ou mapa de contatos).
  - O nome segue esta ordem: agenda > pushName > notify > verifiedName.
  - Conversas duplicadas (lid + número) são juntadas (`juntarLid`).
- API oficial (Cloud API):
  - O app da Meta fica em Integrações (`whatsapp_oficial`).
  - Pode haver vários números, cada um com dono e token próprio opcional.
  - O webhook `/api/webhooks/whatsapp-oficial` roteia pelo `phone_number_id` e ignora o número de teste da Meta (123456123).
  - Ele grava o "último aviso recebido" e **repassa** o corpo original, com `X-Hub-Signature-256`, para as URLs do setting `whatsapp.oficial.repassar`. Isso serve porque o número também é usado em outro CRM.
- **Modelos de mensagem da API oficial** (`modelos.ts` sem servidor; `modelos-meta.ts` fala com a Meta):
  - Precisam do `wabaId` (Integrações, ou por número em `wa_conexoes.waba_id`). O hub lista só os aprovados; a criação é no Gerenciador do WhatsApp.
  - Envio na conversa e em "Nova" (`EnviarModelo.tsx`) e nos disparos (`disparos.modelo`). Marketing não sai para quem respondeu SAIR.
  - Não envia autenticação, localização, carrossel, oferta por tempo limitado, catálogo, formulário nem copiar código.
- **WhatsApp coexistente** (`coexistencia.ts`, botão em WhatsApp › Conectar › API oficial, só admin): o número continua no app WhatsApp Business do celular e entra no hub pela API oficial.
  - Cadastro incorporado da Meta (Embedded Signup v4, `featureType: whatsapp_business_app_onboarding`). Precisa em Integrações: ID do app, chave secreta e ID da configuração (Login do Facebook para empresas › variação Cadastro incorporado).
  - Exige que o app da Meta seja **Provedor de Tecnologia (Tech Provider)** e que o webhook do app assine `smb_message_echoes`, `history`, `smb_app_state_sync` e `account_update`.
  - Fluxo: código (vale 30 s) → token → `subscribed_apps` → acha o número em `phone_numbers` → grava `of_<id>` com token próprio → pede contatos e histórico (`smb_app_data`, uma vez cada, em até 24 h). **Não** registra o número de novo.
  - Webhook: eco do celular entra como "humano" e pausa a IA; histórico (até 180 dias) entra com a data original, sem IA nem automações; contatos renomeiam a conversa; `PARTNER_REMOVED` marca desconectado. Estado em `whatsapp.coex.<conexaoId>`.
- Mídia das conversas: só imagem, áudio, vídeo e PDF abrem no navegador (`midia-exibir.ts`); o resto é baixado. Não afrouxar: o tipo vem de quem enviou.
- Recursos:
  - Fotos, arquivos, vídeo e áudio gravado (ffmpeg em `midia.ts`).
  - Tela cheia, com as configurações em `/whatsapp/config`.
  - IA por número (`iaLigada`) e IA pausada por conversa.
  - **Recesso** (`ia.recesso`, tela Treinamento da IA; sem setting = ligado, pedido de 30/12/2026): quem pede uma pessoa recebe a mensagem do recesso e a IA segue atendendo (não pausa; o agente de orçamento avisa uma vez e continua). Desligar quando a equipe voltar.
- Atendimento (`atendimento.ts`):
  - Mensagem fora do expediente.
  - Finalizar conversa com pesquisa NPS de 0 a 10 (NPS = promotores 9–10 menos detratores 0–6).
  - Transferir conversa: troca o responsável no CRM, cria tarefa e quem transferiu continua vendo a conversa, só leitura.
- Ordem do `handleIncoming` (service.ts):
  1. reabrirSePreciso
  2. tratarRespostaNps
  3. leadDoWhatsApp
  4. SAIR (opt-out)
  5. fora do expediente
  6. se a IA estiver desligada, para aqui
  7. automações `whatsapp.mensagem`
  8. resposta da IA
- Testes antigos do WhatsApp já foram apagados da produção.

### Agente de orçamento (`src/lib/orcamentos/*`, `src/app/(app)/crm/orcamentos`)
- No WhatsApp (números com IA ligada), quando o cliente pede preço/orçamento (`INTENCAO`) ou já está numa coleta aberta (`orcamentos.status = coletando`, até 48 h), o agente assume antes das automações e da IA comum.
- Pergunta só o que falta, uma coisa por vez: produto (pergunta aberta, sem listar; o cliente fala o nome ou o uso e a IA acha o produto), quantidade ou área em m² (usa o rendimento), entrega ou retirada (só se houver endereço de retirada), CEP, nome + CPF/CNPJ, e-mail (ou "não").
- A IA (`extrairJson` em `ai.ts`) só lê as respostas; CEP, CPF/CNPJ e e-mail também são lidos por regra. Preço (`produtos.valorUnit` do Omie), desconto por quantidade (faixas), estoque e frete (`cotar`) são calculados pelo hub.
- Pendências (sem preço, estoque insuficiente, sem frete, acima do limite, modo "aprovar") → status `aprovacao`; o vendedor envia em CRM › Orçamentos. Sem pendência no modo automático → envia sozinho.
- Envio: resumo + PDF (`pdf.ts`, pdf-lib, numerado) no WhatsApp e, se o cliente deu e-mail, por SMTP (`enviarEmailDireto`). CRM: cria/atualiza a negociação, valor e etapa "Orçamento enviado".
- **Passa para uma pessoa só** quando o cliente pede claramente (atendente/vendedor/pessoa) ou quando a IA não tem a informação para responder; reclamação e pedido de desconto a IA acolhe e segue (regra fixa em `replyAsAgent` e `quer_humano` na extração). Aí pausa a IA na conversa. Trava de segurança: 20 perguntas sem fechar. Config no setting `orcamento.config` (tela Configurar agente, só admin). PDFs em `/app/data/orcamentos`, servidos em `/api/orcamentos/<id>/pdf` (só quem tem CRM).
- Teste local com WhatsApp, IA e frete falsos: `ORCAMENTO_ESPERA_MS` encurta a espera de 4 s que junta mensagens seguidas.
- **Pedidos por e-mail** (`orcamentos/email.ts`): integração "E-mail de cotações (Gmail)" por loja (`gmail_cotacoes@<loja>`, IMAP/SMTP do Gmail com senha de app). O worker lê a cada 2 min só os e-mails novos (UID guardado em `cotacoes.email.<loja>`; não marca como lido), ignora automáticos/listas, a IA decide se é cotação, e `continuarOrcamentoEmail` pede tudo o que falta de uma vez (até 2 vezes) respondendo na mesma conversa (`In-Reply-To`). Depois vai para aprovação e o PDF sai pela mesma caixa. A troca fica em `orcamentos.dados.emails`. Com `responder = não`, todo pedido vai direto para o vendedor.
- **Já é cliente?** (`src/lib/omie-clientes.ts`, tabela `omie_clientes`, migração 0020): cópia dos clientes do Omie a cada 6 h (worker) ou no botão em Configurar agente; acha pelo CPF/CNPJ, e-mail ou telefone (com e sem o 9). Achou: usa nome/documento/e-mail do cadastro (não pergunta de novo), cumprimenta pelo nome, condição por etiqueta (`clientes.regras`: `etiqueta:desconto[:tabela de preço]`, vale o maior desconto), vendedor da carteira (Omie `recomendacoes.codigo_vendedor` → e-mail → usuário do hub) como responsável, e títulos em atraso (`ListarContasReceber` `filtrar_cliente` + `ATRASADO`) viram pendência. **A leitura da tabela de preço (`ListarTabelaItens`) procura `nCodProd` + valor sem depender do nome exato do campo: conferir no primeiro teste real.**
- **Quando abre**: `INTENCAO` (preço/orçamento) ou `querComprar` (`COMPRA`: "tenho interesse", "quero", "preciso", "100 sacos"…; ou cita uma palavra de 5+ letras de um produto do agente), menos assunto de pós-venda (`POSVENDA`). Com agente ligado no número, a IA comum **não vê nem informa preço/estoque/frete** (`contextoIA(..., semPreco)` + regra no prompt).
- **Já conhece o produto?** Quem não é cliente no Omie recebe uma vez "Você já conhece ou já usou esse produto?" logo depois do produto (`conhece`, `pediuConhece`; não no e-mail). Se não conhece, a fala natural explica o produto antes de seguir.
- Sem endereço de retirada o agente trata como entrega e pergunta o CEP (antes pulava).
- **Empresa (CNPJ)**: o orçamento sai no nome da empresa (cadastro do Omie), e o agente pergunta uma vez "com quem eu estou falando?" (`dados.contato`, `pediuContato`). As mensagens, o follow-up e o CRM usam o nome de quem conversa (`primeiroNome`); o PDF mostra "A/C"; o cadastro novo no Omie leva o `contato`. Sem nome da pessoa, cumprimenta a empresa.
- **Cliente novo vira cadastro no Omie** antes do orçamento (`clientes.cadastrar`, `cadastrarClienteOmie` com `UpsertClienteCpfCnpj`, etiqueta "Orçamento pelo hub"): o agente pede o CPF/CNPJ uma vez; sem ele, vai para aprovação.
- Por produto do agente: `precos` (tabela de preço por quantidade `min:preço`, vale no lugar do preço do Omie e do desconto %; o asfalto ensacado usa a tabela impressa da loja: 1–5 R$ 69,90 … acima de 1.000 R$ 26,90), `estoqueFixo` (estoque que o agente considera, sem mexer no Omie; asfalto é fabricado) e `cepOrigem` do agente (a usina: Rodovia SP-147 km 56, Mogi Mirim, CEP 13800-000, vem dos Locais da Shopify).
- Tempo de resposta (`ia.tempo`, tela Treinamento da IA): espera antes de responder (padrão 15 s, junta mensagens e só a última responde) + "digitação" de ~6 caracteres/s até o máximo. Vale também para o agente de orçamento.
- **Um agente por loja** (setting `orcamento.config.<loja>`; a antiga `orcamento.config` vale para a loja que indicava): produtos, preços, Omie e marca da loja. Cada loja marca os números do WhatsApp em que responde (`conexoes`; vazio = os números que nenhuma outra escolheu) — `configDaConexao`. Tela com abas por loja e botão "Copiar produtos de outra loja" (pelo código ou descrição). Omie da Loja do Asfalto = **DW CONSTRUCOES e MATERIAIS**; da Asfalto Multi = AMAZING COMERCIO.
- **Lançar no Omie** (`lancarOmie`, `orcamentos/omie.ts`): `IncluirPedido` com etapa **"00" (Orçamento de Venda)**, conta corrente e categoria de Pedidos › Configuração da loja, `codigo_pedido_integracao = hub-orc-<nº>`; recalcular com outro total usa `AlterarPedidoVenda`. O número do Omie (`dados.omie.numero`, sem zeros) vai no PDF, na mensagem e no follow-up. Cliente sem UF no Omie ("Cliente sem a informação da UF"): completa o endereço pelo CEP (`enderecoDoCep`, BrasilAPI → ViaCEP; `AlterarCliente`) e tenta de novo; cadastro novo já vai com UF/cidade/bairro/rua do CEP. Falhou → pendência (aprovação). Mandar "00" ativa o recurso de orçamento no app do Omie.
- **Preço praticado** (`src/lib/omie-vendas.ts`, tabela `omie_vendas`, migração 0021): cópia diária (worker, em paralelo) dos itens de orçamentos e pedidos do Omie de cada loja dos últimos 12 meses (`ListarPedidos`, valor já com desconto). `precoPraticado`: último preço do próprio cliente para o produto (pedido confirmado, senão orçamento) → mediana dos pedidos dos últimos 6 meses na mesma faixa de quantidade da tabela (mín. 3) → tabela; sempre preso a ± `precoHistorico.variacaoPct` (padrão 10%) do preço base. O motivo fica em `dados.regraPreco` e nas notas do CRM (o cliente não vê).
- **Frete aproximado e prazo**: sem transportadora (com "frete a combinar"), `estimarFrete` (frete/historico.ts) usa o histórico de fretes: mediana do valor da mesma cidade (pelo CEP) com peso ±50%, senão mesma UF com peso ±30% (mín. 3). Vai no PDF como "aprox. R$ X (a confirmar)", **fora do total** (`dados.freteEstimado`, `regraFrete` na nota do CRM). `prazoEntrega` (Configurar agente) é o prazo que a IA e o PDF informam quando a transportadora não dá. Sem frete fechado, a mensagem de envio pergunta "o valor fica dentro do que você está precisando?".
- **PDF no modelo do Omie/DW** (`pdf.ts`): cabeçalho com logo + dados da empresa (Omie ListarEmpresas, cache `omie.empresa2.<loja>`), "Orçamento Nº" (número do Omie), Informações do Cliente (ConsultarCliente), tabela laranja com Código/NCM/Quant./Unit. 4 casas/Total, Subtotal/Frete/IPI/ICMS ST/Total, Vencimentos, Outras Informações, seção Produto (descrição detalhada + foto do ConsultarProduto, cache `omie.produto.<loja>.<id>`) e rodapé "Gerado em … / Página X de N". Logo padrão da Loja do Asfalto: `/logo-dw.png`.
- **Marca no PDF** (`empresaDoPdf`): logo cadastrada da loja (Integrações › Lojas, link https PNG/JPG; a Asfalto Multi usa `/logo.png`; a Loja do Asfalto sem logo sai com o nome em texto) + razão social e CNPJ da empresa no Omie da loja (ListarEmpresas, cache 7 dias em `omie.empresa.<loja>`), no topo e no rodapé.
- **Conversa natural** (`falaNatural`): cada pergunta do agente passa pela IA (mesmas instruções e base de conhecimento, sem preços), que responde ao que o cliente disse e pede só o próximo dado. Cai na pergunta pronta se a resposta tiver valor (R$/0,00/reais), JSON, faltar uma linha da lista de produtos ou ficar longa. Desligar em teste: `ORCAMENTO_SEM_FALA_NATURAL`.
- **Valores só no PDF**: a mensagem de envio não traz preço/frete/total ("os valores estão no PDF"). Com `lancarOmie`, `enviarOrcamento` recusa enviar sem `dados.omie.codigo` (nada sai antes de existir no Omie).
- **Follow-up** (`acompanharOrcamentos`, worker de 1 min): orçamento "enviado" no WhatsApp sem resposta do cliente recebe mensagem a cada `followup.horas` (padrão 1) até `followup.max` (padrão 3), 3 textos diferentes, só 8h–20h; para se o cliente responder, IA pausada, SAIR ou status mudar. Teste: `ORCAMENTO_FOLLOWUP_QUALQUER_HORA`.

### Treinamento da IA (`/ia`, `src/lib/ia-treino.ts`)
- Módulo próprio no menu (ADMIN e COMERCIAL editam; ATENDIMENTO e MARKETING veem). Instruções (`ia.instrucoes`, saíram de WhatsApp › Configurações), base de conhecimento (setting `ia.conhecimento`, JSON com assunto/texto/ativo, até 20 mil caracteres entram em toda resposta) e atalho para os Manuais.
- "Testar a IA" (`testarIA` em service.ts) responde uma pergunta com tudo salvo, sem enviar nada.

### Fretes (`src/lib/frete/*`, `src/app/(app)/fretes`)
- Motor próprio de cotação com as tabelas das transportadoras (sem Data Frete), mais o Melhor Envio opcional.
  - Peso taxado = maior entre peso real e peso cubado.
  - Depois entram faixas, excedente por kg, ad valorem, GRIS, pedágio, taxas, frete mínimo e ICMS por dentro.
- Histórico de fretes importado da planilha "Histórico de Preços Fretes.xlsm" (`historico.ts`).
  - "Avaliar frete" compara com fretes parecidos (quartis iguais ao QUARTILE.INC do Excel).
- **Cadastros de logística** (último commit): abas Transportadoras (`/fretes/transportadoras`), Entregadores (`/entregas/entregadores`) e Planilhas (`/fretes/planilhas`).
  - A aba Planilhas importa a tabela CSV de uma transportadora e o histórico .xlsx.
  - Componente das abas: `src/components/CadastrosTabs.tsx`.

### Compras e recebimento (`src/lib/compras/*`, `src/app/(app)/compras`) — pedido do dono para o Cad (recebimento e estoque de asfalto)
- O hub é a tela simples; **o Omie continua o oficial**. Decisões: hub grava no Omie; só o asfalto é fabricado (saco e insumos vêm de fora); o Cad faz os pedidos sem aprovação.
- **Fornecedores**: vêm do Omie (`ListarClientes`, etiqueta "Fornecedor").
- **Pedido de compra**: `IncluirPedCompra` (categoria, parcela, local e conta em Compras › Configurações, setting `compras.config`). "Fazer pedido com estes itens" a partir do estoque baixo.
- **Recebimento**: pelo XML da NF-e (`nfe.ts`, sem dependência), pela chave lida no código de barras da DANFE (BarcodeDetector no Android; ZXing no iPhone e demais; aceita só chave com dígito certo) ou sem nota (itens do pedido).
  - Liga a nota ao pedido aberto do fornecedor e os itens aos produtos pelo código/EAN. Conferência item a item (chegou, avaria), fotos reduzidas no celular, localização.
  - Divergência exige aceite para liberar; bloquear não deixa entrar. Liberar baixa o pedido (parcial/recebido) e conclui a nota no Omie (`ConsultarRecebimento` pela chave → `ConcluirRecebimento`).
  - **A forma exata do `ConcluirRecebimento` não estava na documentação aberta**: usamos `{ ide: { nIdReceb } }`. O erro do Omie aparece na tela; ajustar no primeiro teste real.
- **Produção do asfalto**: receita por produto (insumo por unidade); o apontamento calcula o consumo. No Omie (desligado por padrão): `IncluirAjusteEstoque` SAI dos insumos (motivo OPS) e depois ENT do asfalto (motivo INV) — combinar os motivos com a contabilidade.
- **Estoque baixo**: aviso no WhatsApp 1x/dia por produto (worker, `avisarEstoqueBaixo`, telefones em Configurações).
- Fotos e XML em `/app/data/compras`, servidos só para quem tem Compras (`/api/compras/arquivo/<nome>`). Teste com Omie falso: `OMIE_BASE`.

### Entregas (`src/lib/entregas.ts`, `src/app/(app)/entregas`, app `src/app/entregador`)
- Entregadores externos cadastrados pela equipe. Eles entram com WhatsApp e senha de 6 números.
- Publicar frete:
  - Valor fixo; o primeiro que aceitar leva.
  - Aviso no WhatsApp para os entregadores com o veículo certo.
  - Descarga com ajudante (chapa), com valor somado ao custo.
- Fluxo do entregador no app: aceitar → coletei → entreguei, com foto do canhoto e localização.
  - O comprovante fica em `/comprovante/[t]`.
- A entrega concluída entra no histórico de fretes e dispara `entrega.status` nas automações.

### Automações (`src/lib/automacoes/*`, `src/app/(app)/automacoes`)
- Regras no formato Quando → Então, com modelos prontos (follow-up, dúvidas, avisos de entrega, remarketing, pós-venda, NPS pós-frete).
- Gatilhos:
  - WhatsApp: `whatsapp.mensagem`.
  - CRM: `crm.lead_criado`, `crm.etapa`, `crm.parado`.
  - Vendas: `pedido.pago`, `carrinho.abandonado`, `cliente.inativo`.
  - Entregas: `entrega.status`.
- Passos:
  - Envios: esperar, whatsapp, email, orcamento, enviar_manual, responder_ia, pesquisa_nps.
  - Ações no CRM: criar_lead, tarefa, mover_etapa, marcar_perdida, tag.
  - Paradas: parar_se_respondeu, parar_se_fechou, parar_se_comprou.
- Regras de envio:
  - Mensagens só das 8h às 20h.
  - Quem responde SAIR não recebe mais nada.
  - Gatilho por palavra-chave não repete antes de 12 h.
  - **Orçamento nunca vai direto**: entra na fila de aprovação do vendedor.
  - Na fila, cada pessoa vê e envia o que sai pelo próprio número ou por número sem dono; o admin, tudo (`podeAprovarPor`).
- Públicos de anúncio (Meta/Google) em `/automacoes/publicos`.
- **Envio e identificação** por automação (coluna `automacoes.envio`):
  - Número do WhatsApp fixo: só reage às mensagens desse número e responde por ele, mesmo com a IA desligada lá.
  - Conta de e-mail.
  - Como chamar o cliente: `{{cliente}}`.
  - Como se identificar: `{{meu_nome}}` (dono do número, vendedor responsável ou texto fixo). Também há `{{empresa}}`.

- **Editor em duas visões** (`Editor.tsx`): lista de regras ou fluxo visual (`Fluxo.tsx`), sobre a mesma sequência de passos (sem ramificações; as paradas aparecem como desvio).

- **Checkouts abandonados** (`/automacoes/checkouts`, `src/lib/carrinhos*.ts`): diagnóstico (webhook, automações), busca na Shopify os de hoje e recoloca na fila só quem não recebeu nada. "Carrinho abandonado" no código = checkout abandonado da Shopify.

### Disparos em massa (`src/lib/disparos*.ts`, `src/app/(app)/disparos`) — perfil Marketing
- Variáveis (nome, empresa), versões de texto (spintax) e vários números se revezando.
- Proteção contra bloqueio:
  - Intervalo entre mensagens, lotes com pausa e limite por dia.
  - Janela de horário e checagem se o número tem WhatsApp.
  - Pausa sozinho depois de 3 falhas.
  - Ritmos prontos: seguro, moderado e rápido.
- Pula quem respondeu SAIR.
- Lembrar o cliente dos termos do WhatsApp e da LGPD (consentimento).

### Outros (fases anteriores)
- Pedidos Shopify → Omie e estoque.
- Manuais em PDF, consultados pela IA.
- E-mail marketing próprio por SMTP: campanhas, carrinho abandonado, pós-compra e reativação.
- **Montador estilo landing page** (`src/lib/email/blocos.ts`, `BlocosEditor.tsx`): blocos banner, destaque, título, texto, imagem, botão, imagem+texto, vitrine de produtos, cupom, divisor e espaço.
  - Fica em `EmailConteudo.blocos` e `estilo`; sem blocos, usa o modo texto simples.
  - As fotos sobem para `/app/data/email-imagens` e são servidas em `/api/email/img/<arquivo>` (rota pública).
- Carrinho abandonado aceita minutos (mínimo 5), tanto no E-mail quanto nas Automações (`minutosCarrinho`).
- **Várias contas de e-mail** (`email_contas`, tela E-mail › Contas de envio). Cada campanha e cada automação escolhe a conta; sem conta, usa o SMTP da loja em Integrações. A fila (`email_envios.conta_id`, `remetente_nome`) respeita os limites de cada conta.
- Integrações (credenciais criptografadas com `ENCRYPTION_KEY`): cartões por assunto em `/integracoes` (grupos em `integracoes/grupos.ts`); cada uma abre em `/integracoes/<id>`; nome/site/logo das lojas em `/integracoes/lojas`. O webhook da API oficial aceita a chave de mais apps (`appSecretsExtras`).
- Menu: a barra lateral rola quando não cabe; no celular, 4 atalhos + "Menu" com todos os módulos.

## Pendências e ideias em aberto
1. **Erro da Meta #10 ("Viewer cannot access the provided Paid Message Account")** ao enviar pela API oficial.
   - Provável causa: o número é cobrado pelo parceiro do outro CRM.
   - Conferir em Business Suite → Contas do WhatsApp → Parceiros.
   - Se o número for só dele: token de usuário do sistema com `whatsapp_business_messaging` e `whatsapp_business_management`, mais forma de pagamento no Gerenciador do WhatsApp.
2. Modelos de mensagem: **implementados, falta testar com a conta real da Meta** (preencher o WABA). Fora do escopo: status de entrega (webhook `statuses`) e modelos dentro das automações.
3. Construtor visual de fluxos: **feito** (sem ramificações; se precisarem de "se / senão", mudar o motor).
4. Comparar com o "Inteligência Bot" (o chatbot que usam hoje no número principal). Esperando prints do cliente.
5. Sistema de SEO (escopo não definido).
6. Orçamentos por e-mail: **feito** com Gmail + senha de app (as duas contas são @gmail.com). Falta conectar as contas reais em Integrações.
7. Documento das integrações: **feito** em `docs/conectar-integracoes.md`.
8. Versões de API e apps externos (visto em 12/2026): Google Ads `v21` (padrão do código) desligado em 05/08/2026; Meta `v21.0` sai em 21/01/2027; Shopify não cria mais app com token fixo desde 01/01/2026: **feito** — Integrações aceita Client ID + Client secret do app do Dev Dashboard (`tokenShopify`/`shopifyFetch` em `integrations/shopify.ts`, client credentials grant, token de 24 h renovado sozinho e de novo em 401; webhooks conferidos com o Client secret). Só funciona se o app e a loja estiverem na mesma organização do Dev Dashboard.

## Regras de trabalho
- Nunca commitar `.env`, tokens ou senhas, nem repetir credenciais em respostas.
- Nunca copiar código do ZapPro (licença proprietária).
- Apagar dados de produção só com confirmação explícita do Jesimiel.
- Textos da interface em pt-BR simples e neutros em gênero ("a pessoa responsável", não "o Maria").
- Layout acessível: alvos de toque com pelo menos 44 px, `label` em todo campo, cores da marca (`brand`, laranja `#E87722`).
