import { requireUser } from "@/lib/auth";
import { MODULES, ROLE_LABELS, can } from "@/lib/permissions";
import { SideNav, BottomNav } from "@/components/NavLinks";
import { Icon } from "@/components/Icons";
import { logout } from "../login/actions";

const MOBILE_KEYS = ["painel", "crm", "whatsapp", "pedidos", "entregas", "financeiro"];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const items = MODULES.filter((m) => can(user.role, m.key)).map(({ key, label, href }) => ({ key, label, href }));
  // Celular: 4 atalhos na barra de baixo + "Menu" com todos os módulos.
  const mobile = MOBILE_KEYS.map((k) => items.find((m) => m.key === k)).filter((m): m is (typeof items)[number] => !!m).slice(0, 4);

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden lg:flex w-[250px] shrink-0 bg-white border-r border-surface-line px-4 py-6 flex-col sticky top-0 h-screen">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Asfalto Multi" className="w-[150px] mx-2 mb-5 shrink-0" />
        {/* Com muitos módulos o menu rola sozinho; o nome e o botão Sair ficam sempre visíveis embaixo. */}
        <nav aria-label="Menu principal" className="flex flex-col gap-0.5 flex-1 min-h-0 overflow-y-auto -mx-1 px-1">
          <SideNav items={items} />
        </nav>
        <div className="shrink-0 border-t border-surface-line pt-4 mt-3 px-2">
          <p className="text-sm font-semibold">{user.name}</p>
          <p className="text-xs text-graphite-muted mb-3">{ROLE_LABELS[user.role]}</p>
          <form action={logout}>
            <button className="flex items-center gap-2 text-sm text-graphite hover:text-brand-text"><Icon name="sair" size={18} />Sair</button>
          </form>
        </div>
      </aside>

      <header className="lg:hidden bg-white border-b border-surface-line px-4 py-3 flex items-center justify-between sticky top-0 z-10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="Asfalto Multi" className="w-28" />
        <form action={logout}>
          <button aria-label="Sair" className="w-11 h-11 rounded-xl border border-[#DAD6D3] flex items-center justify-center text-graphite"><Icon name="sair" /></button>
        </form>
      </header>

      <main className="flex-1 min-w-0 px-4 py-5 lg:px-9 lg:py-7 pb-24 lg:pb-10 flex flex-col gap-6">{children}</main>
      <BottomNav items={mobile} todos={items} usuario={{ nome: user.name, perfil: ROLE_LABELS[user.role] }} sair={logout} />
    </div>
  );
}
