"use client";
import { useEffect, useRef, useState } from "react";
import { chaveValida } from "@/lib/compras/nfe";

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorCtor = (new (o: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> };

/** Câmera traseira em boa resolução: o código de barras da DANFE é longo e fino. */
const CAMERA: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
};

/** Só aceita uma leitura com 44 números e dígito verificador certo (evita leitura errada). */
function chaveDe(texto: string) {
  const c = texto.replace(/\D/g, "");
  return c.length === 44 && chaveValida(c) ? c : null;
}

/**
 * Campo da chave de acesso com leitura do código de barras da DANFE pela câmera.
 * Usa o leitor do próprio navegador quando existe (Chrome no Android) e, nos outros
 * (iPhone, Safari, Firefox), o leitor ZXing em JavaScript. Sempre dá para digitar.
 */
export default function LerChave() {
  const [chave, setChave] = useState("");
  const [lendo, setLendo] = useState(false);
  const [aviso, setAviso] = useState("");
  const [ok, setOk] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const parar = useRef<() => void>(() => {});

  useEffect(() => () => parar.current(), []);

  const achou = (c: string) => {
    setChave(c);
    setOk(true);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(120);
    parar.current();
  };

  const nativo = async (): Promise<DetectorCtor | null> => {
    const BD = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!BD) return null;
    try {
      const formatos = (await BD.getSupportedFormats?.()) ?? [];
      return formatos.includes("code_128") ? BD : null;
    } catch { return null; }
  };

  const lerNativo = async (BD: DetectorCtor, v: HTMLVideoElement) => {
    const stream = await navigator.mediaDevices.getUserMedia(CAMERA);
    v.srcObject = stream;
    await v.play().catch(() => null);
    const det = new BD({ formats: ["code_128", "itf"] });
    let ativo = true;
    parar.current = () => { ativo = false; stream.getTracks().forEach((t) => t.stop()); v.srcObject = null; setLendo(false); };
    const loop = async () => {
      if (!ativo) return;
      if (v.readyState >= 2) {
        const r = await det.detect(v).catch(() => []);
        const c = r.map((x) => chaveDe(x.rawValue)).find(Boolean);
        if (c) return achou(c);
      }
      setTimeout(loop, 150);
    };
    loop();
  };

  const lerZxing = async (v: HTMLVideoElement) => {
    const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
      import("@zxing/browser"),
      import("@zxing/library"),
    ]);
    const dicas = new Map<number, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.ITF]],
      [DecodeHintType.TRY_HARDER, true],
    ]);
    const leitor = new BrowserMultiFormatReader(dicas as never, { delayBetweenScanAttempts: 120 });
    let feito = false;
    const controles = await leitor.decodeFromConstraints(CAMERA, v, (res) => {
      if (feito || !res) return;
      const c = chaveDe(res.getText());
      if (c) { feito = true; achou(c); }
    });
    parar.current = () => { feito = true; controles.stop(); setLendo(false); };
  };

  const ler = async () => {
    setAviso("");
    setOk(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setAviso("Este navegador não abre a câmera. Digite os 44 números que ficam embaixo do código de barras.");
      return;
    }
    setLendo(true);
    // espera o <video> aparecer na tela
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const v = video.current;
    if (!v) { setLendo(false); return; }
    try {
      const BD = await nativo();
      if (BD) await lerNativo(BD, v);
      else await lerZxing(v);
    } catch (e) {
      setLendo(false);
      const nome = (e as { name?: string })?.name;
      setAviso(nome === "NotAllowedError"
        ? "A câmera foi bloqueada. Libere a câmera para este site nas configurações do navegador ou digite a chave."
        : "Não consegui abrir a câmera. Tente de novo ou digite os 44 números da chave.");
    }
  };

  const n = chave.replace(/\D/g, "").length;
  const valida = n === 44 && chaveValida(chave);

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="chave" className="label">Chave de acesso da nota (44 números)</label>
      <div className="flex flex-wrap gap-2">
        <input
          id="chave" name="chave" value={chave}
          onChange={(e) => { setChave(e.target.value); setOk(false); }}
          inputMode="numeric" autoComplete="off"
          className="input grow min-w-[220px] font-mono"
          placeholder="Leia o código de barras da DANFE"
        />
        <button type="button" onClick={lendo ? () => parar.current() : ler} className="btn-outline h-11 min-w-[44px]">
          {lendo ? "Parar câmera" : "📷 Ler código de barras"}
        </button>
      </div>

      <div className={lendo ? "relative w-full max-w-md" : "hidden"}>
        <video ref={video} playsInline muted autoPlay className="w-full rounded-xl border border-surface-line bg-black" aria-label="Câmera lendo o código de barras" />
        <div aria-hidden className="pointer-events-none absolute inset-x-4 top-1/2 h-16 -translate-y-1/2 rounded-lg border-2 border-brand/80" />
      </div>
      {lendo && (
        <p className="text-sm text-graphite">
          Aproxime até o código de barras da DANFE ocupar a largura da faixa laranja. Com boa luz e sem tremer, lê em poucos segundos.
        </p>
      )}

      {aviso && <p role="alert" className="text-sm text-[#A0261C]">{aviso}</p>}
      {ok && <p role="status" className="text-sm text-[#1F7A3A]">Chave lida ✔</p>}
      <p className="text-xs text-graphite-muted">
        {n}/44 números{n === 44 && !valida ? " · confira: o dígito final não bate" : ""}
      </p>
    </div>
  );
}
