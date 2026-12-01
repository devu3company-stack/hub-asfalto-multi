/**
 * Cabeçalhos para entregar uma mídia de conversa. O tipo do arquivo vem de quem enviou, então não é confiável:
 * só os formatos desta lista abrem no navegador. Todo o resto (HTML, SVG, XML...) é apenas baixado,
 * para nunca rodar código dentro do hub.
 */
const ABRE_NO_NAVEGADOR = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "audio/ogg", "audio/mpeg", "audio/mp4", "audio/webm", "audio/aac", "audio/amr", "audio/wav",
  "video/mp4", "video/3gpp", "video/webm",
  "application/pdf",
]);

export function cabecalhosDaMidia(mime: string | null | undefined, nome: string, baixar: boolean): Record<string, string> {
  const tipo = String(mime ?? "").split(";")[0].trim().toLowerCase();
  const seguro = ABRE_NO_NAVEGADOR.has(tipo);
  return {
    "Content-Type": seguro ? tipo : "application/octet-stream",
    "Content-Disposition": `${seguro && !baixar ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nome)}`,
    "X-Content-Type-Options": "nosniff",
    // Segunda trava. O leitor de PDF do navegador não abre em "sandbox", por isso o PDF fica de fora.
    ...(tipo === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox" }),
  };
}
