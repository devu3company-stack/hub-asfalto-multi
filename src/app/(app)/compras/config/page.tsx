import { requireModule } from "@/lib/auth";
import { configCompras } from "@/lib/compras";
import { PageHeader } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import { salvarConfig } from "../actions";

export const dynamic = "force-dynamic";

export default async function ConfigCompras() {
  await requireModule("integracoes", "edit");
  const c = await configCompras();
  return (
    <>
      <PageHeader title="Configurações de compras" subtitle="Como o hub grava no Omie e quem recebe o aviso de estoque baixo." />
      <ComprasTabs atual="config" admin />
      <section className="card">
        <ActionForm action={salvarConfig} label="Salvar configurações">
          <h2 className="font-display font-bold text-lg">Pedido de compra no Omie</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label htmlFor="categoria" className="label">Categoria de compra</label><input id="categoria" name="categoria" defaultValue={c.categoria} className="input" placeholder="2.01.01" />
              <p className="text-xs text-graphite-muted mt-1">Código da categoria no Omie (Finanças › Categorias), a mesma usada nas compras de mercadoria.</p></div>
            <div><label htmlFor="parcela" className="label">Condição de pagamento (código)</label><input id="parcela" name="parcela" defaultValue={c.parcela} className="input" placeholder="000" />
              <p className="text-xs text-graphite-muted mt-1">Código das parcelas no Omie (ex.: 000 = à vista). Ajuste no pedido dentro do Omie se mudar.</p></div>
            <div><label htmlFor="localEstoque" className="label">Local de estoque <span className="font-normal text-graphite-muted">(opcional)</span></label><input id="localEstoque" name="localEstoque" defaultValue={c.localEstoque} inputMode="numeric" className="input" /></div>
            <div><label htmlFor="contaCorrente" className="label">Conta corrente <span className="font-normal text-graphite-muted">(opcional)</span></label><input id="contaCorrente" name="contaCorrente" defaultValue={c.contaCorrente} inputMode="numeric" className="input" /></div>
          </div>
          <h2 className="font-display font-bold text-lg mt-2">Recebimento</h2>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="concluirNoOmie" value="sim" defaultChecked={c.concluirNoOmie} className="w-5 h-5 accent-[#E87722]" />
            Ao liberar no hub, concluir a nota no Omie (entrada no estoque e contas a pagar)</label>
          <h2 className="font-display font-bold text-lg mt-2">Produção</h2>
          <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="producaoNoOmie" value="sim" defaultChecked={c.producaoNoOmie} className="w-5 h-5 accent-[#E87722]" />
            Movimentar o estoque no Omie a cada produção apontada</label>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label htmlFor="motE" className="label">Motivo da entrada do asfalto</label><input id="motE" name="motivoEntradaProducao" defaultValue={c.motivoEntradaProducao} className="input w-28 uppercase" maxLength={3} /></div>
            <div><label htmlFor="motS" className="label">Motivo da saída dos insumos</label><input id="motS" name="motivoSaidaProducao" defaultValue={c.motivoSaidaProducao} className="input w-28 uppercase" maxLength={3} /></div>
          </div>
          <p className="text-xs text-graphite-muted">Códigos de motivo do movimento de estoque do Omie (ex.: INV inventário, PER perda, OPS ordem de produção). Combine com a contabilidade antes de ligar.</p>
          <h2 className="font-display font-bold text-lg mt-2">Aviso de estoque baixo</h2>
          <div><label htmlFor="alertaTelefones" className="label">WhatsApp de quem recebe (um por linha)</label>
            <textarea id="alertaTelefones" name="alertaTelefones" rows={3} defaultValue={c.alertaTelefones.join("\n")} className="input h-auto py-2" placeholder="19 99999-0000" /></div>
          <p className="text-xs text-graphite-muted">O aviso sai uma vez por dia por produto, pelo WhatsApp conectado no hub.</p>
        </ActionForm>
      </section>
    </>
  );
}
