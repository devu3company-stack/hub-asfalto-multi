import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { garantirFunil, motivosPerda } from "@/lib/crm";
import { PageHeader } from "@/components/ui";
import ActionForm from "@/components/ActionForm";
import { importarRd, salvarFunil, salvarLeadAuto, salvarMotivos } from "../actions";
import { progressoRd } from "@/lib/rdstation";
import { getSetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function ConfigCrm() {
  await requireModule("crm", "edit");
  const funis = await garantirFunil();
  const etapas = await Promise.all(funis.map((f) => db.query.crmEtapas.findMany({ where: eq(schema.crmEtapas.funilId, f.id), orderBy: asc(schema.crmEtapas.ordem) })));
  const motivos = await motivosPerda();
  const leadAuto = (await getSetting("crm.leadAutomatico")) !== "nao";
  const rd = await progressoRd();
  const hora = (d?: string) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "");
  return (
    <>
      <PageHeader title="Configurar funil"><Link href="/crm" className="btn-outline h-9 px-4">Voltar ao funil</Link></PageHeader>
      <section className="card flex flex-col gap-3 border-l-4 border-l-[#2563EB]">
        <h2 className="font-display font-bold text-lg">Trazer do RD Station</h2>
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="flex flex-col gap-3">
            <p className="text-sm text-graphite">
              <strong>Negociações e contatos do RD Station CRM</strong>: traz os funis com as mesmas etapas, as negociações (contato, empresa, valor, fonte, ganha/perdida e motivo)
              e a pessoa responsável (quando o e-mail dela é o mesmo de um usuário do hub). Pode rodar de novo: o que já veio é atualizado, nada se duplica.
            </p>
            <p className="text-xs text-graphite-muted">O token fica em RD Station CRM › seu nome (canto de cima) › Perfil › Token da API. Ele é usado só durante a importação e não fica salvo.</p>
            <ActionForm action={importarRd} label="Importar do RD Station CRM" busy="Conferindo o token...">
              <div><label htmlFor="rd-token" className="label">Token da API do RD Station CRM</label>
                <input id="rd-token" name="token" type="password" autoComplete="off" className="input" required /></div>
              <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="contatos" value="1" defaultChecked className="w-5 h-5 accent-[#E87722]" />
                Também colocar os contatos com e-mail na base do E-mail marketing (etiqueta &quot;rd-crm&quot;)</label>
            </ActionForm>
            {rd && (
              <div role="status" className={`text-sm rounded-xl p-3 ${rd.status === "erro" ? "bg-[#FBEAEA] text-[#A0261C]" : rd.status === "ok" ? "bg-[#E9F6EE] text-[#1E6B3A]" : "bg-[#FFF4EC]"}`}>
                <strong>{rd.status === "rodando" ? `Importando… ${rd.etapa}` : rd.status === "ok" ? "Última importação concluída" : "A última importação parou"}</strong>
                {" — "}{rd.negociacoes}{rd.total ? ` de ${rd.total}` : ""} negociações ({rd.novas} novas), {rd.contatos} contatos. Começou {hora(rd.inicio)}{rd.fim ? `, terminou ${hora(rd.fim)}` : ""}.
                {rd.erro && <span className="block mt-1">{rd.erro}</span>}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2 text-sm text-graphite">
            <p><strong>Leads do RD Station Marketing</strong>: no RD Marketing, vá em <em>Contatos › Base de Leads</em>, escolha a segmentação e clique em <em>Exportar</em> (sai uma planilha .csv).</p>
            <p>Depois, no hub, em <Link href="/email/contatos" className="font-semibold text-brand-text underline">E-mail marketing › Contatos</Link>, use <em>Importar planilha</em>: o hub reconhece as colunas do RD (e-mail, nome, celular, cidade, estado e tags).</p>
            <p className="text-xs text-graphite-muted">Use a etiqueta &quot;rd-marketing&quot; na importação para separar esses leads depois.</p>
          </div>
        </div>
      </section>
      <div className="grid lg:grid-cols-2 gap-4">
        {funis.map((f, i) => (
          <section key={f.id} className="card flex flex-col gap-3">
            <ActionForm action={salvarFunil} label="Salvar funil">
              <input type="hidden" name="funilId" value={f.id} />
              <div><label htmlFor={`n_${f.id}`} className="label">Nome do funil</label><input id={`n_${f.id}`} name="nomeFunil" defaultValue={f.nome} className="input" /></div>
              <div><label htmlFor={`e_${f.id}`} className="label">Etapas (uma por linha, na ordem)</label>
                <textarea id={`e_${f.id}`} name="etapas" rows={7} defaultValue={etapas[i].map((e) => e.nome).join("\n")} className="input h-auto py-2" /></div>
            </ActionForm>
          </section>
        ))}
        <section className="card flex flex-col gap-3">
          <h2 className="font-display font-bold text-lg">Novo funil</h2>
          <ActionForm action={salvarFunil} label="Criar funil" reset>
            <div><label htmlFor="nf" className="label">Nome</label><input id="nf" name="nomeFunil" className="input" placeholder="Ex.: Prefeituras e licitações" /></div>
            <div><label htmlFor="ne" className="label">Etapas (uma por linha)</label><textarea id="ne" name="etapas" rows={5} className="input h-auto py-2" placeholder={"Sem contato\nContato feito\nProposta enviada\nFechamento"} /></div>
          </ActionForm>
        </section>
        <section className="card flex flex-col gap-3">
          <h2 className="font-display font-bold text-lg">Lead automático pelo WhatsApp</h2>
          <p className="text-sm text-graphite">Quando o cliente manda um CPF ou CNPJ válido numa conversa sem negociação aberta, o Hub cria o lead na primeira etapa do funil principal. Para CNPJ, o nome da empresa vem da Receita.</p>
          <ActionForm action={salvarLeadAuto} label="Salvar" className="flex flex-wrap items-center gap-3">
            <select name="ligado" aria-label="Lead automático" defaultValue={leadAuto ? "sim" : "nao"} className="input h-10 w-48"><option value="sim">Ligado</option><option value="nao">Desligado</option></select>
          </ActionForm>
        </section>
        <section className="card flex flex-col gap-3">
          <h2 className="font-display font-bold text-lg">Motivos de perda</h2>
          <ActionForm action={salvarMotivos} label="Salvar motivos">
            <textarea name="motivos" rows={8} aria-label="Motivos de perda, um por linha" defaultValue={motivos.join("\n")} className="input h-auto py-2" />
          </ActionForm>
        </section>
      </div>
    </>
  );
}
