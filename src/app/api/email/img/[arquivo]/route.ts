import { lerImagem, MIME } from "@/lib/email/imagens";

export const dynamic = "force-dynamic";

/** Imagem de e-mail marketing (pública: o programa de e-mail do cliente precisa baixar). */
export async function GET(_req: Request, { params }: { params: { arquivo: string } }) {
  const buf = await lerImagem(params.arquivo);
  if (!buf) return new Response("Não encontrada", { status: 404 });
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": MIME[params.arquivo.split(".").pop()!] ?? "application/octet-stream", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
