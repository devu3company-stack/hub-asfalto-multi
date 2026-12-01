"use client";
import { useState } from "react";
import { GATILHOS, PASSOS, VARIAVEIS, moverParaVao, novoPasso, pendenciaDoPasso, resumoGatilho, resumoPasso, type Passo } from "@/lib/automacoes/definicoes";
import CampoInput from "./CampoInput";

/**
 * Construtor visual: a mesma automação (um gatilho e uma sequência de passos) desenhada como fluxo.
 * As paradas aparecem com o desvio "Sim → termina"; o caminho "Não" segue para o passo de baixo.
 */
const GRUPOS_DE_PASSOS: [string, string[]][] = [
  ["Tempo", ["esperar"]],
  ["Mensagens", ["whatsapp", "email", "orcamento", "enviar_manual", "responder_ia", "pesquisa_nps"]],
  ["Funil de vendas", ["criar_lead", "tarefa", "mover_etapa", "marcar_perdida", "tag"]],
  ["Parar quando", ["parar_se_respondeu", "parar_se_fechou", "parar_se_comprou"]],
];
const PERGUNTA: Record<string, string> = {
  parar_se_respondeu: "O cliente respondeu?",
  parar_se_fechou: "A negociação fechou ou mudou de etapa?",
  parar_se_comprou: "O cliente comprou?",
};

const borda = (editando: boolean, cor?: string) => (editando ? cor : "#DAD6D3");

type Props = {
  gatilho: string; gatilhoConfig: Record<string, unknown>; passos: Passo[]; etapas: string[]; lojas: { id: string; nome: string }[];
  onGatilho: (gatilho: string, config: Record<string, unknown>) => void;
  onPassos: (passos: Passo[]) => void;
};

