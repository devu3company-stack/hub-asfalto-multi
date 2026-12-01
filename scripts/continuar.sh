#!/usr/bin/env bash
# Prepara o Hub Asfalto Multi no seu computador e abre o Claude Code (ou o Codex, com HUB_AGENTE=codex) com o contexto do projeto.
# Uso (Mac, Linux ou Git Bash no Windows) — o repositório é privado, então o git pede seu login do GitHub:
#   git clone https://github.com/devu3company-stack/hub-asfalto-multi.git && cd hub-asfalto-multi && bash scripts/continuar.sh
set -euo pipefail

REPO="https://github.com/devu3company-stack/hub-asfalto-multi.git"
PASTA="${HUB_PASTA:-$HOME/hub-asfalto-multi}"
PORTA_DB=54329
ok()   { printf "\033[32m✔\033[0m %s\n" "$1"; }
aviso(){ printf "\033[33m!\033[0m %s\n" "$1"; }
erro() { printf "\033[31m✘\033[0m %s\n" "$1"; exit 1; }
gerar(){ node -e "console.log(require('crypto').randomBytes($1).toString('$2'))"; }

# 1) Ferramentas
command -v git  >/dev/null || erro "Instale o Git: https://git-scm.com/downloads"
command -v node >/dev/null || erro "Instale o Node.js 20 ou mais novo: https://nodejs.org"
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || erro "Seu Node é antigo ($(node -v)). Instale o 20 ou mais novo."
ok "Git e Node $(node -v)"

# 2) Código (baixa na primeira vez, atualiza nas próximas)
if [ -f "./CLAUDE.md" ] && grep -q "Hub Asfalto Multi" ./CLAUDE.md; then PASTA="$(pwd)"; fi
if [ -d "$PASTA/.git" ]; then
  git -C "$PASTA" pull --ff-only && ok "Código atualizado em $PASTA"
else
  git clone "$REPO" "$PASTA" && ok "Código baixado em $PASTA"
fi
cd "$PASTA"

# 3) Dependências
npm install --no-audit --no-fund && ok "Dependências instaladas"

# 4) Configuração local (.env.local) — nunca vai para o GitHub
if [ ! -f .env.local ]; then
  SENHA_DB="$(gerar 12 hex)"; SENHA_ADMIN="$(gerar 9 base64url)"
  cat > .env.local <<ENV
# Gerado por scripts/continuar.sh — só para desenvolvimento no seu computador.
DATABASE_URL="postgresql://hub:${SENHA_DB}@localhost:${PORTA_DB}/hub"
POSTGRES_PASSWORD="${SENHA_DB}"
APP_URL="http://localhost:3000"
SESSION_SECRET="$(gerar 48 base64)"
ENCRYPTION_KEY="$(gerar 32 base64)"
ADMIN_NAME="Jesimiel"
ADMIN_EMAIL="admin@local.test"
ADMIN_PASSWORD="${SENHA_ADMIN}"
WA_GATEWAY_TOKEN="$(gerar 24 hex)"
ENV
  ok "Criei o .env.local (login local: admin@local.test — a senha está no próprio .env.local)"
fi
set -a; . ./.env.local; set +a

# 5) Banco local (Docker). Sem Docker, aponte o DATABASE_URL do .env.local para um Postgres seu.
if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  if ! docker ps -a --format '{{.Names}}' | grep -qx hub-db-local; then
    docker run -d --name hub-db-local --restart unless-stopped -e POSTGRES_USER=hub -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
      -e POSTGRES_DB=hub -p ${PORTA_DB}:5432 -v hub-db-local:/var/lib/postgresql/data postgres:16-alpine >/dev/null
  else
    docker start hub-db-local >/dev/null
  fi
  for _ in $(seq 1 30); do docker exec hub-db-local pg_isready -U hub >/dev/null 2>&1 && break; sleep 1; done
  ok "Banco local rodando (porta ${PORTA_DB})"
  npm run -s db:migrate && npm run -s db:seed && ok "Banco atualizado"
else
  aviso "Docker não encontrado ou desligado: pulei o banco local. Para rodar o hub na sua máquina, instale o Docker Desktop e rode o script de novo."
fi

# 6) Agente: Claude Code (padrão) ou Codex — escolha com HUB_AGENTE=codex
AGENTE="${HUB_AGENTE:-claude}"
if [ "$AGENTE" = "codex" ]; then
  command -v codex >/dev/null || { npm install -g @openai/codex && ok "Codex instalado"; }
else
  command -v claude >/dev/null || { npm install -g @anthropic-ai/claude-code && ok "Claude Code instalado"; }
fi

echo
ok "Pronto. Para ver o hub no navegador: npm run dev  →  http://localhost:3000"
ok "Para publicar no servidor: bash scripts/publicar.sh"
echo
exec "$AGENTE" "Leia o CLAUDE.md e me diga, em poucas linhas, em que ponto o projeto está e o que está pendente." </dev/tty  # usa o teclado mesmo quando o script veio pelo "curl | bash"
