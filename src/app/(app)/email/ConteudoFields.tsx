"use client";
import { useMemo, useState } from "react";
import { renderEmail, type EmailConteudo, type Marca } from "@/lib/email/template";
import type { Bloco, Estilo } from "@/lib/email/blocos";
import BlocosEditor from "./BlocosEditor";

/**
 * Conteúdo de um e-mail + pré-visualização ao vivo. `p` prefixa os nomes (automação com vários e-mails).
 * Dois jeitos: texto simples ou montador por blocos (estilo landing page, com fotos, banner, produtos...).
 */
export default function ConteudoFields({ inicial, p = "", variaveis = [], marca }: { inicial: EmailConteudo; p?: string; variaveis?: string[]; marca: Marca }) {
  const [c, setC] = useState<EmailConteudo>(inicial);
  const [modo, setModo] = useState<"simples" | "blocos">(inicial.blocos?.length ? "blocos" : "simples");
  const [blocos, setBlocos] = useState<Bloco[]>(inicial.blocos ?? []);
  const [estilo, setEstilo] = useState<Estilo>(inicial.estilo ?? {});
  const [tela, setTela] = useState<"pc" | "celular">("pc");
  const set = (k: keyof EmailConteudo) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setC({ ...c, [k]: e.target.value });

  // No montador, o título da aba do e-mail vem do primeiro título/destaque.
  const tituloBlocos = blocos.find((b) => b.tipo === "destaque" || b.tipo === "titulo")?.d[blocos.find((b) => b.tipo === "destaque") ? "titulo" : "texto"] ?? c.titulo;
  const html = useMemo(() => renderEmail(
    modo === "blocos" ? { ...c, titulo: tituloBlocos || c.titulo, blocos, estilo } : { ...c, blocos: undefined },
    { nome: "Maria Silva", primeiro_nome: "Maria", link_carrinho: marca.site, pedido: "#1001", cidade: "Mogi Mirim", loja: marca.nome, site: marca.site },
    { appUrl: typeof window === "undefined" ? "" : window.location.origin, descadastro: "#", marca },
  ), [c, marca, modo, blocos, estilo, tituloBlocos]);
  const id = (k: string) => `${p}${k}`;
  const vars = ["{{primeiro_nome}}", "{{nome}}", "{{loja}}", "{{site}}", ...variaveis].join(", ");

  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="flex flex-col gap-3">
        <div role="radiogroup" aria-label="Jeito de montar o e-mail" className="inline-flex self-start rounded-full bg-[#F4F2F1] p-1">
          {([["simples", "Texto simples"], ["blocos", "Montar como landing page"]] as const).map(([v, r]) => (
            <button key={v} type="button" role="radio" aria-checked={modo === v} onClick={() => setModo(v)}
              className={`px-4 min-h-[44px] rounded-full text-sm font-semibold ${modo === v ? "bg-white shadow text-brand-text" : "text-graphite"}`}>{r}</button>
          ))}
        </div>
        <input type="hidden" name={id("modo")} value={modo} />
        <input type="hidden" name={id("blocos")} value={JSON.stringify(blocos)} />
        <input type="hidden" name={id("estiloCor")} value={estilo.cor ?? ""} />
        <input type="hidden" name={id("estiloFundo")} value={estilo.fundo ?? ""} />
        <input type="hidden" name={id("estiloCabecalho")} value={estilo.cabecalho ?? "logo"} />
        <input type="hidden" name={id("estiloFonte")} value={estilo.fonte ?? "arial"} />

        <div>
          <label htmlFor={id("preheader")} className="label">Texto de prévia <span className="text-graphite-muted font-normal">(aparece ao lado do assunto)</span></label>
          <input id={id("preheader")} name={id("preheader")} value={c.preheader ?? ""} onChange={set("preheader")} className="input" />
        </div>

        {modo === "blocos" ? (
          <>
            <input type="hidden" name={id("titulo")} value={tituloBlocos || c.titulo} />
            <input type="hidden" name={id("texto")} value={c.texto} />
            <BlocosEditor p={p} blocos={blocos} setBlocos={setBlocos} estilo={estilo} setEstilo={setEstilo} />
            <p className="text-xs text-graphite-muted">Variáveis que funcionam nos textos: {vars}. Dica: imagens leves (até 1 MB) chegam mais rápido e evitam o spam.</p>
          </>
        ) : (
          <>
            <div>
              <label htmlFor={id("titulo")} className="label">Título (dentro do e-mail)</label>
              <input id={id("titulo")} name={id("titulo")} value={c.titulo} onChange={set("titulo")} required className="input" />
            </div>
            <div>
              <label htmlFor={id("texto")} className="label">Texto</label>
              <textarea id={id("texto")} name={id("texto")} value={c.texto} onChange={set("texto")} rows={9} required className="input h-auto py-3 leading-relaxed" />
              <p className="text-xs text-graphite-muted mt-1">Linha em branco separa parágrafos. **texto** fica em negrito. Variáveis: {vars}</p>
            </div>
            <div>
              <label htmlFor={id("imagemUrl")} className="label">Imagem <span className="text-graphite-muted font-normal">(link https, opcional)</span></label>
              <input id={id("imagemUrl")} name={id("imagemUrl")} value={c.imagemUrl ?? ""} onChange={set("imagemUrl")} className="input" placeholder="https://asfaltomulti.com.br/wp-content/uploads/..." />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={id("botaoTexto")} className="label">Texto do botão</label>
                <input id={id("botaoTexto")} name={id("botaoTexto")} value={c.botaoTexto ?? ""} onChange={set("botaoTexto")} className="input" />
              </div>
              <div>
                <label htmlFor={id("botaoUrl")} className="label">Link do botão</label>
                <input id={id("botaoUrl")} name={id("botaoUrl")} value={c.botaoUrl ?? ""} onChange={set("botaoUrl")} className="input" placeholder="https://" />
              </div>
            </div>
          </>
        )}
      </div>
      <div className="flex flex-col gap-1 lg:sticky lg:top-4 self-start w-full">
        <div className="flex items-center justify-between gap-2">
          <span className="label">Pré-visualização</span>
          <div role="radiogroup" aria-label="Tamanho da tela" className="inline-flex rounded-full bg-[#F4F2F1] p-1">
            {([["pc", "Computador"], ["celular", "Celular"]] as const).map(([v, r]) => (
              <button key={v} type="button" role="radio" aria-checked={tela === v} onClick={() => setTela(v)}
                className={`px-3 min-h-[36px] rounded-full text-xs font-semibold ${tela === v ? "bg-white shadow" : "text-graphite"}`}>{r}</button>
            ))}
          </div>
        </div>
        <iframe title="Pré-visualização do e-mail" srcDoc={html} sandbox=""
          className={`h-[640px] rounded-xl border border-surface-line bg-white mx-auto ${tela === "celular" ? "w-[375px]" : "w-full"}`} />
      </div>
    </div>
  );
}
