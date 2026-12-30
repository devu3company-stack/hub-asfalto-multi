"use server";
import { revalidatePath } from "next/cache";
import { audit, requireModule } from "@/lib/auth";
import { setSetting } from "@/lib/settings";
import { moverItem, removerItem, salvarItem, salvarRecesso, salvarTempoResposta } from "@/lib/ia-treino";
import { testarIA } from "@/lib/whatsapp/service";

type Estado = { ok: boolean; message: string } | undefined;

export async function salvarInstrucoes(_p: Estado, form: FormData): Promise<Estado> {
  const u = await requireModule("ia", "edit");
  const instr = String(form.get("instrucoes") ?? "").trim();
  if (instr.length < 20) return { ok: false, message: "Escreva pelo menos uma frase sobre como a IA deve atender." };
  await setSetting("ia.instrucoes", instr.slice(0, 6000));
  await audit(u.id, "ia.instrucoes");
  revalidatePath("/ia");
  return { ok: true, message: "Instruções salvas. Já valem para as próximas respostas." };
}

export async function salvarConhecimento(_p: Estado, form: FormData): Promise<Estado> {
  const u = await requireModule("ia", "edit");
  const titulo = String(form.get("titulo") ?? "").trim();
  const texto = String(form.get("texto") ?? "").trim();
  if (!titulo || !texto) return { ok: false, message: "Preencha o assunto e o texto." };
  await salvarItem({ id: String(form.get("id") ?? "") || undefined, titulo, texto, ativo: form.get("ativo") === "1" });
  await audit(u.id, "ia.conhecimento.salvar", titulo);
  revalidatePath("/ia");
  return { ok: true, message: "Salvo." };
}

export async function excluirConhecimento(form: FormData) {
  const u = await requireModule("ia", "edit");
  await removerItem(String(form.get("id")));
  await audit(u.id, "ia.conhecimento.excluir");
  revalidatePath("/ia");
}

export async function moverConhecimento(form: FormData) {
  await requireModule("ia", "edit");
  await moverItem(String(form.get("id")), form.get("dir") === "1" ? 1 : -1);
  revalidatePath("/ia");
}

export type Teste = { texto?: string; erro?: string; passaria?: boolean; pergunta?: string } | undefined;

export async function testar(_p: Teste, form: FormData): Promise<Teste> {
  await requireModule("ia", "view");
  const pergunta = String(form.get("pergunta") ?? "").trim().slice(0, 1000);
  if (!pergunta) return { erro: "Escreva uma pergunta de cliente." };
  try { return { ...(await testarIA(pergunta)), pergunta }; }
  catch (e) { return { erro: e instanceof Error ? e.message : "Falha ao falar com a IA.", pergunta }; }
}

export async function salvarTempo(_p: Estado, form: FormData): Promise<Estado> {
  const u = await requireModule("ia", "edit");
  const esperaSeg = Number(String(form.get("esperaSeg") ?? "").replace(",", "."));
  const maxDigitarSeg = Number(String(form.get("maxDigitarSeg") ?? "0").replace(",", ".")) || 0;
  if (!(esperaSeg >= 2 && esperaSeg <= 300)) return { ok: false, message: "A espera precisa ficar entre 2 e 300 segundos." };
  if (!(maxDigitarSeg >= 0 && maxDigitarSeg <= 120)) return { ok: false, message: "O tempo de digitação vai de 0 a 120 segundos." };
  await salvarTempoResposta({ esperaSeg: Math.round(esperaSeg), digitar: form.get("digitar") === "1", maxDigitarSeg: Math.round(maxDigitarSeg) });
  await audit(u.id, "ia.tempo", `${esperaSeg}s`);
  revalidatePath("/ia");
  return { ok: true, message: "Tempo de resposta salvo." };
}

export async function salvarRecessoIA(_p: Estado, form: FormData): Promise<Estado> {
  const u = await requireModule("ia", "edit");
  const mensagem = String(form.get("mensagem") ?? "").trim().slice(0, 600);
  const ligado = form.get("ligado") === "1";
  if (ligado && mensagem.length < 10) return { ok: false, message: "Escreva a mensagem do recesso." };
  await salvarRecesso({ ligado, mensagem });
  await audit(u.id, "ia.recesso", ligado ? "ligado" : "desligado");
  revalidatePath("/ia");
  return { ok: true, message: ligado ? "Recesso ligado." : "Recesso desligado: quem pedir uma pessoa volta a ser passado para a equipe." };
}
