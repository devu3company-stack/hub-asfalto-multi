"use client";
import { useEffect, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import ModeloCampos, { ModeloSelect } from "@/components/ModeloCampos";
import type { ModeloPronto } from "@/lib/whatsapp/modelos";
import { enviarModeloAcao, modelosDoNumero } from "./actions";

function Botao() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" disabled={pending}>{pending ? "Enviando..." : "Enviar modelo"}</button>;
}

/**
 * Envio de modelo aprovado (API oficial). Com `chat`, envia na conversa aberta;
 * sem `chat`, pede o número (primeira mensagem para um cliente).
 */
export default function EnviarModelo({ chat, numero, conexoes, aberto = false }: { chat?: string; numero?: string; conexoes: { id: string; nome: string }[]; aberto?: boolean }) {
  const [ver, setVer] = useState(aberto);
  const [cx, setCx] = useState(conexoes[0]?.id ?? "");
  const [lista, setLista] = useState<ModeloPronto[] | null>(null);
  const [erro, setErro] = useState("");
  const [id, setId] = useState("");
  const [valores, setValores] = useState<Record<string, string>>({});
  const [state, action] = useFormState(enviarModeloAcao, undefined);
  const modelo = lista?.find((m) => m.id === id);

  useEffect(() => {
    if (!ver || !cx) return;
    let vale = true;
    setLista(null); setErro(""); setId(""); setValores({});
    modelosDoNumero(cx)
      .then((r) => { if (!vale) return; setLista(r.modelos); setErro(r.erro ?? ""); })
      .catch(() => { if (vale) { setLista([]); setErro("Não consegui buscar os modelos. Tente de novo."); } });
    return () => { vale = false; };
  }, [ver, cx]);
  useEffect(() => { if (state?.ok) { setId(""); setValores({}); } }, [state]);

  const ids = chat ?? "novo";
  return (
    <div className="flex flex-col gap-2">
      <button type="button" aria-expanded={ver} onClick={() => setVer(!ver)} className="btn-outline w-fit">{ver ? "Fechar modelos" : "Enviar modelo aprovado"}</button>
      {ver && (
        <form action={action} className="flex flex-col gap-3 max-h-[55dvh] overflow-y-auto rounded-xl border border-surface-line bg-white p-3">
          {chat ? <><input type="hidden" name="chat" value={chat} /><input type="hidden" name="conexao" value={cx} /></> : (
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="mod-cx" className="label">Número oficial</label>
                <select id="mod-cx" name="conexao" value={cx} onChange={(e) => setCx(e.target.value)} className="input">{conexoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
              </div>
              <div>
                <label htmlFor="mod-num" className="label">Número do cliente (com DDD)</label>
                <input id="mod-num" name="numero" inputMode="tel" defaultValue={numero} required className="input" placeholder="19 99999-9999" />
              </div>
            </div>
          )}
          {lista === null && <p role="status" className="text-sm text-graphite">Buscando os modelos na Meta...</p>}
          {erro && <p role="alert" className="text-sm text-[#A0261C]">{erro}</p>}
          {lista && !erro && !lista.length && <p className="text-sm text-graphite">Nenhum modelo aprovado nesta conta. Crie no Gerenciador do WhatsApp (Modelos de mensagem) e espere a aprovação.</p>}
          {!!lista?.length && <ModeloSelect id={`mod-${ids}`} modelos={lista} valor={id} onChange={(v) => { setId(v); setValores({}); }} />}
          {modelo && (
            <>
              <ModeloCampos key={modelo.id} idBase={`mod-${ids}`} modelo={modelo} valores={valores} onChange={setValores} arquivo="arquivo" />
              <p className="text-xs text-graphite-muted">A Meta cobra pelas mensagens de modelo, conforme a categoria e a tabela dela.</p>
              <div><Botao /></div>
            </>
          )}
          {state?.message && <p role={state.ok ? "status" : "alert"} className={`text-sm ${state.ok ? "text-[#1E6B34]" : "text-[#A0261C]"}`}>{state.message}</p>}
        </form>
      )}
    </div>
  );
}
