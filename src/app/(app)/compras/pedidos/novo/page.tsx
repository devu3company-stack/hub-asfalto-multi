import Link from "next/link";
import { requireModule } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { LOJAS, lojaValida } from "@/lib/lojas";
import { PageHeader } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import ItensPedido from "../../ItensPedido";
import { opcoesFornecedores, opcoesProdutos } from "../../opcoes";
import { novoPedido } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NovoPedido({ searchParams }: { searchParams: { produtos?: string; loja?: string } }) {
  const user = await requireModule("compras", "edit");
  const loja = lojaValida(searchParams.loja);
  const [produtos, fornecedores] = await Promise.all([opcoesProdutos(loja), opcoesFornecedores()]);
  const iniciais = (searchParams.produtos ?? "").split(",").filter(Boolean).map((x) => { const [produtoId, q] = x.split(":"); return { produtoId, quantidade: Number(q) || 0 }; });
  const semana = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Novo pedido de compra" subtitle="Monte aqui e mande para o Omie com um toque." />
      <ComprasTabs atual="pedidos" admin={can(user.role, "integracoes", "edit")} />
      {!fornecedores.length && (
        <p className="card text-sm">Nenhum fornecedor ainda. Vá em <Link href="/compras/fornecedores" className="underline font-semibold text-brand-text">Fornecedores</Link> e toque em &quot;Atualizar do Omie&quot;.</p>
      )}
      <section className="card">
        <ActionForm action={novoPedido} label="Salvar pedido" busy="Salvando...">
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="fornecedorId" className="label">Fornecedor</label>
              <select id="fornecedorId" name="fornecedorId" required defaultValue="" className="input">
                <option value="" disabled>Escolha…</option>
                {fornecedores.map((f) => <option key={f.id} value={f.id}>{f.nome}{f.documento ? ` · ${f.documento}` : ""}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="previsao" className="label">Previsão de entrega</label>
              <input id="previsao" name="previsao" type="date" defaultValue={semana} className="input" />
            </div>
            {LOJAS.length > 1 && (
              <div>
                <label htmlFor="loja" className="label">Empresa (Omie)</label>
                <select id="loja" name="loja" defaultValue={loja} className="input">{LOJAS.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}</select>
              </div>
            )}
          </div>
          <ItensPedido produtos={produtos} iniciais={iniciais} />
          <div>
            <label htmlFor="observacao" className="label">Observação para o fornecedor</label>
            <textarea id="observacao" name="observacao" rows={2} className="input h-auto py-2" />
          </div>
          <label className="flex items-center gap-2 text-sm min-h-[44px]">
            <input type="checkbox" name="enviarOmie" value="sim" defaultChecked className="w-5 h-5 accent-[#E87722]" />
            Criar o pedido no Omie ao salvar
          </label>
        </ActionForm>
      </section>
    </>
  );
}
