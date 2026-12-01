# Prepara o Hub Asfalto Multi no Windows e abre o Claude Code (ou o Codex, com $env:HUB_AGENTE="codex") com o contexto do projeto.
# Uso (PowerShell) — o repositório é privado, então o git abre a janela de login do GitHub:
#   git clone https://github.com/devu3company-stack/hub-asfalto-multi.git; cd hub-asfalto-multi; powershell -ExecutionPolicy Bypass -File scripts\continuar.ps1
$ErrorActionPreference = "Stop"
$Repo  = "https://github.com/devu3company-stack/hub-asfalto-multi.git"
$Pasta = if ($env:HUB_PASTA) { $env:HUB_PASTA } else { Join-Path $HOME "hub-asfalto-multi" }
$PortaDb = 54329
function Ok($m)    { Write-Host "✔ $m" -ForegroundColor Green }
function Aviso($m) { Write-Host "! $m" -ForegroundColor Yellow }
function Erro($m)  { Write-Host "✘ $m" -ForegroundColor Red; exit 1 }
function Gerar($n, $fmt) { node -e "console.log(require('crypto').randomBytes($n).toString('$fmt'))" }

# 1) Ferramentas
if (-not (Get-Command git -ErrorAction SilentlyContinue))  { Erro "Instale o Git: https://git-scm.com/downloads" }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Erro "Instale o Node.js 20 ou mais novo: https://nodejs.org" }
if ([int](node -p "process.versions.node.split('.')[0]") -lt 20) { Erro "Seu Node é antigo ($(node -v)). Instale o 20 ou mais novo." }
Ok "Git e Node $(node -v)"

# 2) Código
if ((Test-Path ".\CLAUDE.md") -and (Select-String -Path ".\CLAUDE.md" -Pattern "Hub Asfalto Multi" -Quiet)) { $Pasta = (Get-Location).Path }
if (Test-Path (Join-Path $Pasta ".git")) { git -C $Pasta pull --ff-only; Ok "Código atualizado em $Pasta" }
else { git clone $Repo $Pasta; Ok "Código baixado em $Pasta" }
Set-Location $Pasta

# 3) Dependências
npm install --no-audit --no-fund; Ok "Dependências instaladas"

# 4) Configuração local (.env.local) — nunca vai para o GitHub
if (-not (Test-Path ".env.local")) {
  $SenhaDb = Gerar 12 hex; $SenhaAdmin = Gerar 9 base64url
  @"
# Gerado por scripts/continuar.ps1 — só para desenvolvimento no seu computador.
DATABASE_URL="postgresql://hub:$SenhaDb@localhost:$PortaDb/hub"
POSTGRES_PASSWORD="$SenhaDb"
APP_URL="http://localhost:3000"
SESSION_SECRET="$(Gerar 48 base64)"
ENCRYPTION_KEY="$(Gerar 32 base64)"
ADMIN_NAME="Jesimiel"
ADMIN_EMAIL="admin@local.test"
ADMIN_PASSWORD="$SenhaAdmin"
WA_GATEWAY_TOKEN="$(Gerar 24 hex)"
"@ | Set-Content -Encoding utf8 ".env.local"
  Ok "Criei o .env.local (login local: admin@local.test — a senha está no próprio .env.local)"
}
Get-Content ".env.local" | Where-Object { $_ -match '^\s*([A-Z_]+)="?(.*?)"?\s*$' } | ForEach-Object {
  $k, $v = ($_ -replace '^\s*([A-Z_]+)="?(.*?)"?\s*$', '$1|$2').Split("|", 2); Set-Item "env:$k" $v
}

# 5) Banco local (Docker Desktop)
$temDocker = (Get-Command docker -ErrorAction SilentlyContinue) -and ((docker info 2>$null) -ne $null)
if ($temDocker) {
  if (-not (docker ps -a --format "{{.Names}}" | Select-String -Pattern "^hub-db-local$" -Quiet)) {
    docker run -d --name hub-db-local --restart unless-stopped -e POSTGRES_USER=hub -e "POSTGRES_PASSWORD=$env:POSTGRES_PASSWORD" `
      -e POSTGRES_DB=hub -p "${PortaDb}:5432" -v hub-db-local:/var/lib/postgresql/data postgres:16-alpine | Out-Null
  } else { docker start hub-db-local | Out-Null }
  for ($i = 0; $i -lt 30; $i++) { docker exec hub-db-local pg_isready -U hub 2>$null | Out-Null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep 1 }
  Ok "Banco local rodando (porta $PortaDb)"
  npm run -s db:migrate; npm run -s db:seed; Ok "Banco atualizado"
} else {
  Aviso "Docker Desktop não encontrado ou desligado: pulei o banco local. Instale/abra o Docker Desktop e rode o script de novo para ver o hub na sua máquina."
}

# 6) Agente: Claude Code (padrão) ou Codex — escolha com $env:HUB_AGENTE="codex"
$Agente = if ($env:HUB_AGENTE -eq "codex") { "codex" } else { "claude" }
if (-not (Get-Command $Agente -ErrorAction SilentlyContinue)) {
  if ($Agente -eq "codex") { npm install -g @openai/codex; Ok "Codex instalado" } else { npm install -g @anthropic-ai/claude-code; Ok "Claude Code instalado" }
}

Write-Host ""
Ok "Pronto. Para ver o hub no navegador: npm run dev  ->  http://localhost:3000"
Ok "Para publicar no servidor: powershell -File scripts\publicar.ps1"
Write-Host ""
& $Agente "Leia o CLAUDE.md e me diga, em poucas linhas, em que ponto o projeto está e o que está pendente."
