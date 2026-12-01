# Prepara o Hub Asfalto Multi no Windows e abre o CODEX com o contexto do projeto (AGENTS.md + CLAUDE.md).
# Uso (PowerShell):
#   irm https://raw.githubusercontent.com/devu3company-stack/hub-asfalto-multi/main/scripts/codex.ps1 | iex
$env:HUB_AGENTE = "codex"
$pasta = Join-Path $HOME "hub-asfalto-multi"
if (Test-Path (Join-Path $pasta "scripts\continuar.ps1")) {
  git -C $pasta pull --ff-only
  & powershell -ExecutionPolicy Bypass -File (Join-Path $pasta "scripts\continuar.ps1")
} else {
  # ?t= evita pegar uma cópia antiga guardada pelo GitHub
  Invoke-RestMethod "https://raw.githubusercontent.com/devu3company-stack/hub-asfalto-multi/main/scripts/continuar.ps1?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())" | Invoke-Expression
}
