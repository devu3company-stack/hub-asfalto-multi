import "server-only";
import { rodarAutomacoes } from "./automacoes";
import { processarFila } from "./envio";
import { rotinasPedidos } from "../pedidos";
import { rodarAutomacoes as rodarRegras } from "../automacoes/motor";

/** Roda dentro do servidor do hub: a cada minuto agenda automações/campanhas e envia a fila. */
/** Uma vez por hora: avisa no WhatsApp quem cuida do estoque (Compras › Configurações) sobre produtos no mínimo. */
let ultimoAlerta = 0;
async function alertaEstoque() {
  if (Date.now() - ultimoAlerta < 3600_000) return;
  ultimoAlerta = Date.now();
  const { avisarEstoqueBaixo } = await import("../compras");
  const { sendMessage } = await import("../whatsapp/service");
  const { numeroParaEnviar } = await import("../whatsapp/conexoes");
  await avisarEstoqueBaixo(async (tel, texto) => sendMessage(tel, texto, "auto", { conexao: await numeroParaEnviar({ telefone: tel }) }));
}

async function clientesOmie() {
  const { rotinaClientesOmie } = await import("../omie-clientes");
  await rotinaClientesOmie();
}

let vendasRodando = false;
async function vendasOmie() {
  // Leva alguns minutos (todas as páginas de pedidos): roda em paralelo para não segurar o resto do worker.
  if (vendasRodando) return;
  const { rotinaVendasOmie } = await import("../omie-vendas");
  const { omieDaLoja } = await import("../lojas-server");
  const { LOJAS } = await import("../lojas");
  const com: (typeof LOJAS)[number]["id"][] = [];
  for (const l of LOJAS) if ((await omieDaLoja(l.id)).cfg) com.push(l.id);
  vendasRodando = true;
  rotinaVendasOmie(com).catch((e) => console.error("vendas Omie:", e)).finally(() => { vendasRodando = false; });
}

async function followupOrcamentos() {
  const { acompanharOrcamentos } = await import("../orcamentos");
  await acompanharOrcamentos();
}

async function cotacoesEmail() {
  const { lerCaixasCotacao } = await import("../orcamentos/email");
  await lerCaixasCotacao();
}

export function iniciarWorkerEmail() {
  const g = globalThis as unknown as { __emailWorker?: NodeJS.Timeout };
  if (g.__emailWorker) return;
  let ocupado = false;
  const tick = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      // Cada rotina por si: um erro numa não pode impedir as outras (ex.: as automações de checkout abandonado).
      for (const [nome, rotina] of [["e-mail", rodarAutomacoes], ["fila de e-mail", processarFila], ["pedidos", rotinasPedidos], ["automações", rodarRegras], ["estoque baixo", alertaEstoque], ["cotações por e-mail", cotacoesEmail], ["clientes do Omie", clientesOmie], ["follow-up de orçamentos", followupOrcamentos], ["preços praticados do Omie", vendasOmie]] as const) {
        await rotina().catch((e: unknown) => console.error(`worker (${nome}):`, e instanceof Error ? e.message : e));
      }
    } finally {
      ocupado = false;
    }
  };
  g.__emailWorker = setInterval(tick, 60_000);
  setTimeout(tick, 15_000);
}
