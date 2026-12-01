#!/usr/bin/env bash
# Prepara o Hub Asfalto Multi e abre o CODEX com o contexto do projeto (AGENTS.md + CLAUDE.md).
# Uso (Mac, Linux ou Git Bash):
#   curl -fsSL https://raw.githubusercontent.com/devu3company-stack/hub-asfalto-multi/main/scripts/codex.sh | bash
set -euo pipefail
export HUB_AGENTE=codex
PASTA="${HUB_PASTA:-$HOME/hub-asfalto-multi}"
if [ -f "$PASTA/scripts/continuar.sh" ]; then
  git -C "$PASTA" pull --ff-only
  cd "$PASTA" && exec bash scripts/continuar.sh </dev/tty
else
  # ?t= evita pegar uma cópia antiga guardada pelo GitHub
  curl -fsSL "https://raw.githubusercontent.com/devu3company-stack/hub-asfalto-multi/main/scripts/continuar.sh?t=$(date +%s)" | bash
fi
