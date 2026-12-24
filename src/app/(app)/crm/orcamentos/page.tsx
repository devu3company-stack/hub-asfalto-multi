import Link from "next/link";
import { requireModule } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PageHeader, Badge } from "@/components/ui";
import ActionForm from "@/components/ActionForm";
import { configsOrcamento, listarOrcamentos } from "@/lib/orcamentos";
import { STATUS_ORCAMENTO, brl } from "@/lib/orcamentos/config";
import { numeroExibido, numeroFormatado } from "@/lib/orcamentos/pdf";
import { nomeLoja } from "@/lib/lojas";
import { decidir, enviar, recalcular } from "./actions";

export const dynamic = "force-dynamic";

const TOM: Record<string, "green" | "orange" | "red" | "gray" | "blue" | "yellow"> = {
  coletando: "blue", aprovacao: "yellow", enviado: "orange", aceito: "green", recusado: "red", descartado: "gray",
};
const FILTROS = [["", "Todos"], ["aprovacao", "Aguardando aprovação"], ["coletando", "Coletando"], ["enviado", "Enviados"], ["aceito", "Aceitos"]] as const;

export default async function Orcamentos({ searchParams }: { searchParams: { s?: string } }) {
  const u = await requireModule("crm");
  const editor = can(u.role, "crm", "edit");
  const admin = can(u.role, "integracoes", "edit");
  const [lista, cfgs] = await Promise.all([listarOrcamentos(searchParams.s || undefined), configsOrcamento()]);
  const cfg = { ligado: cfgs.some((c) => c.ligado), modo: cfgs.some((c) => c.ligado && c.modo === "aprovar") ? "aprovar" : "automatico" };
  return (
    <>
      <PageHeader title="Orçamentos" subtitle="Feitos pelo agente no WhatsApp: ele pergunta o que falta, o hub calcula preço, estoque e frete e gera o PDF.">
        <div className="flex flex-wrap gap-2">
          <Link href="/crm" className="btn-outline">Funil de vendas</Link>
          {admin && <Link href="/crm/orcamentos/config" className="btn-outline">Configurar agente</Link>}
        </div>
      </PageHeader>

      {!cfg.ligado && (
        <p className="card text-sm bg-[#FFF8E6]">
          O agente de orçamento está desligado.{admin ? <> Ligue e escolha os produtos em <Link href="/crm/orcamentos/config" className="underline font-semibold">Configurar agente</Link>.</> : " Peça para um administrador ligar."}
        </p>
      )}
      {cfg.ligado && cfg.modo === "aprovar" && (
        <p className="card text-sm">Modo atual: <strong>todo orçamento passa pelo vendedor</strong> antes de ir para o cliente. Confira e toque em Enviar.</p>
      )}

      <nav className="flex flex-wrap gap-2" aria-label="Filtrar orçamentos">
        {FILTROS.map(([v, r]) => (
          <Link key={v} href={v ? `/crm/orcamentos?s=${v}` : "/crm/orcamentos"} className={`btn-outline h-11 ${(searchParams.s ?? "") === v ? "bg-graphite text-white border-graphite" : ""}`}>{r}</Link>
        ))}
      </nav>

      {!lista.length ? <p className="card text-sm text-graphite">Nenhum orçamento ainda.</p> : (
        <ul className="flex flex-col gap-3">
          {lista.map((o) => (
            <li key={o.id} className="card flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-display font-bold">Nº {numeroFormatado(o.numero)}</span>
                <span className="text-xs rounded-full bg-surface px-2 py-0.5">{nomeLoja(o.loja)}</span>
                {o.dados.omie && <span className="text-xs rounded-full bg-[#E8F0FB] text-[#1D4E89] px-2 py-0.5">Omie nº {numeroExibido(o.numero, o.dados.omie.numero)}</span>}
                <Badge tone={TOM[o.status] ?? "gray"}>{STATUS_ORCAMENTO[o.status] ?? o.status}</Badge>
                <span className="text-sm text-graphite">{o.dados.nome || o.chat || o.dados.email || "Cliente"}{o.chat ? ` · ${o.chat}` : ""}{o.canal === "email" ? ` · por e-mail (${o.dados.email})` : ""}</span>
                {o.dados.clienteOmie && <span className="text-xs rounded-full bg-[#E8F5EC] text-[#1B6B3A] px-2 py-0.5">Já é cliente no Omie{o.dados.clienteOmie.tags.length ? ` · ${o.dados.clienteOmie.tags.join(", ")}` : ""}</span>}
                <span className="ml-auto font-bold">{o.total ? brl(o.total) : ""}</span>
              </div>
              {o.itens.length > 0 && (
                <p className="text-sm">
                  {o.itens.map((i) => `${i.quantidade} ${(i.unidade ?? "un").toLowerCase()} · ${i.descricao}`).join("; ")}
                  {" · "}{o.dados.entrega === "retirada" ? "retirada" : o.frete ? `frete ${brl(o.frete)}${o.freteInfo ? ` (${o.freteInfo})` : ""}` : "frete a confirmar"}
                </p>
              )}
              {o.status === "coletando" && (
                <p className="text-sm text-graphite">Já tem: {[o.dados.produtoId && "produto", (o.dados.quantidade || o.dados.areaM2) && "quantidade", o.dados.cep && "CEP", o.dados.entrega === "retirada" && "retirada", o.dados.nome && "nome", o.dados.email && "e-mail"].filter(Boolean).join(", ") || "nada ainda"}.</p>
              )}
              {o.pendencias.length > 0 && o.status === "aprovacao" && (
                <ul className="text-sm text-[#7A5A00] list-disc pl-5">{o.pendencias.map((p) => <li key={p}>{p}</li>)}</ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {o.pdf && <a href={`/api/orcamentos/${o.id}/pdf`} target="_blank" rel="noopener" className="btn-outline h-11">Ver PDF</a>}
                {o.chat && <Link href={`/whatsapp?chat=${encodeURIComponent(o.chat)}`} className="btn-outline h-11">Abrir conversa</Link>}
                {o.canal === "email" && o.dados.email && <a href={`mailto:${o.dados.email}`} className="btn-outline h-11 inline-flex items-center">Escrever e-mail</a>}
                {editor && o.status === "aprovacao" && o.pdf && (
                  <ActionForm action={enviar} label="Enviar ao cliente" busy="Enviando..." className="flex items-center gap-2">
                    <input type="hidden" name="id" value={o.id} />
                  </ActionForm>
                )}
                {editor && (o.status === "aprovacao" || o.status === "enviado") && o.itens.length > 0 && (
                  <ActionForm action={recalcular} label="Recalcular" busy="Calculando..." className="flex items-center gap-2">
                    <input type="hidden" name="id" value={o.id} />
                  </ActionForm>
                )}
                {editor && o.status === "enviado" && (
                  <>
                    <form action={decidir}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="acao" value="aceito" /><button className="btn-outline h-11">Cliente aceitou</button></form>
                    <form action={decidir}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="acao" value="recusado" /><button className="btn-outline h-11">Recusou</button></form>
                  </>
                )}
                {editor && ["coletando", "aprovacao"].includes(o.status) && (
                  <form action={decidir}><input type="hidden" name="id" value={o.id} /><input type="hidden" name="acao" value="descartar" /><button className="text-sm text-[#A0261C] font-semibold min-h-[44px] px-2">Descartar</button></form>
                )}
                <span className="text-xs text-graphite-muted ml-auto">{o.createdAt.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
