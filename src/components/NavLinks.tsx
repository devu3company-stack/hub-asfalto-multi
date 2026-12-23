"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "./Icons";

type Item = { key: string; label: string; href: string };

const CURTO: Record<string, string> = { crm: "Funil", compras: "Compras", disparos: "Disparos", email: "E-mail" };
const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

export function SideNav({ items }: { items: Item[] }) {
  const path = usePathname();
  return (
    <>
      {items.map((m) => {
        const on = isActive(path, m.href);
        return (
          <Link
            key={m.key}
            href={m.href}
            aria-current={on ? "page" : undefined}
            className={`flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl text-[15px] leading-tight shrink-0 ${on ? "bg-brand-soft text-brand-text font-semibold" : "text-graphite hover:bg-surface"}`}
          >
            <Icon name={m.key} />
            {m.label}
          </Link>
        );
      })}
    </>
  );
}

/** Barra inferior do celular/PWA: 4 atalhos + "Menu", que abre a lista com todos os módulos. */
export function BottomNav({ items, todos, usuario, sair }: { items: Item[]; todos: Item[]; usuario: { nome: string; perfil: string }; sair: () => Promise<void> }) {
  const path = usePathname();
  const [aberto, setAberto] = useState(false);
  useEffect(() => setAberto(false), [path]);
  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("keydown", fechar);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", fechar); document.body.style.overflow = ""; };
  }, [aberto]);
  const noMenu = !items.some((m) => isActive(path, m.href));
  const btn = "flex flex-col items-center justify-center gap-1 min-h-[56px] text-[11px]";
  return (
    <>
      {aberto && (
        <div className="lg:hidden fixed inset-0 z-40 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Todos os módulos">
          <div className="flex items-center justify-between px-4 py-3 border-b border-surface-line">
            <p className="font-semibold">Menu</p>
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar menu" className="w-11 h-11 rounded-xl border border-[#DAD6D3] flex items-center justify-center"><Icon name="fechar" /></button>
          </div>
          <nav aria-label="Todos os módulos" className="flex-1 overflow-y-auto px-3 py-3 grid grid-cols-2 gap-2 content-start">
            {todos.map((m) => {
              const on = isActive(path, m.href);
              return (
                <Link key={m.key} href={m.href} aria-current={on ? "page" : undefined}
                  className={`flex items-center gap-3 px-3 min-h-[52px] rounded-xl border text-[14px] leading-tight ${on ? "bg-brand-soft border-brand text-brand-text font-semibold" : "border-surface-line text-graphite"}`}>
                  <Icon name={m.key} />
                  <span className="min-w-0">{m.label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="border-t border-surface-line px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{usuario.nome}</p>
              <p className="text-xs text-graphite-muted">{usuario.perfil}</p>
            </div>
            <form action={sair}>
              <button className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl border border-[#DAD6D3] text-sm text-graphite"><Icon name="sair" size={18} />Sair</button>
            </form>
          </div>
        </div>
      )}
      <nav aria-label="Navegação" className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-surface-line grid pb-[env(safe-area-inset-bottom)]" style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0,1fr))` }}>
        {items.map((m) => {
          const on = isActive(path, m.href);
          return (
            <Link key={m.key} href={m.href} aria-current={on ? "page" : undefined}
              className={`${btn} ${on ? "text-brand-text font-semibold" : "text-graphite"}`}>
              <Icon name={m.key} size={22} />
              <span className="truncate max-w-full px-1">{CURTO[m.key] ?? m.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => setAberto(true)} aria-expanded={aberto} aria-haspopup="dialog"
          className={`${btn} ${noMenu ? "text-brand-text font-semibold" : "text-graphite"}`}>
          <Icon name="menu" size={22} />
          Menu
        </button>
      </nav>
    </>
  );
}
