import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import { getConfig } from "./integrations/store";
import { checkoutsAbandonados } from "./integrations/shopify";
import { chaveLoja, nomeLoja, type LojaId } from "./lojas";
import { dadosDoCheckout, escolherCheckouts, inicioDeHojeSP, podeRodarDeNovo, type CheckoutShopify } from "./carrinhos-dados";

/**
 * Busca na Shopify os checkouts abandonados de hoje (para quando o aviso automático não chegou).
 * Eles entram nas automações ligadas pelo mesmo caminho dos que chegam por webhook.
 * Quem passou por uma automação sem receber nada volta para a fila.
 */
export async function puxarCheckoutsDeHoje(loja: LojaId) {
  const cfg = await getConfig(chaveLoja("shopify", loja));
  if (!cfg) throw new Error(`Conecte a Shopify da ${nomeLoja(loja)} em Integrações.`);
  const desde = inicioDeHojeSP();
  const todos: CheckoutShopify[] = [];
  for await (const pagina of checkoutsAbandonados(cfg, desde)) todos.push(...pagina);
  const { escolhidos, semContato, repetidos } = escolherCheckouts(todos, desde);

  const K = schema.carrinhos, X = schema.automacaoExecucoes, E = schema.emailEnvios;
  let novos = 0, retomados = 0;
  const regras = await db.query.automacoes.findMany({ where: eq(schema.automacoes.gatilho, "carrinho.abandonado"), columns: { id: true } });
  for (const c of escolhidos) {
    const id = c.token!;
    const dados = dadosDoCheckout(c);
    const ja = await db.query.carrinhos.findFirst({ where: eq(K.id, id) });
    if (!ja) {
      // Guarda a data real do abandono, para o prazo da automação contar a partir dela.
      await db.insert(K).values({ id, loja, ...dados, createdAt: new Date(c.created_at!), updatedAt: new Date(c.updated_at ?? c.created_at!) }).onConflictDoNothing();
      novos++;
      continue;
    }
    if (ja.recuperado) continue;
    await db.update(K).set(dados).where(eq(K.id, id));
    let voltou = false;
    // E-mail: entrou na regra mas nada foi para a fila.
    if (ja.automacaoIniciada && !(await db.query.emailEnvios.findFirst({ where: eq(E.referencia, `checkout:${id}`), columns: { id: true } }))) {
      await db.update(K).set({ automacaoIniciada: false }).where(eq(K.id, id));
      voltou = true;
    }
    // Regras: execuções que terminaram sem mandar nada ganham outra chave (o histórico fica) e rodam de novo.
    if (regras.length) {
      const execs = await db.query.automacaoExecucoes.findMany({ where: and(eq(X.chave, id), inArray(X.automacaoId, regras.map((r) => r.id))) });
      for (const e of execs.filter((x) => podeRodarDeNovo(x.status, x.log))) {
        await db.update(X).set({ chave: `${id}:antes:${Date.now()}` }).where(eq(X.id, e.id));
        voltou = true;
      }
    }
    if (voltou) retomados++;
  }
  return { encontrados: escolhidos.length, novos, retomados, semContato, repetidos };
}