export default function Fluxo({ gatilho, gatilhoConfig, passos, etapas, lojas, onGatilho, onPassos }: Props) {
  const [aberto, setAberto] = useState<string | null>(null); // "gatilho" ou o id do passo
  const [inserindo, setInserindo] = useState<number | null>(null);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [aviso, setAviso] = useState("");
  const g = GATILHOS[gatilho];

  const abrir = (id: string) => { setAberto((a) => (a === id ? null : id)); setInserindo(null); };
  function inserir(vao: number, tipo: string) {
    const novo = novoPasso(tipo);
    onPassos([...passos.slice(0, vao), novo, ...passos.slice(vao)]);
    setInserindo(null); setAberto(novo.id);
    setAviso(`Passo ${vao + 1} adicionado: ${PASSOS[tipo].rotulo}.`);
  }
  function mover(de: number, vao: number) {
    const nova = moverParaVao(passos, de, vao);
    if (nova === passos) return;
    onPassos(nova);
    setAviso(`Passo movido para a posição ${nova.indexOf(passos[de]) + 1}.`);
  }
  const mudar = (i: number, p: Partial<Passo>) => onPassos(passos.map((s, j) => (j === i ? { ...s, ...p } : s)));

  /** Ligação entre duas caixas: botão "+" e lugar para soltar um passo arrastado. */
  const vao = (i: number) => (
    <div className="w-full flex flex-col items-center" onKeyDown={(e) => { if (e.key === "Escape") setInserindo(null); }}
      onDragOver={(e) => { if (arrastando !== null) e.preventDefault(); }}
      onDrop={(e) => { e.preventDefault(); if (arrastando !== null) mover(arrastando, i); setArrastando(null); }}>
      <span aria-hidden className="w-0.5 h-3 bg-[#C9C4C1]" />
      <button type="button" aria-expanded={inserindo === i} aria-label={`Adicionar passo na posição ${i + 1}`}
        onClick={() => { setInserindo(inserindo === i ? null : i); setAberto(null); }}
        className={`w-11 h-11 rounded-full border-2 bg-white text-xl leading-none ${arrastando !== null ? "border-dashed border-brand bg-brand-soft" : "border-[#C9C4C1] hover:border-brand"}`}>+</button>
      {inserindo === i && (
        <div className="card w-full max-w-xl mt-2 flex flex-col gap-3 shadow-lg">
          {GRUPOS_DE_PASSOS.map(([titulo, tipos]) => (
            <div key={titulo}>
              <p className="text-xs font-semibold text-graphite mb-1">{titulo}</p>
              <div className="flex flex-wrap gap-2">
                {tipos.map((t) => (
                  <button key={t} type="button" onClick={() => inserir(i, t)} className="min-h-[44px] px-3 rounded-xl border border-surface-line bg-white text-sm text-left hover:bg-brand-soft"
                    style={{ borderLeft: `4px solid ${PASSOS[t].cor}` }}>{PASSOS[t].rotulo}</button>
                ))}
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setInserindo(null)} className="btn-outline w-fit">Cancelar</button>
        </div>
      )}
      <span aria-hidden className="w-0.5 h-3 bg-[#C9C4C1]" />
    </div>
  );

  return (
    <div className="rounded-2xl border border-surface-line bg-[#F8F7F6] p-3 sm:p-5">
      <p className="text-xs text-graphite mb-3">Toque numa caixa para editar e no + para incluir um passo. No computador, dá para arrastar as caixas e soltar num +. Depois, toque em Salvar automação.</p>
      <p role="status" className="sr-only">{aviso}</p>
      <div className="flex flex-col items-center">
        <div className="w-full max-w-xl">
          <button type="button" aria-expanded={aberto === "gatilho"} onClick={() => abrir("gatilho")}
            className={`w-full text-left rounded-2xl bg-brand-soft border-2 p-4 ${aberto === "gatilho" ? "border-brand-dark" : "border-brand"}`}>
            <span className="block text-xs font-bold text-brand-text">Quando</span>
            <span className="block font-semibold">{g?.rotulo ?? gatilho}</span>
            <span className="block text-sm text-graphite break-words">{resumoGatilho(gatilho, gatilhoConfig)}</span>
          </button>
          {aberto === "gatilho" && (
            <div className="card mt-2 grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2"><label htmlFor="fl-gatilho" className="label">Gatilho</label>
                <select id="fl-gatilho" value={gatilho} onChange={(e) => onGatilho(e.target.value, {})} className="input">
                  {Object.entries(GATILHOS).map(([k, v]) => <option key={k} value={k}>{v.rotulo}</option>)}</select>
                <p className="text-xs text-graphite-muted mt-1">{g?.descricao}</p></div>
              {g?.campos.map((c) => <CampoInput key={c.k} c={c} idBase="fl-g" valor={gatilhoConfig[c.k]} etapas={etapas} lojas={lojas}
                onChange={(v) => onGatilho(gatilho, { ...gatilhoConfig, [c.k]: v })} />)}
            </div>
          )}
        </div>

        <ol className="w-full flex flex-col items-center" aria-label="Passos do fluxo, na ordem">
          {passos.map((s, i) => {
            const def = PASSOS[s.tipo];
            const parada = s.tipo in PERGUNTA;
            const falta = pendenciaDoPasso(s);
            const editando = aberto === s.id;
            return (
              <li key={s.id} className="w-full flex flex-col items-center">
                {vao(i)}
                <div className="w-full max-w-xl">
                  <button type="button" draggable aria-expanded={editando} onClick={() => abrir(s.id)}
                    onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); setArrastando(i); setInserindo(null); }}
                    onDragEnd={() => setArrastando(null)}
                    className={`w-full text-left bg-white p-4 border-2 cursor-grab ${parada ? "rounded-[2rem] border-dashed" : "rounded-2xl"} ${editando ? "shadow-lg" : ""} ${arrastando === i ? "opacity-50" : ""}`}
                    style={{ borderTopColor: borda(editando, def?.cor), borderRightColor: borda(editando, def?.cor), borderBottomColor: borda(editando, def?.cor), borderLeftColor: def?.cor, borderLeftWidth: 6 }}>
                    <span className="block text-xs font-bold text-graphite">{parada ? `Passo ${i + 1} · Parada` : `Passo ${i + 1}`}</span>
                    <span className="block font-semibold">{parada ? PERGUNTA[s.tipo] : def?.rotulo ?? s.tipo}</span>
                    {parada ? (
                      <span className="flex flex-wrap gap-2 mt-2 text-xs font-semibold">
                        <span className="badge bg-[#FDE2DF] text-[#A0261C]">Sim → termina aqui</span>
                        <span className="badge bg-[#E1F3E5] text-[#1E6B34]">Não → segue ↓</span>
                      </span>
                    ) : <span className="block text-sm text-graphite break-words">{resumoPasso(s)}</span>}
                    {falta && <span className="badge bg-[#FBF0CC] text-[#7A5A00] mt-2">{falta}</span>}
                  </button>
                  {editando && (
                    <div className="card mt-2 flex flex-col gap-3">
                      <div><label htmlFor={`fl-t-${s.id}`} className="label">O que este passo faz</label>
                        <select id={`fl-t-${s.id}`} value={s.tipo} onChange={(e) => mudar(i, { tipo: e.target.value, config: novoPasso(e.target.value).config })} className="input">
                          {Object.entries(PASSOS).map(([k, v]) => <option key={k} value={k}>{v.rotulo}</option>)}</select></div>
                      {!!def?.campos.length && (
                        <div className="grid sm:grid-cols-2 gap-3">
                          {def.campos.map((c) => <CampoInput key={c.k} c={c} idBase={`fl-${s.id}`} valor={s.config[c.k]} etapas={etapas} lojas={lojas}
                            onChange={(v) => mudar(i, { config: { ...s.config, [c.k]: v } })} />)}
                        </div>
                      )}
                      {(s.tipo === "whatsapp" || s.tipo === "email") && (
                        <p className="text-xs text-graphite-muted">Pode usar: {VARIAVEIS.map((x) => <code key={x.v} title={x.r} className="mr-1.5">{x.v}</code>)}</p>
                      )}
                      <div className="flex flex-wrap gap-2 border-t border-surface-line pt-3">
                        <button type="button" disabled={i === 0} onClick={() => mover(i, i - 1)} className="btn-outline">↑ Subir</button>
                        <button type="button" disabled={i === passos.length - 1} onClick={() => mover(i, i + 2)} className="btn-outline">↓ Descer</button>
                        <button type="button" onClick={() => { const copia = { ...novoPasso(s.tipo), config: { ...s.config } }; onPassos([...passos.slice(0, i + 1), copia, ...passos.slice(i + 1)]); setAberto(copia.id); setAviso("Passo duplicado."); }} className="btn-outline">Duplicar</button>
                        <button type="button" onClick={() => { onPassos(passos.filter((_, j) => j !== i)); setAberto(null); setAviso(`Passo ${i + 1} removido.`); }} className="btn-outline text-[#A0261C] border-[#A0261C] ml-auto">Remover</button>
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {vao(passos.length)}
        <p className="rounded-full bg-graphite-dark text-white text-sm font-semibold px-5 py-2">Fim</p>
        {!passos.length && <p className="text-sm text-graphite mt-3">Esta automação ainda não tem passos. Toque no + para começar.</p>}
      </div>
    </div>
  );
}
