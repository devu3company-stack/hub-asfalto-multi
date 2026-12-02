import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { lerArquivo } from "@/lib/compras";

export const dynamic = "force-dynamic";

const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", xml: "application/xml" };

/** Fotos e XML dos recebimentos: só para quem tem acesso a Compras. */
export async function GET(_r: Request, { params }: { params: { nome: string } }) {
  const u = await getCurrentUser();
  if (!u || !can(u.role, "compras")) return new Response("Sem acesso", { status: 403 });
  const buf = await lerArquivo(params.nome);
  if (!buf) return new Response("Não encontrado", { status: 404 });
  const ext = params.nome.split(".").pop()!.toLowerCase();
  return new Response(new Uint8Array(buf), { headers: {
    "Content-Type": MIME[ext] ?? "application/octet-stream", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff",
    ...(ext === "xml" ? { "Content-Disposition": `attachment; filename="${params.nome}"` } : {}),
  } });
}
