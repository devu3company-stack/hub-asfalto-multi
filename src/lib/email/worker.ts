import "server-only";
import { rodarAutomacoes } from "./automacoes";
import { processarFila } from "./envio";
import { rotinasPedidos } from "../pedidos";
import { rodarAutomacoes as rodarRegras } from "../automacoes/motor";

/** Roda dentro do servidor do hub: a cada minuto agenda automações/campanhas e envia a fila. */
export function iniciarWorkerEmail() {
  const g = globalThis as unknown as { __emailWorker?: NodeJS.Timeout };
  if (g.__emailWorker) return;
  let ocupado = false;
  const tick = async () => {
    if (ocupado) return;
    ocupado = true;
    try {
      // Cada rotina por si: um erro numa não pode impedir as outras (ex.: as automações de checkout abandonado).
      for (const [nome, rotina] of [["e-mail", rodarAutomacoes], ["fila de e-mail", processarFila], ["pedidos", rotinasPedidos], ["automações", rodarRegras]] as const) {
        await rotina().catch((e: unknown) => console.error(`worker (${nome}):`, e instanceof Error ? e.message : e));
      }
    } finally {
      ocupado = false;
    }
  };
  g.__emailWorker = setInterval(tick, 60_000);
  setTimeout(tick, 15_000);
}
