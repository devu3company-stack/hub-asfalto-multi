import Link from "next/link";
import { count, eq } from "drizzle-orm";
import { requireModule } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { db, schema } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { AI_LABELS, type AiProvider } from "@/lib/ai";
import { LIMITE_CONHECIMENTO, listarConhecimento, recesso, tempoResposta } from "@/lib/ia-treino";
import { PageHeader, Badge } from "@/components/ui";
import ActionForm from "@/components/ActionForm";
import { excluirConhecimento, moverConhecimento, salvarConhecimento, salvarInstrucoes, salvarRecessoIA, salvarTempo } from "./actions";
import Testar from "./Testar";

export const dynamic = "force-dynamic";

const SUGESTOES = ["Formas de pagamento", "Área e prazo de entrega", "Como aplicar o asfalto frio", "Rendimento por m²", "Horário de atendimento", "Trocas e devoluções"];

export default async function TreinamentoIA() {
  const user = await requireModule("ia");
  const editor = can(user.role, "ia", "edit");
  const [instrucoes, provedor, itens, [pdfs], tempo, rec] = await Promise.all([
    getSetting("ia.instrucoes"), getSetting("ia.provedor"), listarConhecimento(),
    db.select({ n: count() }).from(schema.manuais).where(eq(schema.manuais.usarNaIA, true)),
    tempoResposta(),
    recesso(),
  ]);
  const usado = itens.filter((x) => x.ativo).reduce((s, x) => s + x.titulo.length + x.texto.length + 8, 0);
  const pct = Math.min(100, Math.round((usado / LIMITE_CONHECIMENTO) * 100));

  return (
    <>
      <PageHeader title="Treinamento da IA" subtitle="Tudo o que a IA do WhatsApp sabe sobre a empresa, num lugar só. Vale para todos os números com a IA ligada.">
        <Badge tone="gray">IA: {AI_LABELS[provedor as AiProvider] ?? "não escolhida"}</Badge>
      </PageHeader>

      <div className="grid sm:grid-cols-3 gap-3">
        <a href="#instrucoes" className="card flex flex-col gap-1 hover:border-brand border border-transparent">
          <span className="text-xs text-graphite-muted">1. Jeito de atender</span>
          <span className="font-semibold">Instruções</span>
          <span className="text-xs text-graphite-muted">{instrucoes.length} caracteres</span>
        </a>
        <a href="#conhecimento" className="card flex flex-col gap-1 hover:border-brand border border-transparent">
          <span className="text-xs text-graphite-muted">2. O que ela sabe</span>
          <span className="font-semibold">Base de conhecimento</span>
          <span className="text-xs text-graphite-muted">{itens.filter((x) => x.ativo).length} assuntos ativos · {pct}% do espaço</span>
        </a>
        <Link href="/manuais" className="card flex flex-col gap-1 hover:border-brand border border-transparent">
          <span className="text-xs text-graphite-muted">3. Documentos</span>
          <span className="font-semibold">Manuais em PDF</span>
          <span className="text-xs text-graphite-muted">{pdfs?.n ?? 0} usados pela IA · abrir Manuais →</span>
        </Link>
      </div>

      <section className="card flex flex-col gap-3">
        <h2 className="font-display font-bold text-lg">Testar a IA</h2>
        <p className="text-sm text-graphite">Escreva como um cliente escreveria. A IA responde aqui com tudo o que está salvo nesta tela, sem mandar nada no WhatsApp.</p>
        <Testar />
      </section>

      <section id="instrucoes" className="card flex flex-col gap-3 scroll-mt-20">
        <h2 className="font-display font-bold text-lg">1. Instruções: como a IA deve atender</h2>
        <p className="text-sm text-graphite">Quem ela é, o tom, o que pode e o que não pode fazer. Os fatos (preços, regras, prazos) ficam melhor na base de conhecimento.</p>
        {editor ? (
          <ActionForm action={salvarInstrucoes} label="Salvar instruções">
            <label htmlFor="instrucoes" className="label">Instruções</label>
            <textarea id="instrucoes" name="instrucoes" rows={8} defaultValue={instrucoes} maxLength={6000} className="input h-auto py-3 text-sm" />
          </ActionForm>
        ) : <p className="text-sm whitespace-pre-wrap rounded-xl bg-[#F8F7F6] p-3">{instrucoes}</p>}
      </section>

      <section id="tempo" className="card flex flex-col gap-3 scroll-mt-20">
        <h2 className="font-display font-bold text-lg">Tempo de resposta</h2>
        <p className="text-sm text-graphite">A IA espera o cliente terminar de escrever antes de responder e leva um tempo de &quot;digitação&quot; proporcional ao tamanho da resposta. Se o cliente mandar outra mensagem nesse meio tempo, ela espera de novo e responde tudo junto. Vale também para o agente de orçamento.</p>
        {editor ? (
          <ActionForm action={salvarTempo} label="Salvar tempo de resposta" className="grid sm:grid-cols-3 gap-3 items-end">
            <div>
              <label htmlFor="esperaSeg" className="label">Esperar antes de responder (segundos)</label>
              <input id="esperaSeg" name="esperaSeg" type="number" min={2} max={300} step={1} defaultValue={tempo.esperaSeg} className="input" />
            </div>
            <div>
              <label htmlFor="maxDigitarSeg" className="label">Digitação: no máximo (segundos)</label>
              <input id="maxDigitarSeg" name="maxDigitarSeg" type="number" min={0} max={120} step={1} defaultValue={tempo.maxDigitarSeg} className="input" />
            </div>
            <label className="flex items-center gap-2 text-sm min-h-[44px]">
              <input type="checkbox" name="digitar" value="1" defaultChecked={tempo.digitar} className="w-5 h-5 accent-[#E87722]" />
              Simular o tempo de digitação
            </label>
          </ActionForm>
        ) : <p className="text-sm">Espera {tempo.esperaSeg} s antes de responder{tempo.digitar ? ` e até ${tempo.maxDigitarSeg} s de digitação` : ""}.</p>}
        <p className="text-xs text-graphite-muted">Exemplo com o que está salvo: uma resposta de 300 letras sai em cerca de {tempo.esperaSeg + (tempo.digitar ? Math.min(tempo.maxDigitarSeg, 50) : 0)} segundos.</p>
      </section>

      <section id="recesso" className="card flex flex-col gap-3 scroll-mt-20">
        <h2 className="font-display font-bold text-lg">Recesso</h2>
        <p className="text-sm text-graphite">Com o recesso ligado, quem pedir para falar com uma pessoa recebe esta mensagem e a IA continua atendendo (a conversa não é passada para a equipe). Desligue quando a equipe voltar.</p>
        {editor ? (
          <ActionForm action={salvarRecessoIA} label="Salvar recesso" className="flex flex-col gap-3">
            <label className="flex items-center gap-2 text-sm min-h-[44px]">
              <input type="checkbox" name="ligado" value="1" defaultChecked={rec.ligado} className="w-5 h-5 accent-[#E87722]" />
              Estamos de recesso
            </label>
            <div>
              <label htmlFor="mensagemRecesso" className="label">Mensagem para quem pedir uma pessoa</label>
              <textarea id="mensagemRecesso" name="mensagem" rows={3} maxLength={600} defaultValue={rec.mensagem} className="input h-auto py-3 text-sm" />
            </div>
          </ActionForm>
        ) : <p className="text-sm">{rec.ligado ? `Recesso ligado: "${rec.mensagem}"` : "Recesso desligado."}</p>}
      </section>

      <section id="conhecimento" className="card flex flex-col gap-4 scroll-mt-20">
        <div>
          <h2 className="font-display font-bold text-lg">2. Base de conhecimento</h2>
          <p className="text-sm text-graphite">Um assunto por cartão, escrito do jeito que você explicaria para um vendedor novo. A IA lê os assuntos ativos em toda resposta.</p>
          <div className="mt-2 h-2 rounded-full bg-[#F1EFEE] overflow-hidden" role="img" aria-label={`${pct}% do espaço usado`}>
            <div className={`h-full ${pct > 90 ? "bg-[#A0261C]" : "bg-brand"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-graphite-muted mt-1">{pct}% do espaço usado. Se passar de 100%, os últimos assuntos da lista ficam de fora.</p>
        </div>

        {editor && (
          <details className="rounded-xl border border-dashed border-brand p-3" open={itens.length === 0}>
            <summary className="font-semibold text-brand-text cursor-pointer min-h-[44px] flex items-center">+ Novo assunto</summary>
            <ActionForm action={salvarConhecimento} label="Adicionar" reset className="flex flex-col gap-3 mt-2">
              <input type="hidden" name="ativo" value="1" />
              <div>
                <label htmlFor="novo-titulo" className="label">Assunto</label>
                <input id="novo-titulo" name="titulo" required maxLength={120} className="input" list="sugestoes" placeholder="Ex.: Formas de pagamento" />
                <datalist id="sugestoes">{SUGESTOES.map((s) => <option key={s} value={s} />)}</datalist>
              </div>
              <div>
                <label htmlFor="novo-texto" className="label">O que a IA precisa saber</label>
                <textarea id="novo-texto" name="texto" required rows={5} maxLength={8000} className="input h-auto py-3 text-sm" placeholder="Ex.: Aceitamos Pix, boleto e cartão em até 6x. Pedidos acima de R$ 2.000 podem ser faturados para empresas com cadastro aprovado." />
              </div>
            </ActionForm>
          </details>
        )}

        {itens.length === 0 ? <p className="text-sm text-graphite-muted">Nenhum assunto ainda. Comece pelas dúvidas que os clientes mais mandam.</p> : (
          <div className="grid lg:grid-cols-2 gap-3">
            {itens.map((x, i) => (
              <article key={x.id} className={`rounded-xl border p-3 flex flex-col gap-2 ${x.ativo ? "border-surface-line" : "border-dashed border-surface-line opacity-75"}`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold">{x.titulo}</h3>
                  {x.ativo ? <Badge tone="green">Ativo</Badge> : <Badge tone="gray">Pausado</Badge>}
                </div>
                <p className="text-sm text-graphite whitespace-pre-wrap line-clamp-4">{x.texto}</p>
                {editor && (
                  <div className="flex flex-wrap items-center gap-1">
                    <details className="w-full">
                      <summary className="text-sm font-semibold text-brand-text cursor-pointer min-h-[44px] flex items-center">Editar</summary>
                      <ActionForm action={salvarConhecimento} label="Salvar" className="flex flex-col gap-3 mt-1">
                        <input type="hidden" name="id" value={x.id} />
                        <div><label htmlFor={`t-${x.id}`} className="label">Assunto</label><input id={`t-${x.id}`} name="titulo" defaultValue={x.titulo} required maxLength={120} className="input" /></div>
                        <div><label htmlFor={`x-${x.id}`} className="label">Texto</label><textarea id={`x-${x.id}`} name="texto" defaultValue={x.texto} required rows={6} maxLength={8000} className="input h-auto py-3 text-sm" /></div>
                        <label className="flex items-center gap-2 text-sm min-h-[44px]"><input type="checkbox" name="ativo" value="1" defaultChecked={x.ativo} className="w-5 h-5 accent-[#E87722]" />A IA usa este assunto</label>
                      </ActionForm>
                    </details>
                    <form action={moverConhecimento}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="dir" value="-1" /><button disabled={i === 0} aria-label={`Subir ${x.titulo}`} className="min-h-[44px] min-w-[44px] text-graphite disabled:opacity-30">↑</button></form>
                    <form action={moverConhecimento}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="dir" value="1" /><button disabled={i === itens.length - 1} aria-label={`Descer ${x.titulo}`} className="min-h-[44px] min-w-[44px] text-graphite disabled:opacity-30">↓</button></form>
                    <form action={excluirConhecimento} className="ml-auto"><input type="hidden" name="id" value={x.id} /><button className="text-sm text-[#A0261C] min-h-[44px] px-2" aria-label={`Excluir ${x.titulo}`}>Excluir</button></form>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
