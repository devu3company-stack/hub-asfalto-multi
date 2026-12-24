CREATE TABLE "omie_clientes" (
	"id" text PRIMARY KEY NOT NULL,
	"loja" text NOT NULL,
	"codigo" text NOT NULL,
	"documento" text,
	"nome" text NOT NULL,
	"email" text,
	"telefones" text[] DEFAULT '{}' NOT NULL,
	"cep" text,
	"cidade" text,
	"uf" text,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"vendedor_codigo" text,
	"vendedor_email" text,
	"inativo" boolean DEFAULT false NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "omie_clientes_doc_idx" ON "omie_clientes" USING btree ("documento");--> statement-breakpoint
CREATE INDEX "omie_clientes_email_idx" ON "omie_clientes" USING btree ("email");