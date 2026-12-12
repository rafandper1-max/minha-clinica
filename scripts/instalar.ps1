# Instala o Minha Clínica para um cliente em Windows (Docker Desktop).
#   powershell -ExecutionPolicy Bypass -File scripts\instalar.ps1 -Slug inayara-curti [-Dominio sistema.clinica.com.br] [-Demo]
param(
  [Parameter(Mandatory = $true)][string]$Slug,
  [string]$Dominio = "localhost",
  [switch]$Demo
)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

$cfg = "clientes\$Slug\cliente.json"
if (-not (Test-Path $cfg)) { throw "Não encontrei $cfg. Rode antes: scripts\novo-cliente.ps1 -Slug $Slug" }
if (Select-String -Path $cfg -Pattern "TROCAR@" -Quiet) { throw "Edite o e-mail do proprietário em $cfg antes de instalar." }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw "Docker Desktop não instalado. Veja docs\IMPLANTACAO.md" }

function Rand([int]$n) {
  $chars = [char[]]"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
  -join (1..$n | ForEach-Object { $chars[[System.Security.Cryptography.RandomNumberGenerator]::GetInt32($chars.Length)] })
}

$envFile = "clientes\$Slug\.env"
if (-not (Test-Path $envFile)) {
  $demoFlag = if ($Demo) { 1 } else { 0 }
  @"
# Gerado por instalar.ps1 em $(Get-Date -Format yyyy-MM-dd). NÃO versionar.
CLIENTE=$Slug
DB_PASSWORD=$(Rand 32)
SESSION_SECRET=$(Rand 64)
SENHA_INICIAL_PROPRIETARIO=$(Rand 14)
DOMINIO=$Dominio
COOKIE_SECURE=1
DEMO=$demoFlag
BACKUP_DIAS=30
BACKUP_HORA=02
PORTA_APP=3000
PORTA_HTTP=80
PORTA_HTTPS=443
VERSAO=local
"@ | Set-Content -Encoding UTF8 $envFile
  Write-Host "Gerado $envFile"
}
New-Item -ItemType Directory -Force "clientes\$Slug\backups" | Out-Null

docker compose --env-file $envFile up -d --build
if ($LASTEXITCODE -ne 0) { throw "Falha ao subir os serviços." }

Write-Host -NoNewline "Aguardando o sistema responder"
for ($i = 0; $i -lt 60; $i++) {
  docker compose --env-file $envFile exec -T app curl -fs http://localhost:3000/api/saude *> $null
  if ($LASTEXITCODE -eq 0) { Write-Host " ok"; break }
  Write-Host -NoNewline "."; Start-Sleep 3
}
$senha = (Select-String -Path $envFile -Pattern "^SENHA_INICIAL_PROPRIETARIO=(.*)").Matches[0].Groups[1].Value
Write-Host ""
Write-Host "=============================================="
Write-Host " Minha Clínica instalado para: $Slug"
Write-Host " Endereço: https://$Dominio"
Write-Host " Senha inicial do proprietário: $senha"
Write-Host " Troque a senha no primeiro acesso."
Write-Host "=============================================="
