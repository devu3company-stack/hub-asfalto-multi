import Link from "next/link";
import { requireModule } from "@/lib/auth";
import { LOJAS } from "@/lib/lojas";
import { marcaDa } from "@/lib/email/envio";
import { PageHeader } from "@/components/ui";
import ActionForm from "@/components/ActionForm";
import { salvarLoja } from "../actions";

export const dynamic = "force-dynamic";

export default async function Lojas() {
  await requireModule("integracoes", "edit");
  const lojas = await Promise.all(LOJAS.map(async (l) => ({ id: l.id, ...(await marcaDa(l.id)) })));
  return (
    <>
      <Link href="/integracoes" className="text-sm font-semibold text-brand-text min-h-[44px] inline-flex items-center self-start">← Todas as integrações</Link>
      <PageHeader title="Lojas" subtitle="Nome, site e logo de cada loja nos e-mails e orçamentos." />
      <div className="grid lg:grid-cols-2 gap-4">
        {lojas.map((l) => (
          <ActionForm key={l.id} action={salvarLoja} label={`Salvar ${l.nome}`} className="card flex flex-col gap-3">
            <input type="hidden" name="loja" value={l.id} />
            <h2 className="font-semibold">{l.nome}</h2>
            <div><label htmlFor={`nome_${l.id}`} className="label">Nome</label><input id={`nome_${l.id}`} name="nome" defaultValue={l.nome} className="input" /></div>
            <div><label htmlFor={`site_${l.id}`} className="label">Site</label><input id={`site_${l.id}`} name="site" defaultValue={l.site} className="input" placeholder="https://" /></div>
            <div><label htmlFor={`logo_${l.id}`} className="label">Logo (link https de uma imagem PNG)</label><input id={`logo_${l.id}`} name="logo" defaultValue={l.logo.startsWith("http") ? l.logo : ""} className="input" placeholder="Em branco = logo da Asfalto Multi" /></div>
          </ActionForm>
        ))}
      </div>
    </>
  );
}
