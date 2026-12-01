"use client";
import { ACEITA_MIDIA, ROTULO_CATEGORIA, ROTULO_MIDIA, previaModelo, type ModeloPronto } from "@/lib/whatsapp/modelos";

/** Escolha do modelo aprovado. Os que o hub não envia aparecem desativados. */
export function ModeloSelect({ id, modelos, valor, onChange }: { id: string; modelos: ModeloPronto[]; valor: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="label">Modelo aprovado</label>
      <select id={id} name="modelo" value={valor} onChange={(e) => onChange(e.target.value)} className="input">
        <option value="">Escolha…</option>
        {modelos.map((m) => (
          <option key={m.id} value={m.id} disabled={!!m.motivo}>
            {m.nome} · {m.idioma}{m.categoria ? ` · ${ROTULO_CATEGORIA[m.categoria] ?? m.categoria}` : ""}{m.motivo ? " (não suportado)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Campos do modelo (enviados como `var_<chave>`), arquivo do cabeçalho e prévia. */
export default function ModeloCampos({ idBase, modelo, valores, onChange, arquivo, previa, variaveis }: {
  idBase: string; modelo: ModeloPronto; valores: Record<string, string>; onChange: (v: Record<string, string>) => void;
  /** Nome do campo de arquivo do cabeçalho neste formulário. */
  arquivo: string;
  /** Valores usados só na prévia (nos disparos: já com os dados de um contato). */
  previa?: Record<string, string>;
  /** Atalhos como {{primeiro_nome}} para inserir no campo. */
  variaveis?: string[];
}) {
  return (
    <div className="flex flex-col gap-3">
      {modelo.midia && (
        <div>
          <label htmlFor={`${idBase}-arquivo`} className="label">{ROTULO_MIDIA[modelo.midia]}</label>
          <input id={`${idBase}-arquivo`} type="file" name={arquivo} accept={ACEITA_MIDIA[modelo.midia]} className="text-sm min-h-[44px]" />
        </div>
      )}
      {modelo.campos.map((c) => (
        <div key={c.chave}>
          <label htmlFor={`${idBase}-${c.chave}`} className="label">{c.rotulo}</label>
          <input id={`${idBase}-${c.chave}`} name={`var_${c.chave}`} value={valores[c.chave] ?? ""} onChange={(e) => onChange({ ...valores, [c.chave]: e.target.value })} className="input" />
          {variaveis && (
            <div className="flex flex-wrap gap-1 mt-1">
              {variaveis.map((v) => (
                <button type="button" key={v} aria-label={`Inserir ${v} em ${c.rotulo}`} onClick={() => onChange({ ...valores, [c.chave]: `${valores[c.chave] ?? ""}${valores[c.chave] ? " " : ""}${v}` })}
                  className="text-xs px-3 min-h-[44px] rounded-full bg-surface hover:bg-brand-soft">{v}</button>
              ))}
            </div>
          )}
        </div>
      ))}
      <div className="rounded-2xl bg-[#E7F6E9] p-3">
        <p className="text-xs font-semibold text-graphite mb-1">Prévia</p>
        <p className="text-sm whitespace-pre-wrap break-words bg-white rounded-xl p-3 shadow-sm max-w-md">{previaModelo(modelo, previa ?? valores)}</p>
      </div>
    </div>
  );
}
