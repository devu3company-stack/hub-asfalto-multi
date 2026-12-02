"use client";
import { useEffect, useRef, useState } from "react";

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** Campo da chave de acesso com leitura do código de barras da DANFE pela câmera (Chrome/Android). */
export default function LerChave() {
  const [chave, setChave] = useState("");
  const [lendo, setLendo] = useState(false);
  const [aviso, setAviso] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const parar = useRef<() => void>(() => {});

  useEffect(() => () => parar.current(), []);

  const ler = async () => {
    setAviso("");
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!BD) { setAviso("Este navegador não lê código de barras. Use o Chrome no Android ou digite os 44 números."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      setLendo(true);
      const det = new BD({ formats: ["code_128", "itf"] });
      let ativo = true;
      parar.current = () => { ativo = false; stream.getTracks().forEach((t) => t.stop()); setLendo(false); };
      requestAnimationFrame(async function loop() {
        if (!ativo) return;
        const v = video.current;
        if (v && !v.srcObject) { v.srcObject = stream; await v.play().catch(() => null); }
        if (v && v.readyState >= 2) {
          const r = await det.detect(v).catch(() => []);
          const achou = r.map((x) => x.rawValue.replace(/\D/g, "")).find((x) => x.length === 44);
          if (achou) { setChave(achou); parar.current(); return; }
        }
        setTimeout(() => requestAnimationFrame(loop), 150);
      });
    } catch { setAviso("Não consegui abrir a câmera. Libere o acesso à câmera ou digite a chave."); }
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="chave" className="label">Chave de acesso da nota (44 números)</label>
      <div className="flex flex-wrap gap-2">
        <input id="chave" name="chave" value={chave} onChange={(e) => setChave(e.target.value)} inputMode="numeric" autoComplete="off" className="input grow min-w-[220px] font-mono" placeholder="Leia o código de barras da DANFE" />
        <button type="button" onClick={lendo ? () => parar.current() : ler} className="btn-outline h-11">{lendo ? "Parar câmera" : "📷 Ler código de barras"}</button>
      </div>
      {lendo && <video ref={video} playsInline muted className="w-full max-w-md rounded-xl border border-surface-line" aria-label="Câmera lendo o código de barras" />}
      {aviso && <p role="alert" className="text-sm text-[#A0261C]">{aviso}</p>}
      <p className="text-xs text-graphite-muted">{chave.replace(/\D/g, "").length}/44 números</p>
    </div>
  );
}
