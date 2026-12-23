CREATE TABLE "orcamentos" (
	"id" text PRIMARY KEY NOT NULL,
	"numero" serial NOT NULL,
	"loja" text DEFAULT 'asfaltomulti' NOT NULL,
	"status" text DEFAULT 'coletando' NOT NULL,
	"canal" text DEFAULT 'whatsapp' NOT NULL,
	"conexao_id" text,
	"chat" text,
	"dados" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"itens" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subtotal" double precision DEFAULT 0 NOT NULL,
	"desconto" double precision DEFAULT 0 NOT NULL,
	"frete" double precision DEFAULT 0 NOT NULL,
	"frete_info" text,
	"total" double precision DEFAULT 0 NOT NULL,
	"pendencias" text[] DEFAULT '{}' NOT NULL,
	"pdf" text,
	"negociacao_id" text,
	"decidido_por" text,
	"enviado_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orcamentos" ADD CONSTRAINT "orcamentos_decidido_por_users_id_fk" FOREIGN KEY ("decidido_por") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "orcamentos_numero_uq" ON "orcamentos" USING btree ("numero");--> statement-breakpoint
CREATE INDEX "orcamentos_chat_idx" ON "orcamentos" USING btree ("conexao_id","chat","status");