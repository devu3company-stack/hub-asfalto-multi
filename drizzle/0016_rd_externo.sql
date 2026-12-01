ALTER TABLE "crm_negociacoes" ADD COLUMN "externo_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "crm_neg_externo_idx" ON "crm_negociacoes" USING btree ("externo_id");