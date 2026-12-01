"use client";
import { useRef, useState } from "react";
import { MODELOS_LP, TIPOS, novoBloco, type Bloco, type Campo, type Estilo, type TipoBloco } from "@/lib/email/blocos";
import { enviarImagemEmail } from "./actions";

/** Montador de e-mail por blocos, estilo landing page. */
export default function BlocosEditor({ p, blocos, setBlocos, estilo, setEstilo }: {
  p: string; blocos: Bloco[]; setBlocos: (b: Bloco[]) => void; estilo: Estilo; setEstilo: (e: Estilo) => void;
}) {
  const [aberto, setAberto] = useState<string | null>(blocos[0]?.id ?? null);
  const [menu, setMenu] = useState(false);
  const muda = (id: string, fn: (b: Bloco) => Bloco) => setBlocos(blocos.map((b) => (b.id === id ? fn(b) : b)));
  const mover = (i: number, dir: -1 | 1) => {
    const j = i + dir; if (j < 0 || j >= blocos.length) return;
    const n = [...blocos]; [n[i], n[j]] = [n[j], n[i]]; setBlocos(n);
  };
  const adicionar = (t: TipoBloco) => { const b = novoBloco(t); setBlocos([...blocos, b]); setAberto(b.id); setMenu(false); };

  return (
    <div className="flex flex-col gap-3">
      <fieldset className="grid sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#F8F7F6]">
        <legend className="font-semibold text-sm px-1">Aparência</legend>
        <div className="flex items-center gap-2">
          <input id={`${p}cor`} type="color" value={estilo.cor ?? "#C25A14"} onChange={(e) => setEstilo({ ...estilo, cor: e.target.value })} className="w-11 h-11 rounded-lg border border-surface-line" />
          <label htmlFor={`${p}cor`} className="text-sm">Cor dos botões e destaques</label>
        </div>
        <div className="flex items-center gap-2">
          <input id={`${p}fundo`} type="color" value={estilo.fundo ?? "#F4F2F1"} onChange={(e) => setEstilo({ ...estilo, fundo: e.target.value })} className="w-11 h-11 rounded-lg border border-surface-line" />
          <label htmlFor={`${p}fundo`} className="text-sm">Cor de fundo</label>
        </div>
        <div>
          <label htmlFor={`${p}cab`} className="label">Topo</label>
          <select id={`${p}cab`} value={estilo.cabecalho ?? "logo"} onChange={(e) => setEstilo({ ...estilo, cabecalho: e.target.value as Estilo["cabecalho"] })} className="input">
            <option value="logo">Logo da loja</option><option value="nenhum">Sem logo (comece com um banner)</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${p}fonte`} className="label">Letra</label>
          <select id={`${p}fonte`} value={estilo.fonte ?? "arial"} onChange={(e) => setEstilo({ ...estilo, fonte: e.target.value as Estilo["fonte"] })} className="input">
            <option value="arial">Moderna (Arial)</option><option value="verdana">Larga (Verdana)</option><option value="georgia">Clássica (Georgia)</option>
          </select>
        </div>
      </fieldset>

      {!blocos.length && (
        <div className="p-4 rounded-xl border border-dashed border-surface-line flex flex-col gap-2">
          <p className="text-sm font-semibold">Comece por um modelo ou adicione blocos um a um:</p>
          <div className="flex flex-wrap gap-2">
            {MODELOS_LP.map((m) => (
              <button key={m.id} type="button" className="btn-outline h-11" onClick={() => { const bs = m.blocos(); setBlocos(bs); setEstilo({ ...estilo, ...m.estilo }); setAberto(bs[0]?.id ?? null); }}>{m.nome}</button>
            ))}
          </div>
        </div>
      )}

      <ol className="flex flex-col gap-2">
        {blocos.map((b, i) => {
          const def = TIPOS[b.tipo];
          const resumo = b.d.titulo || b.d.texto || b.d.nome || b.d.codigo || b.d.alt || "";
          return (
            <li key={b.id} className="rounded-xl border border-surface-line bg-white">
              <div className="flex items-center gap-1 pl-3 pr-1">
                <button type="button" onClick={() => setAberto(aberto === b.id ? null : b.id)} aria-expanded={aberto === b.id}
                  className="grow text-left min-h-[44px] text-sm"><strong>{i + 1}. {def.rotulo}</strong>{resumo && <span className="text-graphite-muted"> — {resumo.slice(0, 40)}</span>}</button>
                <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir bloco" className="w-11 h-11 rounded-lg hover:bg-[#F4F2F1] disabled:opacity-30">↑</button>
                <button type="button" onClick={() => mover(i, 1)} disabled={i === blocos.length - 1} aria-label="Descer bloco" className="w-11 h-11 rounded-lg hover:bg-[#F4F2F1] disabled:opacity-30">↓</button>
                <button type="button" onClick={() => { const c = { ...structuredClone(b), id: novoBloco(b.tipo).id }; const n = [...blocos]; n.splice(i + 1, 0, c); setBlocos(n); }} aria-label="Duplicar bloco" className="w-11 h-11 rounded-lg hover:bg-[#F4F2F1]">⧉</button>
                <button type="button" onClick={() => setBlocos(blocos.filter((x) => x.id !== b.id))} aria-label="Excluir bloco" className="w-11 h-11 rounded-lg hover:bg-[#FBEAEA] text-[#A0261C]">✕</button>
              </div>
              {aberto === b.id && (
                <div className="flex flex-col gap-3 p-3 border-t border-surface-line">
                  <p className="text-xs text-graphite-muted">{def.descricao}</p>
                  {def.campos.map((c) => <CampoBloco key={c.k} id={`${p}${b.id}_${c.k}`} c={c} valor={b.d[c.k] ?? ""} muda={(v) => muda(b.id, (x) => ({ ...x, d: { ...x.d, [c.k]: v } }))} />)}
                  {def.itens && (
                    <div className="flex flex-col gap-3">
                      {(b.itens ?? []).map((it, j) => (
                        <fieldset key={j} className="flex flex-col gap-2 p-3 rounded-lg bg-[#F8F7F6]">
                          <legend className="text-sm font-semibold px-1">{def.itens!.rotulo} {j + 1}</legend>
                          {def.itens!.campos.map((c) => <CampoBloco key={c.k} id={`${p}${b.id}_${j}_${c.k}`} c={c} valor={it[c.k] ?? ""}
                            muda={(v) => muda(b.id, (x) => ({ ...x, itens: (x.itens ?? []).map((y, k) => (k === j ? { ...y, [c.k]: v } : y)) }))} />)}
                          <button type="button" className="text-sm text-[#A0261C] self-start min-h-[44px]" onClick={() => muda(b.id, (x) => ({ ...x, itens: (x.itens ?? []).filter((_, k) => k !== j) }))}>Remover produto</button>
                        </fieldset>
                      ))}
                      {(b.itens?.length ?? 0) < def.itens.max && (
                        <button type="button" className="btn-outline h-11 self-start" onClick={() => muda(b.id, (x) => ({ ...x, itens: [...(x.itens ?? []), { ...(TIPOS[b.tipo].padrao().itens?.[0] ?? {}) }] }))}>+ Produto</button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="relative">
        <button type="button" className="btn-primary h-11" aria-expanded={menu} onClick={() => setMenu(!menu)}>+ Adicionar bloco</button>
        {menu && (
          <div className="mt-2 grid sm:grid-cols-2 gap-2 p-3 rounded-xl border border-surface-line bg-white shadow-lg">
            {(Object.keys(TIPOS) as TipoBloco[]).map((t) => (
              <button key={t} type="button" onClick={() => adicionar(t)} className="text-left p-3 rounded-lg hover:bg-[#FFF4EC] min-h-[44px]">
                <span className="block text-sm font-semibold">{TIPOS[t].rotulo}</span>
                <span className="block text-xs text-graphite-muted">{TIPOS[t].descricao}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CampoBloco({ id, c, valor, muda }: { id: string; c: Campo; valor: string; muda: (v: string) => void }) {
  const arquivo = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const rotulo = <label htmlFor={id} className="label">{c.rotulo}{c.dica && <span className="text-graphite-muted font-normal"> ({c.dica})</span>}</label>;
  if (c.tipo === "textarea") return <div>{rotulo}<textarea id={id} value={valor} onChange={(e) => muda(e.target.value)} rows={4} className="input h-auto py-2 leading-relaxed" /></div>;
  if (c.tipo === "select") return <div>{rotulo}<select id={id} value={valor || c.opcoes?.[0]?.[0]} onChange={(e) => muda(e.target.value)} className="input">{c.opcoes?.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></div>;
  if (c.tipo === "cor") return (
    <div className="flex items-center gap-2">
      <input id={id} type="color" value={valor || "#2B2829"} onChange={(e) => muda(e.target.value)} className="w-11 h-11 rounded-lg border border-surface-line" />
      <label htmlFor={id} className="text-sm">{c.rotulo}</label>
    </div>
  );
  if (c.tipo === "imagem") {
    const enviar = async (f: File) => {
      setEnviando(true); setErro("");
      const fd = new FormData(); fd.append("arquivo", f);
      const r = await enviarImagemEmail(fd).catch(() => ({ ok: false, message: "Falha no envio." } as { ok: boolean; url?: string; message?: string }));
      setEnviando(false);
      if (r.ok && r.url) muda(r.url); else setErro(r.message ?? "Falha no envio.");
    };
    return (
      <div>
        {rotulo}
        <div className="flex flex-wrap items-center gap-2">
          {valor && /^https?:/.test(valor) && <img src={valor} alt="" className="w-16 h-16 object-cover rounded-lg border border-surface-line" />}
          <button type="button" className="btn-outline h-11" disabled={enviando} onClick={() => arquivo.current?.click()}>{enviando ? "Enviando..." : valor ? "Trocar foto" : "Enviar foto"}</button>
          <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/gif,image/webp" className="hidden" aria-label={`${c.rotulo}: escolher arquivo`}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(f); e.target.value = ""; }} />
          <input id={id} value={valor} onChange={(e) => muda(e.target.value)} className="input grow min-w-[180px]" placeholder="ou cole o link https://" />
        </div>
        {erro && <p role="alert" className="text-sm text-[#A0261C] mt-1">{erro}</p>}
      </div>
    );
  }
  return <div>{rotulo}<input id={id} value={valor} onChange={(e) => muda(e.target.value)} className="input" placeholder={c.tipo === "url" ? "https://" : undefined} /></div>;
}
