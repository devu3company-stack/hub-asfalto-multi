import { asc } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import ComprasTabs from "@/components/ComprasTabs";
import ActionForm from "@/components/ActionForm";
import { atualizarFornecedores } from "../actions";

export const dynamic = "force-dynamic";

export default async function Fornecedores() {
  const user = await requireModule("compras");
  const lista = await db.query.fornecedores.findMany({ orderBy: asc(schema.fornecedores.nome) });
  return (
    <>
      <PageHeader title="Fornecedores" subtitle="Vêm do Omie: cadastros com a etiqueta Fornecedor." />
      <ComprasTabs atual="fornecedores" admin={can(user.role, "integracoes", "edit")} />
      {can(user.role, "compras", "edit") && (
        <section className="card flex flex-col gap-2">
          <p className="text-sm text-graphite">Cadastrou um fornecedor novo no Omie? Toque em atualizar para ele aparecer aqui e nos pedidos.</p>
          <ActionForm action={atualizarFornecedores} label="Atualizar do Omie" busy="Buscando no Omie..."><input type="hidden" name="loja" value="asfaltomulti" /></ActionForm>
        </section>
      )}
      <section className="card">
        {!lista.length ? <p className="text-sm text-graphite-muted">Nenhum fornecedor ainda.</p> : (
          <ul className="divide-y divide-surface-line">
            {lista.map((f) => (
              <li key={f.id} className="py-3 flex flex-wrap gap-x-3 gap-y-1 items-baseline">
                <span className="font-semibold">{f.nome}</span>
                {f.documento && <span className="text-sm text-graphite">{f.documento}</span>}
                {f.telefone && <a href={`https://wa.me/${f.telefone}`} target="_blank" rel="noopener" className="text-sm underline text-brand-text">WhatsApp</a>}
                {f.email && <a href={`mailto:${f.email}`} className="text-sm underline text-brand-text">{f.email}</a>}
                {!f.ativo && <span className="text-xs text-graphite-muted">inativo</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
