"use client";
import { useEffect, useRef, useState } from "react";
import { concluirCoexistenciaAcao } from "../actions";

type FB = {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: { authResponse?: { code?: string } }) => void, o: Record<string, unknown>) => void;
};
declare global { interface Window { FB?: FB; fbAsyncInit?: () => void } }

type Props = { appId: string; configId: string; versao: string; falta: string[]; userId: string; nomeDono: string };

/** Botão "Conectar WhatsApp Business (coexistência)": abre o cadastro incorporado da Meta. */
export default function Coexistencia({ appId, configId, versao, falta, userId, nomeDono }: Props) {
  const [pronto, setPronto] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const sessao = useRef<{ waba_id?: string; phone_number_id?: string }>({});
  const [nome, setNome] = useState("");

  // Carrega o SDK da Meta uma vez.
  useEffect(() => {
    if (falta.length) return;
    const iniciar = () => { window.FB?.init({ appId, autoLogAppEvents: true, xfbml: false, version: versao }); setPronto(true); };
    if (window.FB) { iniciar(); return; }
    window.fbAsyncInit = iniciar;
    if (!document.getElementById("facebook-jssdk")) {
      const s = document.createElement("script");
      s.id = "facebook-jssdk"; s.async = true; s.defer = true; s.crossOrigin = "anonymous";
      s.src = "https://connect.facebook.net/pt_BR/sdk.js";
      document.body.appendChild(s);
    }
  }, [appId, versao, falta.length]);

  // A janela da Meta avisa por mensagem qual conta e número foram escolhidos.
  useEffect(() => {
    const ouvir = (ev: MessageEvent) => {
      if (!/(^|\.)facebook\.com$/.test(new URL(ev.origin).hostname)) return;
      try {
        const d = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
        if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (String(d.event).startsWith("FINISH")) sessao.current = { waba_id: d.data?.waba_id, phone_number_id: d.data?.phone_number_id };
        else if (d.event === "CANCEL") setMsg({ ok: false, texto: d.data?.error_message ? `A Meta informou: ${d.data.error_message}` : "A conexão foi cancelada antes de terminar." });
      } catch { /* mensagem de outro tipo */ }
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, []);

  const conectar = () => {
    if (!window.FB) return;
    setMsg(null);
    sessao.current = {};
    window.FB.login((r) => {
      const code = r.authResponse?.code;
      if (!code) { setOcupado(false); setMsg((m) => m ?? { ok: false, texto: "A janela da Meta foi fechada sem concluir." }); return; }
      setOcupado(true);
      // O evento com a conta às vezes chega logo depois do retorno: espera um pouco por ele.
      const tentar = async (n: number) => {
        const s = sessao.current;
        if (!s.waba_id && n > 0) { setTimeout(() => tentar(n - 1), 300); return; }
        if (!s.waba_id) { setOcupado(false); setMsg({ ok: false, texto: "A Meta não informou a conta do WhatsApp. Tente de novo." }); return; }
        const res = await concluirCoexistenciaAcao({ code, wabaId: s.waba_id, phoneNumberId: s.phone_number_id, userId, nome });
        setOcupado(false);
        setMsg({ ok: !!res?.ok, texto: res?.message ?? "" });
      };
      tentar(10);
    }, {
      config_id: configId,
      response_type: "code",
      override_default_response_type: true,
      extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="font-semibold">Conectar o WhatsApp Business do celular (coexistência)</p>
        <p className="text-sm text-graphite">O número continua funcionando no app WhatsApp Business do celular e passa a funcionar também no hub, pela API oficial. As mensagens enviadas pelo celular aparecem aqui, e o hub pede à Meta os contatos e até 6 meses de histórico.</p>
      </div>
      {falta.length > 0 ? (
        <p className="text-sm text-[#A0261C]">Para usar, preencha em Integrações › WhatsApp — API oficial: {falta.join(", ")}.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div><label htmlFor="coex-nome" className="label">Nome do número (opcional)</label>
            <input id="coex-nome" value={nome} onChange={(e) => setNome(e.target.value)} className="input w-64" placeholder="Ex.: Comercial" /></div>
          <button type="button" onClick={conectar} disabled={!pronto || ocupado} className="btn-primary h-11">
            {ocupado ? "Concluindo..." : !pronto ? "Carregando..." : `Conectar para ${nomeDono}`}
          </button>
        </div>
      )}
      <ul className="text-xs text-graphite-muted list-disc pl-5">
        <li>Na janela da Meta, entre com o Facebook do dono da empresa, escolha <strong>conectar um app WhatsApp Business existente</strong> e confirme o QR code que aparece no celular.</li>
        <li>O celular precisa do WhatsApp Business atualizado (2.24.17 ou mais novo). Grupos, listas de transmissão, mensagens temporárias e de visualização única não passam para o hub.</li>
        <li>Mensagens enviadas pelo celular continuam grátis. As enviadas pelo hub seguem o preço da API oficial.</li>
      </ul>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[#1E6B34]" : "text-[#A0261C]"}`}>{msg.texto}</p>}
    </div>
  );
}
