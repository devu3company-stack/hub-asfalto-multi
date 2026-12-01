#!/usr/bin/env bash
# Roda NA VPS, uma vez, antes de deixar o repositório privado no GitHub.
# Cria uma chave só de leitura para o servidor baixar o código e mostra a chave pública
# para colar em GitHub › repositório › Settings › Deploy keys › Add deploy key (sem marcar "Allow write access").
set -euo pipefail
CHAVE=/root/.ssh/hub_deploy
PASTA=/root/hub-asfalto-multi
mkdir -p /root/.ssh && chmod 700 /root/.ssh
[ -f "$CHAVE" ] || ssh-keygen -t ed25519 -N "" -C "hub-asfalto-vps" -f "$CHAVE" >/dev/null
grep -q "Host github-hub" /root/.ssh/config 2>/dev/null || cat >> /root/.ssh/config <<CFG

Host github-hub
  HostName github.com
  User git
  IdentityFile $CHAVE
  IdentitiesOnly yes
CFG
chmod 600 /root/.ssh/config
ssh-keyscan -t ed25519 github.com 2>/dev/null >> /root/.ssh/known_hosts
git -C "$PASTA" remote set-url origin git@github-hub:devu3company-stack/hub-asfalto-multi.git
echo
echo "==== COPIE A LINHA ABAIXO (chave pública, pode mostrar) ===="
cat "$CHAVE.pub"
echo "============================================================="
echo "Cole em: https://github.com/devu3company-stack/hub-asfalto-multi/settings/keys/new"
echo "Título: VPS Hostinger — NÃO marque 'Allow write access'."
echo "Depois teste aqui com:  git -C $PASTA fetch && echo CHAVE-OK"
