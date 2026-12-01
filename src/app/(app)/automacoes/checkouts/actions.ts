"use server";
import { revalidatePath } from "next/cache";
import { audit, requireModule } from "@/lib/auth";
import { puxarCheckoutsDeHoje } from "@/lib/carrinhos";
import { lojaValida, nomeLoja } from "@/lib/lojas";
import type { FormMsg } from "@/components/ActionForm";

export async function puxar(_p: FormMsg, f: FormData): Promise<FormMsg> {
  const u = await requireModule("automacoes", "edit");
  const loja = lojaValida(String(f.get("loja")));
  if (f.get("ciente") !== "1") return { ok: false, message: "Marque a confirmação antes de puxar." };
  try {
    const r = await puxarCheckoutsDeHoje(loja);
    await audit(u.id, "automacoes.checkouts.puxar", `${nomeLoja(loja)}: ${r.encontrados} (${r.novos} novos, ${r.retomados} retomados)`);
    revalidatePath("/automacoes/checkouts");
    const extras = [r.semContato ? `${r.semContato} sem e-mail nem telefone` : "", r.repetidos ? `${r.repetidos} repetido(s) do mesmo cliente` : ""].filter(Boolean).join(", ");
    return { ok: true, message: `${r.encontrados} checkout(s) de hoje: ${r.novos} novo(s) e ${r.retomados} que voltaram para a fila.${extras ? ` Ficaram de fora: ${extras}.` : ""}` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Falha ao buscar na Shopify.";
    return { ok: false, message: /40[13]/.test(msg) ? `${msg}. Confira o token e a permissão read_orders do app da loja.` : msg };
  }
}
