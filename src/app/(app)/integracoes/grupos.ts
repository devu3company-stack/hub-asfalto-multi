/** Agrupa as integrações da tela em cartões por assunto. */
import { baseProvider } from "@/lib/lojas";

export const GRUPOS = [
  { id: "erp", titulo: "ERP e lojas virtuais", icone: "pedidos", bases: ["omie", "shopify"] },
  { id: "whatsapp", titulo: "WhatsApp", icone: "whatsapp", bases: ["whatsapp_oficial"] },
  { id: "ia", titulo: "Inteligência artificial", icone: "automacoes", bases: ["ia", "ia_openai", "ia_gemini", "ia_compat"] },
  { id: "email", titulo: "E-mail", icone: "email", bases: ["smtp", "gmail_cotacoes"] },
  { id: "fretes", titulo: "Fretes", icone: "fretes", bases: ["melhorenvio"] },
  { id: "anuncios", titulo: "Anúncios", icone: "relatorios", bases: ["googleads"] },
] as const;

export const grupoDe = (id: string) => GRUPOS.find((g) => (g.bases as readonly string[]).includes(baseProvider(id))) ?? GRUPOS[GRUPOS.length - 1];
