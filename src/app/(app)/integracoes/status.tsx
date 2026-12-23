import { Badge } from "@/components/ui";

const STATUS = {
  ok: <Badge tone="green">Conectado</Badge>,
  erro: <Badge tone="red">Com erro</Badge>,
  nao_testado: <Badge tone="orange">Não testado</Badge>,
} as const;

export function statusDe(row?: { status: string } | null) {
  return row ? STATUS[row.status as keyof typeof STATUS] ?? STATUS.nao_testado : <Badge tone="gray">Desconectado</Badge>;
}
