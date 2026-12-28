CREATE TABLE "omie_vendas" (
	"id" text PRIMARY KEY NOT NULL,
	"loja" text NOT NULL,
	"codigo_pedido" text NOT NULL,
	"etapa" text,
	"cliente_codigo" text,
	"data" timestamp with time zone,
	"produto_omie" text NOT NULL,
	"quantidade" double precision NOT NULL,
	"valor_unit" double precision NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "omie_vendas_prod_idx" ON "omie_vendas" USING btree ("loja","produto_omie");--> statement-breakpoint
CREATE INDEX "omie_vendas_cli_idx" ON "omie_vendas" USING btree ("cliente_codigo");