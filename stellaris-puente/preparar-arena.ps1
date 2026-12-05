# Prepara una partida de la arena (probado en vivo 24-11-2026, 2560x1440, juego en inglés):
# reinicia Stellaris, «New Game», elige ia_modelo_1 (primero de los tres del mod, al final de la lista), «Select»,
# «Play» (el juego recuerda «Galaxy Size = Arena de IAs»; ver captura de comprobación), «BEGIN» y consola `observe`.
# Requiere el mod generado (src/stellaris/generar-mod.mjs) e instalado (stellaris-puente/instalar-mod.mjs).
param([string]$Capturas = (Join-Path $PSScriptRoot '..\privado\stellaris-spike\capturas'))
$ErrorActionPreference = 'Stop'
$I = Join-Path $PSScriptRoot 'inyector.ps1'
$S = 'C:\Program Files (x86)\Steam\steamapps\common\Stellaris'
New-Item -ItemType Directory -Force $Capturas | Out-Null
Get-Process stellaris -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }
Start-Sleep 10
Get-Process stellaris -ErrorAction SilentlyContinue | Stop-Process -Force -Confirm:$false
Start-Process -FilePath "$S\stellaris.exe" -ArgumentList '-gdpr-compliant' -WorkingDirectory $S | Out-Null
# 75 s: con 50 s, en el primer arranque del día (29-11 y 4-12) los clics llegaron antes de tiempo, acabaron en «Créditos» y el
# juego se cerró (violación de acceso). Causa probable, no confirmada.
Start-Sleep 75
& $I -Accion clic -X 139 -Y 453 | Out-Null          # New Game
Start-Sleep 5
& $I -Accion rueda -X 150 -Y 900 -Texto -60 | Out-Null # final de la lista de imperios
Start-Sleep 1
& $I -Accion clic -X 115 -Y 1180 | Out-Null         # ia_modelo_1
Start-Sleep 2
& $I -Accion clic -X 1760 -Y 1044 | Out-Null        # Select
Start-Sleep 4
& $I -Accion captura -Salida (Join-Path $Capturas 'preparar-galaxia.png') -Ancho 640 -RX 1260 -RY 600 -RW 640 -RH 340 | Out-Null
& $I -Accion clic -X 1758 -Y 1044 | Out-Null        # Play
Start-Sleep 35
& $I -Accion clic -X 1280 -Y 1020 | Out-Null        # BEGIN
Start-Sleep 1
& $I -Accion consola -Texto 'observe' | Out-Null   # deja los tres asientos en manos de la IA del juego
# País espectador (probado en vivo 24-11): el operador controla el país oculto global_event (índice 3 en la arena: los
# asientos son 0-2), sin IA ni planetas; así move_camera_to funciona. Visión total por la regla del mod
# (common/game_rules/zz_ia_espectador_rules.txt) y comunicaciones para ver banderas en vez de «?».
# NO usar `add_intel` aquí: el 27-11 tiró el juego (violación de acceso, reproducible dos veces) en cuanto el asiento 1 dejó
# de ser el diseño «conquistador»; con solo las comunicaciones las banderas y los nombres ya se ven (captura de comprobación).
& $I -Accion consola -Texto 'play 3' | Out-Null
& $I -Accion consola -Texto 'effect = { every_country = { limit = { is_country_type = global_event } save_global_event_target_as = ia_esp } every_playable_country = { limit = { OR = { has_country_flag = ia_asiento_1 has_country_flag = ia_asiento_2 has_country_flag = ia_asiento_3 } } save_event_target_as = ia_obj event_target:ia_esp = { establish_communications_no_message = event_target:ia_obj } } }' | Out-Null
Start-Sleep 3
if (-not (Get-Process stellaris -ErrorAction SilentlyContinue)) { throw 'Stellaris se cerró durante la preparación de la arena (ver carpeta crashes del juego)' }
& $I -Accion captura -Salida (Join-Path $Capturas 'preparar-inicio.png') -Ancho 1280 | Out-Null
'arena lista'
