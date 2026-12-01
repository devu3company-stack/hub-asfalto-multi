#!/usr/bin/env bash
# Publica no servidor o que já está no GitHub (branch main) e mostra o resultado.
# Uso:  bash scripts/publicar.sh            (app + migrações)
#       bash scripts/publicar.sh --whatsapp (também reconstrói o gateway do WhatsApp)
# Pede a senha do root da VPS (ou usa sua chave SSH, se já estiver cadastrada).
set -euo pipefail
VPS="${HUB_VPS:-root@2.25.121.252}"
if [ -n "$(git status --porcelain 2>/dev/null)" ]; then echo "! Há mudanças não enviadas. Faça commit e git push antes de publicar."; exit 1; fi
git push -q origin HEAD 2>/dev/null || true
EXTRA=""
[ "${1:-}" = "--whatsapp" ] && EXTRA="cd /root/hub-asfalto-multi && docker compose -p hub-asfalto -f docker-compose.yml -f docker-compose.caddy.yml up -d --build whatsapp;"
ssh -t "$VPS" "setsid nohup /root/atualizar-hub.sh > /root/hub-update.out 2>&1 < /dev/null & sleep 2; echo 'Publicando... (leva uns 5 minutos)';
  until grep -q 'FIM-' /root/hub-update.out; do sleep 5; done; tail -3 /root/hub-update.out; $EXTRA
  grep -q 'FIM-0' /root/hub-update.out && echo '✔ No ar: https://hub.u3company.com' || echo '✘ Deu erro: veja /root/hub-update.out'"
