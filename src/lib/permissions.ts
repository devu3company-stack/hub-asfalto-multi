export type Role = "ADMIN" | "FINANCEIRO" | "COMERCIAL" | "ATENDIMENTO" | "LOGISTICA" | "MARKETING" | "COMPRAS";
export type Access = "none" | "view" | "edit";

export const MODULES = [
  { key: "painel", label: "Painel", href: "/" },
  { key: "crm", label: "Funil de vendas", href: "/crm" },
  { key: "pedidos", label: "Pedidos", href: "/pedidos" },
  { key: "estoque", label: "Estoque", href: "/estoque" },
  { key: "compras", label: "Compras e recebimento", href: "/compras" },
  { key: "relatorios", label: "Relatórios", href: "/relatorios" },
  { key: "financeiro", label: "Financeiro", href: "/financeiro" },
  { key: "fretes", label: "Fretes", href: "/fretes" },
  { key: "entregas", label: "Entregas", href: "/entregas" },
  { key: "automacoes", label: "Automações", href: "/automacoes" },
  { key: "disparos", label: "Disparos em massa", href: "/disparos" },
  { key: "email", label: "E-mail marketing", href: "/email" },
  { key: "manuais", label: "Manuais", href: "/manuais" },
  { key: "whatsapp", label: "WhatsApp", href: "/whatsapp" },
  { key: "ia", label: "Treinamento da IA", href: "/ia" },
  { key: "integracoes", label: "Integrações", href: "/integracoes" },
  { key: "usuarios", label: "Usuários", href: "/usuarios" },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrador",
  FINANCEIRO: "Financeiro",
  COMERCIAL: "Comercial",
  ATENDIMENTO: "Atendimento",
  LOGISTICA: "Logística",
  MARKETING: "Marketing",
  COMPRAS: "Compras e estoque",
};

/** Matriz de permissões por perfil. Ajuste aqui para mudar o que cada perfil vê. */
export const PERMISSIONS = {
  ADMIN: {
    painel: "edit", crm: "edit", pedidos: "edit", estoque: "edit", compras: "edit", relatorios: "edit", financeiro: "edit", fretes: "edit", entregas: "edit", automacoes: "edit", disparos: "edit", email: "edit",
    manuais: "edit", whatsapp: "edit", ia: "edit", integracoes: "edit", usuarios: "edit",
  },
  FINANCEIRO: {
    painel: "view", crm: "view", pedidos: "view", estoque: "view", compras: "view", relatorios: "none", financeiro: "edit", fretes: "view", entregas: "view", automacoes: "none", disparos: "none", email: "none",
    manuais: "view", whatsapp: "none", ia: "none", integracoes: "none", usuarios: "none",
  },
  COMERCIAL: {
    painel: "view", crm: "edit", pedidos: "edit", estoque: "edit", compras: "view", relatorios: "view", financeiro: "none", fretes: "edit", entregas: "edit", automacoes: "edit", disparos: "none", email: "edit",
    manuais: "view", whatsapp: "edit", ia: "edit", integracoes: "none", usuarios: "none",
  },
  ATENDIMENTO: {
    painel: "none", crm: "edit", pedidos: "view", estoque: "view", compras: "none", relatorios: "none", financeiro: "none", fretes: "edit", entregas: "view", automacoes: "view", disparos: "none", email: "none",
    manuais: "view", whatsapp: "edit", ia: "view", integracoes: "none", usuarios: "none",
  },
  MARKETING: {
    painel: "view", crm: "view", pedidos: "none", estoque: "none", compras: "none", relatorios: "view", financeiro: "none", fretes: "none", entregas: "none", automacoes: "edit", disparos: "edit", email: "edit",
    manuais: "view", whatsapp: "none", ia: "view", integracoes: "none", usuarios: "none",
  },
  LOGISTICA: {
    painel: "none", crm: "none", pedidos: "view", estoque: "edit", compras: "edit", relatorios: "none", financeiro: "none", fretes: "edit", entregas: "edit", automacoes: "none", disparos: "none", email: "none",
    manuais: "view", whatsapp: "edit", ia: "none", integracoes: "none", usuarios: "none",
  },
} as Record<Role, Record<ModuleKey, Access>>;

// Compras e estoque (ex.: quem recebe mercadoria, libera a entrada e cuida do estoque de asfalto)
PERMISSIONS.COMPRAS = {
  painel: "view", crm: "none", pedidos: "view", estoque: "edit", compras: "edit", relatorios: "none", financeiro: "none", fretes: "view", entregas: "view", automacoes: "none",
  disparos: "none", email: "none", manuais: "view", whatsapp: "edit", ia: "none", integracoes: "none", usuarios: "none",
};

export function can(role: Role, module: ModuleKey, need: Exclude<Access, "none"> = "view") {
  const a = PERMISSIONS[role]?.[module] ?? "none";
  if (need === "view") return a === "view" || a === "edit";
  return a === "edit";
}

/**
 * Fila de aprovação: a pessoa só envia pelo próprio número ou por um número da empresa (sem dono).
 * O administrador envia por qualquer um. `numero` indefinido = número que não existe mais.
 */
export function podeAprovarPor(u: { id: string; role: Role }, numero: { userId: string | null } | undefined) {
  if (u.role === "ADMIN") return true;
  return !!numero && (numero.userId === null || numero.userId === u.id);
}

export function firstAllowedHref(role: Role) {
  return MODULES.find((m) => can(role, m.key))?.href ?? "/login";
}
