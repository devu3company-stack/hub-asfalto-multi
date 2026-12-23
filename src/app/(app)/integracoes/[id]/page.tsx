import Link from "next/link";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { INTEGRACOES as PROVIDERS } from "@/lib/integrations/providers";
import { getConfig, listIntegrations } from "@/lib/integrations/store";
import { PageHeader } from "@/components/ui";
import IntegrationForm from "../IntegrationForm";
import { disconnect } from "../actions";
import { statusDe } from "../status";

export const dynamic = "force-dynamic";

export default async function Integracao({ params }: { params: { id: string } }) {
  await requireModule("integracoes", "edit");
  const id = decodeURIComponent(params.id);
  const def = PROVIDERS.find((p) => p.id === id);
  if (!def) notFound();
  const row = (await listIntegrations()).find((r) => r.provider === def.id);
  const cfg = row ? (await getConfig(def.id)) ?? {} : {};
  // Só valores não secretos vão para a tela.
  const values: Record<string, string> = {};
  for (const f of def.fields) if (!f.secret && cfg[f.key]) values[f.key] = cfg[f.key];
  const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "") || "https://SEU-HUB";

  return (
    <>
      <Link href="/integracoes" className="text-sm font-semibold text-brand-text min-h-[44px] inline-flex items-center self-start">← Todas as integrações</Link>
      <PageHeader title={def.name} subtitle={def.description}>
        {statusDe(row)}
        {row && (
          <form action={disconnect}>
            <input type="hidden" name="provider" value={def.id} />
            <button className="btn-outline text-[#A0261C]">Desconectar</button>
          </form>
        )}
      </PageHeader>
      <section className="card flex flex-col gap-4">
        {row?.status === "erro" && row.lastError && <p className="text-sm text-[#A0261C]">Último erro: {row.lastError}</p>}
        <IntegrationForm def={def} saved={Boolean(row)} values={values} />
        {def.docs && <a href={def.docs} target="_blank" rel="noreferrer" className="text-sm font-semibold text-brand-text self-start">Documentação da {def.name.split(" ")[0]}</a>}
      </section>
      {def.id.startsWith("shopify") && (
        <section className="card text-sm flex flex-col gap-1">
          <h2 className="font-semibold">Webhook para cadastrar na Shopify</h2>
          <code className="break-all text-xs">{appUrl}/api/webhooks/shopify</code>
          {!cfg.webhookSecret && <p className="text-xs text-graphite-muted">Defina o segredo dos webhooks acima antes de cadastrar.</p>}
        </section>
      )}
      {def.id === "whatsapp_oficial" && (
        <section className="card text-sm flex flex-col gap-1">
          <h2 className="font-semibold">No app da Meta, em WhatsApp › Configuração › Webhook</h2>
          <p className="text-xs">URL de retorno:</p>
          <code className="break-all text-xs">{appUrl}/api/webhooks/whatsapp-oficial</code>
          <p className="text-xs">Token de verificação: o mesmo do campo acima. Depois assine o campo <b>messages</b>.</p>
        </section>
      )}
    </>
  );
}
