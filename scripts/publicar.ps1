# Publica no servidor o que já está no GitHub (branch main) e mostra o resultado.
# Uso:  powershell -File scripts\publicar.ps1            (app + migrações)
#       powershell -File scripts\publicar.ps1 -WhatsApp  (também reconstrói o gateway do WhatsApp)
param([switch]$WhatsApp)
$Vps = if ($env:HUB_VPS) { $env:HUB_VPS } else { "root@2.25.121.252" }
if (git status --porcelain) { Write-Host "! Há mudanças não enviadas. Faça commit e git push antes de publicar." -ForegroundColor Yellow; exit 1 }
git push -q origin HEAD 2>$null
$extra = if ($WhatsApp) { "cd /root/hub-asfalto-multi && docker compose -p hub-asfalto -f docker-compose.yml -f docker-compose.caddy.yml up -d --build whatsapp;" } else { "" }
ssh -t $Vps "setsid nohup /root/atualizar-hub.sh > /root/hub-update.out 2>&1 < /dev/null & sleep 2; echo 'Publicando... (leva uns 5 minutos)'; until grep -q 'FIM-' /root/hub-update.out; do sleep 5; done; tail -3 /root/hub-update.out; $extra grep -q 'FIM-0' /root/hub-update.out && echo 'OK - no ar: https://hub.u3company.com' || echo 'ERRO - veja /root/hub-update.out'"
