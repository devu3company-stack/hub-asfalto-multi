type Tom = "gray" | "blue" | "yellow" | "green" | "red" | "orange";
export const STATUS_PEDIDO: Record<string, [string, Tom]> = {
  aberto: ["Só no hub", "gray"], no_omie: ["No Omie", "blue"], parcial: ["Recebido em parte", "yellow"], recebido: ["Recebido", "green"], cancelado: ["Cancelado", "red"],
};
export const STATUS_RECEB: Record<string, [string, Tom]> = {
  conferindo: ["Conferir", "orange"], divergente: ["Divergência", "red"], liberado: ["Liberado", "green"], bloqueado: ["Bloqueado", "red"],
};
export const STATUS_OMIE: Record<string, [string, Tom]> = {
  pendente: ["Omie: pendente", "gray"], concluido: ["Omie: concluído", "green"], erro: ["Omie: erro", "red"], fora: ["Fora do Omie", "gray"], enviado: ["Omie: enviado", "green"],
};
