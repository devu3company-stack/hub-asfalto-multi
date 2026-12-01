# Como conectar cada integração

Guia para quem administra o hub. Os campos e telas do hub foram conferidos no código em 01/12/2026.
Os nomes de menus dos outros sistemas (Omie, Shopify, Meta, Google etc.) mudam com o tempo: se um caminho não bater, procure pelo nome do item.
Nenhuma conexão deste guia foi testada com contas reais ao escrevê-lo.

## Antes de começar

- Entre como **administrador** e abra **Integrações**. Só o perfil administrador vê essa tela.
- Cada cartão salva e já testa a conexão. O selo mostra **Conectado**, **Com erro** (com o motivo) ou **Não testado**.
- As chaves ficam criptografadas e não aparecem de novo. Campo em branco mantém o valor salvo; para apagar tudo, use **Desconectar**.
- **Omie, Shopify e e-mail (SMTP) são por loja**: há um cartão para a Asfalto Multi e outro para a Loja do Asfalto.
- Nunca mande chaves ou senhas por WhatsApp ou e-mail, e não as coloque no repositório.

| Integração | Onde conecta | Para que serve |
| --- | --- | --- |
| [Lojas](#lojas) | Integrações | Nome, site e logo nos e-mails |
| [Omie](#omie-erp) | Integrações (por loja) | Pedidos, clientes, estoque, financeiro |
| [Shopify](#shopify) | Integrações (por loja) e Pedidos | Pedidos, produtos, estoque, carrinhos |
| [E-mail (SMTP)](#e-mail-smtp) | Integrações e E-mail › Contas de envio | Campanhas e automações |
| [Melhor Envio](#melhor-envio) | Integrações | Cotação de frete (opcional) |
| [WhatsApp por QR code](#whatsapp-por-qr-code) | WhatsApp › Meu WhatsApp | Número comum de cada pessoa |
| [WhatsApp API oficial](#whatsapp-api-oficial-meta) | Integrações e WhatsApp › Configurar | Número oficial e modelos de mensagem |
| [IA](#ia-do-atendente) | Integrações e WhatsApp › Configurar | Atendente automático e rascunhos de orçamento |
| [Google Ads](#google-ads) | Integrações | Só teste de conexão por enquanto |
| [RD Station](#rd-station) | Funil de vendas › Configurar funil | Importar funis, negociações e leads |
| [Formulário do site](#formulário-do-site) | E-mail › Contatos | Cadastro de contatos pelo site |
| [Públicos de anúncio](#públicos-de-anúncio-meta-e-google) | Automações › Públicos | Listas para remarketing |

## Lojas

Em **Integrações › Lojas**, preencha nome, site e logo (link `https://` de uma imagem PNG) de cada loja.

## Omie ERP

1. No Omie de **cada loja**, abra a área de aplicativos / integrações (Configurações › Aplicativos) e copie a **App Key** e o **App Secret**.
2. No hub, em **Integrações**, cole no cartão **Omie ERP** daquela loja e salve.
3. Em **Pedidos**, na configuração de cada loja, escolha: para qual Omie vão os pedidos, o envio (automático ou não), a conta corrente, a categoria de receita e a atualização de estoque.

Teste: a mensagem **Conectado ao Omie.** aparece ao salvar.

## Shopify

> **Atenção:** desde 01/01/2026 a Shopify não deixa criar novos "apps personalizados antigos" pelo admin da loja. Os que já existiam continuam funcionando.
> Apps novos, criados no Dev Dashboard, usam um token que expira, e **o hub hoje só aceita o token fixo** (`shpat_...`).
> Se a loja ainda não tem um app antigo com esse token, a conexão precisa de um ajuste no hub antes.
> ([aviso da Shopify na comunidade de desenvolvedores](https://community.shopify.dev/t/starting-january-1-2026-you-will-not-be-able-to-create-new-legacy-custom-apps-this-will-not-impact-any-existing-apps/26798))

Para uma loja que **já tem** o app personalizado:

1. No admin da loja, abra **Configurações › Apps › Desenvolver apps** e escolha o app.
2. Confira as permissões da Admin API:
   - `read_orders`, `read_customers`, `read_products`, `read_inventory`, `read_locations`
   - `write_inventory` (para o hub atualizar o estoque da loja)
   - `read_all_orders`, se precisar trazer pedidos com mais de 60 dias
3. No hub, preencha no cartão **Shopify** da loja:
   - **Loja:** `minhaloja.myshopify.com`
   - **Token da Admin API:** `shpat_...`
   - **Segredo dos webhooks:** a chave secreta da API do mesmo app (é com ela que a Shopify assina os avisos criados pelo hub)
   - **Versão da API:** opcional. Em branco, usa `2025-01`; vale conferir na Shopify qual é a versão atual
4. Salve. Depois abra **Pedidos** e, em **Webhooks da Shopify**, toque em **Criar webhooks** (pedidos novos e atualizados, carrinhos novos e atualizados).

Se os webhooks forem cadastrados à mão, o endereço está no próprio cartão (`.../api/webhooks/shopify`) e o segredo é o que a Shopify mostrar nessa tela.

Teste: faça um pedido de teste e confira se ele aparece em **Pedidos**.

### Checkout abandonado

É o que o hub chama de "carrinho abandonado": quem começou a finalizar a compra, deixou e-mail ou telefone e não pagou.
Em **Automações › Checkouts abandonados** dá para ver se a Shopify está avisando o hub, puxar os de hoje e acompanhar o que cada um recebeu.

> A Shopify anunciou que, em apps personalizados, o link do carrinho passa a exigir acesso aos dados protegidos do cliente (nome, e-mail, telefone e endereço) a partir de **01/01/2027** ([documentação](https://shopify.dev/docs/api/admin-rest/latest/resources/abandoned-checkouts)). Confira esse acesso no app da loja.

## E-mail (SMTP)

1. Crie a caixa de e-mail no seu provedor. Na Hostinger: servidor `smtp.hostinger.com`, porta `465`.
2. No cartão **E-mail marketing — servidor de envio (SMTP)** da loja, preencha servidor, porta, e-mail completo e senha.
3. Informe os **limites por hora e por dia** do seu plano. Na dúvida, deixe 80 por hora.
4. Para ter mais de um remetente (por exemplo, um por vendedor), cadastre em **E-mail marketing › Contas de envio**. Cada campanha e automação escolhe a conta; sem escolha, sai pelo servidor da loja.

Para os e-mails não caírem no spam, configure **SPF, DKIM e DMARC** do domínio no painel de DNS, com os valores que o provedor de e-mail indicar.

## Melhor Envio

Opcional: o hub já cota com as tabelas próprias das transportadoras (**Fretes**).

1. No Melhor Envio, abra **Integrações › Permissões de acesso** e gere um token.
2. No cartão **Fretes — Melhor Envio**, informe token, um e-mail técnico e o CEP de origem.
3. Só para testes: escreva `sim` em **Ambiente de testes?** e use um token do ambiente de testes (sandbox).

## WhatsApp por QR code

Não usa chaves. Cada pessoa conecta o próprio número:

1. Abra **WhatsApp › Meu WhatsApp** e toque em **Conectar meu WhatsApp**.
2. No celular: WhatsApp › **Aparelhos conectados** › **Conectar aparelho** e leia o QR.
3. Ligue **IA e automações** só nos números em que o hub deve responder sozinho.

O administrador pode conectar o número de outra pessoa na mesma tela. Em **WhatsApp › Configurar**, escolha o **número dos avisos do sistema**.

Conexões por QR code não são oficiais: envio em volume pode bloquear o número. Use o ritmo **Seguro** nos disparos.

Se a tela mostrar o serviço como indisponível, confira se o container `whatsapp` está no ar na VPS.

## WhatsApp API oficial (Meta)

### 1. No painel da Meta

1. Em **Meta for Developers**, crie (ou abra) o app e adicione o produto **WhatsApp**.
2. No **Gerenciador do WhatsApp**, confira o número, a verificação da empresa e a **forma de pagamento**.
3. Em **Configurações do negócio › Usuários do sistema**, gere um **token permanente** com as permissões `whatsapp_business_messaging` e `whatsapp_business_management`, dando a esse usuário acesso à conta do WhatsApp.
4. Anote: **ID do número de telefone**, **ID da conta do WhatsApp Business (WABA)** e a **chave secreta do app** (Configurações › Básico).

### 2. No hub

1. No cartão **WhatsApp — API oficial (Meta)**, preencha os IDs, o token, a chave secreta e invente um **token de verificação**.
2. **Versão da API:** em branco, o hub usa `v21.0`, que a Meta retira em **21/01/2027**. Preencha uma versão mais nova (confira na [lista de versões da Meta](https://developers.facebook.com/docs/graph-api/changelog/versions)) e salve para testar.
3. Na Meta, em **WhatsApp › Configuração › Webhook**, cole a URL mostrada no cartão (`.../api/webhooks/whatsapp-oficial`) e o mesmo token de verificação. Assine o campo **messages**.
4. Em **WhatsApp › Configurar**, cadastre cada número e quem usa. Se um número for de **outra conta (WABA)**, informe o ID dela no cadastro do número.

### 3. Se o número também é usado em outro sistema

A Meta aceita um endereço de webhook por app. Cadastre o do hub e coloque o endereço antigo em **Repassar os avisos da Meta para outro sistema**.

### 4. Modelos de mensagem (templates)

Depois de 24 horas sem mensagem do cliente (ou na primeira mensagem), a API oficial só envia **modelo aprovado**.

1. Crie o modelo no **Gerenciador do WhatsApp › Modelos de mensagem** e espere a aprovação.
2. Na conversa (ou em **Nova**), toque em **Enviar modelo aprovado**, preencha os campos e envie.
3. Em **Disparos em massa**, escolha **Modelo aprovado**, o número oficial e o modelo. Os campos aceitam `{{primeiro_nome}}`, `{{empresa}}` e colunas da planilha.
4. Em modelos de marketing, inclua no texto a instrução para sair (**responda SAIR**).

A lista de modelos é atualizada a cada 2 minutos. O hub envia modelos com texto, cabeçalho de texto, foto, vídeo ou PDF, botões de resposta, telefone e link.
**Não envia:** códigos de verificação, localização, carrossel, oferta por tempo limitado, catálogo, formulário e botão de copiar código.
A Meta cobra por modelo, conforme a categoria. Nos disparos, **Enviado** significa que a Meta aceitou; falhas de entrega posteriores não aparecem no hub. **Conferir (pode ter saído)** aparece quando a Meta não respondeu: confirme com o cliente, porque o hub não reenvia esses contatos.

### Erros comuns

| Mensagem | O que conferir |
| --- | --- |
| `#10 ... Paid Message Account` | O token não alcança a conta que paga as mensagens. No Business Manager, atribua a conta do WhatsApp ao usuário do sistema (ativos), confira a forma de pagamento e quem aparece em **Contas do WhatsApp › Parceiros** (o parceiro do outro CRM pode ser quem paga). |
| Fora da janela de 24h | Envie um modelo aprovado. |
| Modelo não existe nesta conta | ID da WABA do número e idioma do modelo. |
| A Meta não listou os modelos | ID da WABA e permissão `whatsapp_business_management`. |
| Mensagens não chegam no hub | URL do webhook, campo `messages` assinado, chave secreta do app e a data do **último aviso da Meta** em WhatsApp › Configurar. |

## IA do atendente

1. Crie a chave no provedor escolhido: Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google) ou outra compatível com a API da OpenAI (informe também a URL base e o modelo).
2. Salve no cartão correspondente em **Integrações**. O campo **Modelo** é opcional nas três primeiras.
3. Em **WhatsApp › Configurar**, escolha a **IA que responde** e escreva as instruções.
4. Ligue a IA em cada número desejado.

O uso é cobrado pelo provedor. As mensagens da conversa são enviadas a ele para gerar a resposta: considere isso na política de privacidade (LGPD).

## Google Ads

Hoje o hub só **testa** a conexão; ainda não há tela com relatório de campanhas.

1. Pegue o **Developer Token** na Central de API da conta gerente (MCC).
2. No Google Cloud, crie o **Client ID** e o **Client Secret** OAuth e gere um **Refresh Token** com o escopo do Google Ads.
3. Preencha também o ID da conta e, se o acesso for pela MCC, o ID dela.
4. **Versão da API:** em branco, o hub usa `v21`, que o [Google desligou em 05/08/2026](https://developers.google.com/ads/blog/posts/2026/06/google-ads-api-v21-sunset-reminder). Preencha uma versão ativa, conforme as [datas de desativação](https://developers.google.com/google-ads/api/docs/sunset-dates).

## RD Station

- **CRM:** em **Funil de vendas › Configurar funil › Trazer do RD Station**, cole o token (RD Station CRM › seu nome › Perfil › Token da API) e toque em **Importar do RD Station CRM**. O token não fica salvo. Pode repetir: não duplica.
- **Marketing:** exporte a base de leads em CSV no RD e importe em **E-mail marketing › Contatos › Importar planilha**.

## Formulário do site

Em **E-mail marketing › Contatos › Formulário para o site**, copie o código e cole no site (Elementor: widget HTML). Mantenha a caixa de aceite: sem ela o cadastro é recusado.

## Públicos de anúncio (Meta e Google)

Não há conexão automática. Em **Automações › Públicos de anúncio**, baixe a lista e envie:

- **Meta:** Gerenciador de Anúncios › Públicos › Público personalizado › Lista de clientes.
- **Google Ads:** Gerenciador de público-alvo › Lista de clientes.

O arquivo tem dados pessoais: apague depois de enviar.
