<#
.SYNOPSIS
  Lanzador para humanos del formato «llanura» de WorldBox, etapa 1 (2 regiones). Sin modelos de pago, sin API.

.DESCRIPTION
  Lee el token del puente SIN imprimirlo, abre o comprueba el juego y arma el comando de node. Es el equivalente corto de grabar-era.ps1: la
  grabacion con OBS (capa, marcadores, camara) es la etapa 4 del formato y todavia no existe. Guia: docs/worldbox-llanura.md

  Modos (-Modo):
    corto      ensayo con bots (muro en el anio 60, limite 90).
    completo   partida completa con bots (muro 500, limite 650).
    mundo      solo mirar el mapa: crea el mundo llano con tus elecciones y lo deja pausado para explorarlo (no juega).

.EXAMPLE
  .\worldbox-puente\grabar-llanura.ps1 -Modo corto -Simulado
  .\worldbox-puente\grabar-llanura.ps1 -Modo completo -Grabacion          # ensayo para OBS: pulsa grabar cuando diga «Listo para grabar»
  .\worldbox-puente\grabar-llanura.ps1 -Modo mundo -Tamano small -RazaA human -BiomaA biome_grass -RazaB civ_dog -BiomaB biome_savanna
#>
param(
  [ValidateSet('corto', 'completo', 'mundo')][string]$Modo = 'corto',
  [ValidateSet('', 'tiny', 'small', 'standard', 'large', 'huge')][string]$Tamano = '',
  [string]$RazaA, [string]$RazaB, [string]$MineralA, [string]$MineralB, [string]$BiomaA, [string]$BiomaB,
  [int]$Semilla = 7, [int]$Anios = 0, [int]$Zoom = 0, [string]$Intervenciones, [string]$IntervencionesGuerra,
  [string]$VelocidadDesarrollo, [string]$VelocidadGuerra,
  [switch]$Grabacion, [int]$Cuenta = 15,
  [switch]$SinVigilante, [switch]$SinUnicoReino, [ValidateSet('', 'devolver', 'eliminar', 'observar')][string]$VigilanteModo = '',
  [switch]$Simulado, [string[]]$Extra = @()
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

function Escribe($t, $color = 'Gray') { Write-Host $t -ForegroundColor $color }

$necesitaJuego = -not $Simulado
$comun = @()
if ($Tamano) { $comun += "--tamano=$Tamano" }
if ($VelocidadDesarrollo) { $comun += "--velocidad-desarrollo=$VelocidadDesarrollo" }
if ($VelocidadGuerra) { $comun += "--velocidad-guerra=$VelocidadGuerra" }
if ($SinVigilante) { $comun += '--sin-vigilante' }
if ($VigilanteModo -and -not $SinVigilante) { $comun += "--vigilante-modo=$VigilanteModo" }
if ($SinUnicoReino) { $comun += '--sin-unico-reino' }
if ($Intervenciones) { $comun += "--intervenciones=$Intervenciones" }
if ($IntervencionesGuerra) { $comun += "--intervenciones-guerra=$IntervencionesGuerra" }
$adaptador = "--adaptador=$(if ($Simulado) { 'simulado' } else { 'http' })"

if ($Modo -eq 'mundo') {
  $args2 = @('herramientas/worldbox-llanura-mundo.mjs', $adaptador, "--semilla=$Semilla") + $comun
  if ($RazaA) { $args2 += "--raza-a=$RazaA" }; if ($RazaB) { $args2 += "--raza-b=$RazaB" }
  if ($MineralA) { $args2 += "--mineral-a=$MineralA" }; if ($MineralB) { $args2 += "--mineral-b=$MineralB" }
  if ($BiomaA) { $args2 += "--bioma-a=$BiomaA" }; if ($BiomaB) { $args2 += "--bioma-b=$BiomaB" }
  if ($Anios -gt 0) { $args2 += "--anios=$Anios" }
  if ($Zoom -gt 0) { $args2 += "--zoom=$Zoom" }
} else {
  $cal = if ($Modo -eq 'corto') { @('--anio-muro=60', '--anio-limite=90', '--intervenciones=20,35,50') } else { @() }
  $args2 = @('src/worldbox/llanura/correr-llanura.js', $adaptador, '--partidas=1', "--semilla=$Semilla", '--salida=data/pruebas/worldbox') + $comun + $cal
  # -Grabacion: camara lejos, interfaz del juego oculta, aviso, «Listo para grabar: pulsa grabar en OBS» y cuenta atras de -Cuenta segundos.
  if ($Grabacion) { $args2 += '--grabacion'; $args2 += "--cuenta=$Cuenta" }
}
$args2 += $Extra

Escribe ''
Escribe '=== Lo que voy a hacer ===' Cyan
Escribe "Modo: $Modo$(if ($Simulado) { ' (SIMULADO: no se usa el juego)' })"
Escribe "Comando: node $($args2 -join ' ')"

$archivoToken = Join-Path $env:USERPROFILE 'AppData\LocalLow\mkarpenko\WorldBox\puente-token.txt'
try {
  if ($necesitaJuego) {
    if (-not (Get-Process worldbox -ErrorAction SilentlyContinue)) {
      Escribe 'WorldBox no esta abierto: lo abro por Steam (puede tardar un minuto)...' Yellow
      & (Join-Path $PSScriptRoot 'integracion.ps1') abrir
    }
    if (-not (Test-Path $archivoToken)) { throw 'No hay token del puente: falta instalar el mod. Ejecuta  .\worldbox-puente\integracion.ps1 reiniciar  y activa el modo experimental si el juego lo pide.' }
    $env:WORLDBOX_PUENTE_URL = 'http://127.0.0.1:47600'
    $env:WORLDBOX_PUENTE_TOKEN = (Get-Content -Raw $archivoToken).Trim()
    $listo = $false
    for ($i = 0; $i -lt 60 -and -not $listo; $i++) {
      try { $null = Invoke-RestMethod -Uri "$($env:WORLDBOX_PUENTE_URL)/v1/info" -Headers @{ 'X-Puente-Token' = $env:WORLDBOX_PUENTE_TOKEN } -TimeoutSec 5; $listo = $true } catch { Start-Sleep 2 }
    }
    if (-not $listo) { throw 'El puente no responde en 127.0.0.1:47600. Con el juego abierto y en el menu principal (no cargando), vuelve a intentar; si sigue igual: .\worldbox-puente\integracion.ps1 reiniciar' }
    Escribe 'Puente listo.' Green
  }
  Escribe ''
  Escribe '=== Empieza ===' Cyan
  $ErrorActionPreference = 'Continue'   # node escribe sus avisos por stderr: no deben cortar el script
  & node @args2
  $codigo = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  exit $codigo
} finally {
  Remove-Item Env:\WORLDBOX_PUENTE_TOKEN, Env:\WORLDBOX_PUENTE_URL -ErrorAction SilentlyContinue
}
