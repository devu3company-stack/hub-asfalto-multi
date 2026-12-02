ALTER TYPE "public"."role" ADD VALUE 'COMPRAS';--> statement-breakpoint
CREATE TABLE "compras_itens" (
	"id" text PRIMARY KEY NOT NULL,
	"pedido_id" text NOT NULL,
	"produto_id" text,
	"descricao" text NOT NULL,
	"unidade" text,
	"quantidade" double precision NOT NULL,
	"valor_unit" double precision DEFAULT 0 NOT NULL,
	"recebido" double precision DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compras_pedidos" (
	"id" text PRIMARY KEY NOT NULL,
	"loja" text DEFAULT 'asfaltomulti' NOT NULL,
	"fornecedor_id" text,
	"status" text DEFAULT 'aberto' NOT NULL,
	"previsao" timestamp with time zone,
	"observacao" text,
	"total" double precision DEFAULT 0 NOT NULL,
	"omie_id" text,
	"omie_numero" text,
	"omie_erro" text,
	"criado_por" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fornecedores" (
	"id" text PRIMARY KEY NOT NULL,
	"loja" text DEFAULT 'asfaltomulti' NOT NULL,
	"omie_id" text,
	"nome" text NOT NULL,
	"documento" text,
	"telefone" text,
	"email" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "producoes" (
	"id" text PRIMARY KEY NOT NULL,
	"loja" text DEFAULT 'asfaltomulti' NOT NULL,
	"produto_id" text NOT NULL,
	"quantidade" double precision NOT NULL,
	"data" timestamp with time zone DEFAULT now() NOT NULL,
	"lote" text,
	"observacao" text,
	"insumos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"omie_status" text DEFAULT 'pendente' NOT NULL,
	"omie_erro" text,
	"criado_por" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recebimento_itens" (
	"id" text PRIMARY KEY NOT NULL,
	"recebimento_id" text NOT NULL,
	"seq" integer NOT NULL,
	"codigo" text,
	"descricao" text NOT NULL,
	"unidade" text,
	"qtd_nota" double precision DEFAULT 0 NOT NULL,
	"qtd_recebida" double precision,
	"qtd_avaria" double precision DEFAULT 0 NOT NULL,
	"valor_unit" double precision DEFAULT 0 NOT NULL,
	"observacao" text,
	"produto_id" text
);
--> statement-breakpoint
CREATE TABLE "recebimentos" (
	"id" text PRIMARY KEY NOT NULL,
	"loja" text DEFAULT 'asfaltomulti' NOT NULL,
	"pedido_id" text,
	"fornecedor_id" text,
	"fornecedor_nome" text,
	"fornecedor_doc" text,
	"nf_numero" text,
	"nf_chave" text,
	"nf_emissao" timestamp with time zone,
	"nf_valor" double precision DEFAULT 0 NOT NULL,
	"xml" text,
	"status" text DEFAULT 'conferindo' NOT NULL,
	"fotos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"observacao" text,
	"conferido_por" text,
	"conferido_em" timestamp with time zone,
	"liberado_por" text,
	"liberado_em" timestamp with time zone,
	"omie_id_receb" text,
	"omie_status" text DEFAULT 'pendente' NOT NULL,
	"omie_erro" text,
	"criado_por" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receitas" (
	"id" text PRIMARY KEY NOT NULL,
	"produto_id" text NOT NULL,
	"itens" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receitas_produto_id_unique" UNIQUE("produto_id")
);
--> statement-breakpoint
ALTER TABLE "compras_itens" ADD CONSTRAINT "compras_itens_pedido_id_compras_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."compras_pedidos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compras_itens" ADD CONSTRAINT "compras_itens_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compras_pedidos" ADD CONSTRAINT "compras_pedidos_fornecedor_id_fornecedores_id_fk" FOREIGN KEY ("fornecedor_id") REFERENCES "public"."fornecedores"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compras_pedidos" ADD CONSTRAINT "compras_pedidos_criado_por_users_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "producoes" ADD CONSTRAINT "producoes_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "producoes" ADD CONSTRAINT "producoes_criado_por_users_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimento_itens" ADD CONSTRAINT "recebimento_itens_recebimento_id_recebimentos_id_fk" FOREIGN KEY ("recebimento_id") REFERENCES "public"."recebimentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimento_itens" ADD CONSTRAINT "recebimento_itens_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimentos" ADD CONSTRAINT "recebimentos_pedido_id_compras_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."compras_pedidos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimentos" ADD CONSTRAINT "recebimentos_fornecedor_id_fornecedores_id_fk" FOREIGN KEY ("fornecedor_id") REFERENCES "public"."fornecedores"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimentos" ADD CONSTRAINT "recebimentos_conferido_por_users_id_fk" FOREIGN KEY ("conferido_por") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimentos" ADD CONSTRAINT "recebimentos_liberado_por_users_id_fk" FOREIGN KEY ("liberado_por") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recebimentos" ADD CONSTRAINT "recebimentos_criado_por_users_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receitas" ADD CONSTRAINT "receitas_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "compras_itens_pedido_idx" ON "compras_itens" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "compras_pedidos_status_idx" ON "compras_pedidos" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fornecedores_loja_omie_uq" ON "fornecedores" USING btree ("loja","omie_id");--> statement-breakpoint
CREATE INDEX "fornecedores_doc_idx" ON "fornecedores" USING btree ("documento");--> statement-breakpoint
CREATE INDEX "producoes_data_idx" ON "producoes" USING btree ("data");--> statement-breakpoint
CREATE INDEX "recebimento_itens_rec_idx" ON "recebimento_itens" USING btree ("recebimento_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recebimentos_chave_uq" ON "recebimentos" USING btree ("nf_chave");--> statement-breakpoint
CREATE INDEX "recebimentos_status_idx" ON "recebimentos" USING btree ("status","created_at");