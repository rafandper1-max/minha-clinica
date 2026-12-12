# Cria a configuração de um novo cliente a partir do modelo.
#   powershell -File scripts\novo-cliente.ps1 -Slug clinica-exemplo
param([Parameter(Mandatory = $true)][ValidatePattern('^[a-z0-9-]+$')][string]$Slug)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$dir = "clientes\$Slug"
if (Test-Path $dir) { throw "Já existe: $dir" }
New-Item -ItemType Directory $dir | Out-Null
(Get-Content -Raw "clientes\_modelo\cliente.json") -replace '"slug": "_modelo"', "`"slug`": `"$Slug`"" | Set-Content -Encoding UTF8 "$dir\cliente.json"
Write-Host "Criado $dir\cliente.json. Edite e depois rode scripts\instalar.ps1 -Slug $Slug"
