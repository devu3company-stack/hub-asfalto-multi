import { desc, eq, inArray } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import LerChave from "./LerChave";
import { novoRecebimento } from "../../actions";

export const dynamic = "force-dynamic";
const dia = (d: Date | null) => (d ? d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }) : "—");

export default async function NovoRecebimento({ searchParams }: { searchParams: { pedido?: string } }) {
  const user = await requireModule("compras", "edit");
  const P = schema.comprasPedidos, F = schema.fornecedores;
  const pedidos = await db.select({ id: P.id, numero: P.omieNumero, previsao: P.previsao, fornecedor: F.nome }).from(P).leftJoin(F, eq(F.id, P.fornecedorId))
    .where(inArray(P.status, ["aberto", "no_omie", "parcial"])).orderBy(desc(P.createdAt)).limit(100);
  const SelPedido = ({ id }: { id: string }) => (
    <div>
      <label htmlFor={id} className="label">Pedido de compra <span className="font-normal text-graphite-muted">(opcional)</span></label>
      <select id={id} name="pedidoId" defaultValue={searchParams.pedido ?? ""} className="input">
        <option value="">Ligar sozinho pelo fornecedor</option>
        {pedidos.map((p) => <option key={p.id} value={p.id}>{p.fornecedor ?? "Fornecedor"}{p.numero ? ` · nº ${p.numero}` : ""} · previsão {dia(p.previsao)}</option>)}
      </select>
    </div>
  );
  return (
    <>
      <PageHeader title="Receber mercadoria" subtitle="Escolha como começar. Depois você confere item a item, tira as fotos e libera a entrada." />
      <ComprasTabs atual="recebimentos" admin={can(user.role, "integracoes", "edit")} />
      <div className="grid lg:grid-cols-3 gap-4">
        <section className="card flex flex-col gap-3">
          <h2 className="font-display font-bold text-lg">1. Pelo XML da nota</h2>
          <p className="text-sm text-graphite">O jeito mais completo: os itens e as quantidades da nota já vêm prontos para conferir.</p>
          <ActionForm action={novoRecebimento} label="Abrir conferência" busy="Lendo a nota...">
            <div><label htmlFor="xml" className="label">Arquivo XML da NF-e</label><input id="xml" name="xml" type="file" accept=".xml,text/xml,application/xml" required className="text-sm" /></div>
            <SelPedido id="ped-xml" />
          </ActionForm>
        </section>
        <section className="card flex flex-col gap-3">
          <h2 className="font-display font-bold text-lg">2. Pelo código de barras</h2>
          <p className="text-sm text-graphite">No pátio, sem o XML: leia a chave na DANFE com a câmera. Os itens vêm do pedido de compra.</p>
          <ActionForm action={novoRecebimento} label="Abrir conferência" busy="Abrindo...">
            <LerChave />
            <SelPedido id="ped-chave" />
          </ActionForm>
        </section>
        <section className="card flex flex-col gap-3">
          <h2 className="font-display font-bold text-lg">3. Sem nota</h2>
          <p className="text-sm text-graphite">Mercadoria que chegou sem nota (ou a nota vem depois). Confere pelo pedido; não vai para o Omie até ter a nota.</p>
          <ActionForm action={novoRecebimento} label="Abrir conferência" busy="Abrindo...">
            <SelPedido id="ped-sem" />
            <div><label htmlFor="numero" className="label">Romaneio / referência <span className="font-normal text-graphite-muted">(opcional)</span></label><input id="numero" name="numero" className="input" /></div>
          </ActionForm>
        </section>
      </div>
    </>
  );
}
