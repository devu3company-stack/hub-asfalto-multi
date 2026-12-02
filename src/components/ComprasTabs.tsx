import Link from "next/link";

const ABAS = [
  ["inicio", "Início", "/compras"],
  ["pedidos", "Pedidos de compra", "/compras/pedidos"],
  ["recebimentos", "Recebimento", "/compras/recebimentos"],
  ["producao", "Produção", "/compras/producao"],
  ["fornecedores", "Fornecedores", "/compras/fornecedores"],
  ["config", "Configurações", "/compras/config"],
] as const;
export type AbaCompras = (typeof ABAS)[number][0];

export default function ComprasTabs({ atual, admin }: { atual: AbaCompras; admin: boolean }) {
  return (
    <nav aria-label="Compras e recebimento" className="flex gap-1 border-b border-surface-line -mt-2 overflow-x-auto">
      {ABAS.filter(([id]) => admin || id !== "config").map(([id, label, href]) => (
        <Link key={id} href={href} aria-current={id === atual ? "page" : undefined}
          className={`shrink-0 px-4 min-h-[44px] inline-flex items-center text-sm font-semibold border-b-2 -mb-px ${id === atual ? "border-brand text-brand-text" : "border-transparent text-graphite hover:text-graphite-dark"}`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
