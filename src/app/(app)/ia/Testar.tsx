"use client";
import { useFormState, useFormStatus } from "react-dom";
import { testar } from "./actions";

function Enviar() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" disabled={pending}>{pending ? "A IA está pensando..." : "Perguntar"}</button>;
}

/** Simula uma mensagem de cliente e mostra o que a IA responderia. Nada é enviado no WhatsApp. */
export default function Testar() {
  const [r, action] = useFormState(testar, undefined);
  return (
    <form action={action} className="flex flex-col gap-3">
      <div>
        <label htmlFor="pergunta" className="label">Mensagem do cliente</label>
        <textarea id="pergunta" name="pergunta" rows={3} required defaultValue={r?.pergunta ?? ""} className="input h-auto py-3 text-sm" placeholder="Ex.: Quanto rende um saco de asfalto frio? Vocês entregam em Campinas?" />
      </div>
      <div><Enviar /></div>
      {r?.erro && <p role="status" className="text-sm text-[#A0261C]">{r.erro}</p>}
      {r?.texto && (
        <div role="status" className="rounded-xl bg-[#F8F7F6] p-3 text-sm flex flex-col gap-2">
          <p className="text-xs font-semibold text-graphite-muted">Resposta da IA</p>
          <p className="whitespace-pre-wrap">{r.texto}</p>
          {r.passaria && <p className="text-xs text-[#8A4B00]">Nessa conversa a IA passaria o atendimento para uma pessoa e pararia de responder.</p>}
        </div>
      )}
    </form>
  );
}
