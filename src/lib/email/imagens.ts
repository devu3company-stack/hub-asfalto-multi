import "server-only";
import { existsSync } from "fs";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { createId } from "@paralleldrive/cuid2";

/** Imagens dos e-mails ficam no volume de dados e são servidas em /api/email/img/<arquivo> (público). */
const dir = () => process.env.EMAIL_IMG_DIR
  ?? (existsSync("/app/data") ? "/app/data/email-imagens" : path.join(process.cwd(), "data", "email-imagens"));

const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp" };
export const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };
export const NOME_OK = /^[a-z0-9]{20,32}\.(jpg|png|gif|webp)$/;
export const MAX_IMG = 5 * 1024 * 1024;

export async function salvarImagem(f: File) {
  const ext = TIPOS[f.type];
  if (!ext) throw new Error("Use uma imagem JPG, PNG, GIF ou WEBP.");
  if (f.size > MAX_IMG) throw new Error("A imagem passa de 5 MB. Diminua antes de enviar (e-mails pesados vão para o spam).");
  await mkdir(dir(), { recursive: true });
  const nome = `${createId()}.${ext}`;
  await writeFile(path.join(dir(), nome), Buffer.from(await f.arrayBuffer()));
  return nome;
}

export async function lerImagem(nome: string) {
  if (!NOME_OK.test(nome)) return null;
  try { return await readFile(path.join(dir(), nome)); } catch { return null; }
}
