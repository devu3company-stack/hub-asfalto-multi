import Link from "next/link";
import { requireModule } from "@/lib/auth";
import { INTEGRACOES as PROVIDERS } from "@/lib/integrations/providers";
import { listIntegrations } from "@/lib/integrations/store";
import { PageHeader, Badge } from "@/components/ui";
import { Icon } from "@/components/Icons";
import { LOJAS } from "@/lib/lojas";
import { GRUPOS, grupoDe } from "./grupos";
import { statusDe } from "./status";

export const dynamic = "force-dynamic";

export default async function Integracoes() {
  await requireModule("integracoes", "edit");
  const rows = await listIntegrations();
  const itens = PROVIDERS.map((def) => ({ def, row: rows.find((r) => r.provider === def.id) }));
  const conectadas = itens.filter((i) => i.row?.status === "ok").length;
  const comErro = itens.filter((i) => i.row?.status === "erro");

  return (
    <>
      <PageHeader title="Integrações" subtitle="Toque num cartão para conectar ou mudar. As chaves ficam criptografadas e nunca aparecem de novo na tela.">
        <Badge tone="green">{conectadas} conectadas</Badge>
        {comErro.length > 0 && <Badge tone="red">{comErro.length} com erro</Badge>}
      </PageHeader>

      {GRUPOS.map((g) => {
        const doGrupo = itens.filter((i) => grupoDe(i.def.id).id === g.id);
        if (!doGrupo.length) return null;
        return (
          <section key={g.id} aria-labelledby={`grupo-${g.id}`} className="flex flex-col gap-3">
            <h2 id={`grupo-${g.id}`} className="font-display font-bold text-lg flex items-center gap-2">
              <Icon name={g.icone} />{g.titulo}
            </h2>
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {doGrupo.map(({ def, row }) => (
                <Link key={def.id} href={`/integracoes/${encodeURIComponent(def.id)}`}
                  className={`card flex flex-col gap-3 hover:border-brand transition-colors border ${row?.status === "erro" ? "border-[#E8B4AE]" : "border-transparent"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-semibold leading-snug">{def.name}</h3>
                    <span className="shrink-0">{statusDe(row)}</span>
                  </div>
                  <p className="text-sm text-graphite-muted line-clamp-2">{def.description}</p>
                  {row?.status === "erro" && row.lastError && <p className="text-xs text-[#A0261C] line-clamp-2">{row.lastError}</p>}
                  <span className="mt-auto text-sm font-semibold text-brand-text">{row ? "Ver e alterar" : "Conectar"} →</span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}

      <section aria-labelledby="grupo-lojas" className="flex flex-col gap-3">
        <h2 id="grupo-lojas" className="font-display font-bold text-lg flex items-center gap-2"><Icon name="painel" />Lojas</h2>
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          <Link href="/integracoes/lojas" className="card flex flex-col gap-3 hover:border-brand transition-colors border border-transparent">
            <h3 className="font-semibold">Nome, site e logo</h3>
            <p className="text-sm text-graphite-muted">Como {LOJAS.map((l) => l.nome).join(" e ")} aparecem nos e-mails e orçamentos.</p>
            <span className="mt-auto text-sm font-semibold text-brand-text">Ver e alterar →</span>
          </Link>
        </div>
      </section>
    </>
  );
}
