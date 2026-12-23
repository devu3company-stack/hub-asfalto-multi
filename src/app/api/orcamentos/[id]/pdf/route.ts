import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { db, schema } from "@/lib/db";
import { lerPdf } from "@/lib/orcamentos";
import { numeroFormatado } from "@/lib/orcamentos/pdf";

export const dynamic = "force-dynamic";

/** PDF do orçamento: só para quem tem acesso ao funil de vendas. */
export async function GET(_r: Request, { params }: { params: { id: string } }) {
  const u = await getCurrentUser();
  if (!u || !can(u.role, "crm")) return new Response("Sem acesso", { status: 403 });
  const o = await db.query.orcamentos.findFirst({ where: eq(schema.orcamentos.id, params.id) });
  if (!o?.pdf) return new Response("Não encontrado", { status: 404 });
  const buf = await lerPdf(o.pdf).catch(() => null);
  if (!buf) return new Response("Não encontrado", { status: 404 });
  return new Response(new Uint8Array(buf), { headers: {
    "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename="Orcamento-${numeroFormatado(o.numero)}.pdf"`,
  } });
}
