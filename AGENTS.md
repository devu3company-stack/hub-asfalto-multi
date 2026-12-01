# Instruções para agentes (Codex e outros)

**Antes de qualquer coisa, leia o arquivo `CLAUDE.md` nesta mesma pasta.** Ele tem todo o contexto do projeto:
o que já existe, como publicar, as pendências e as regras de trabalho. O mesmo arquivo vale para o Claude Code e para o Codex.

Resumo das regras (detalhes no CLAUDE.md):
- Responda sempre em português do Brasil.
- Nunca commitar `.env`, tokens ou senhas, nem repetir credenciais em respostas. O repositório é público.
- Antes de subir: `npx tsc --noEmit -p .` e `npx next lint --dir src`.
- Mudou o banco? Edite `src/db/schema.ts` e gere a migração com `npm run db:generate -- --name <nome>`.
- Publicar: `bash scripts/publicar.sh` (ou `scripts\publicar.ps1`); com `--whatsapp` se mexeu no gateway.
- Apagar dados de produção só com confirmação explícita do Jesimiel.
- Textos da interface em pt-BR simples, neutros em gênero; alvos de toque de pelo menos 44 px e `label` em todo campo.
- Ao terminar uma mudança importante, atualize o `CLAUDE.md` para o próximo agente (Claude ou Codex) saber.
