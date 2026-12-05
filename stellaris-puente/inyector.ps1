# Inyector de entrada para Stellaris (spike F0). Solo envía teclas/clics si la ventana en primer plano es del proceso stellaris.
# Uso:
#   inyector.ps1 -Accion estado
#   inyector.ps1 -Accion captura -Salida ruta.png [-Ancho 1280]
#   inyector.ps1 -Accion consola -Texto "game_paused true"     (abre consola, escribe, Enter, cierra)
#   inyector.ps1 -Accion escribir -Texto "abc"                  (solo texto unicode)
#   inyector.ps1 -Accion tecla -Tecla ENTER|ESC|SPACE|CONSOLA|F1..  (una tecla)
#   inyector.ps1 -Accion clic -X 1280 -Y 720                    (coordenadas de pantalla en píxeles reales)
param(
  [Parameter(Mandatory=$true)][string]$Accion,
  [string]$Texto = '',
  [string]$Tecla = '',
  [int]$X = 0, [int]$Y = 0,
  [string]$Salida = '',
  [int]$Ancho = 1280,
  [int]$PausaMs = 120,
  [int]$RX = 0, [int]$RY = 0, [int]$RW = 0, [int]$RH = 0   # recorte opcional de la captura (píxeles reales)
)
$ErrorActionPreference = 'Stop'
if (-not ('Inyector4' -as [type])) {
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;

public static class Inyector4 {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);

  const uint KEYUP = 0x2, UNICODE = 0x4, SCANCODE = 0x8;

  public static IntPtr Ventana() {
    SetProcessDPIAware();
    foreach (Process p in Process.GetProcessesByName("stellaris")) {
      if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle;
    }
    return IntPtr.Zero;
  }
  public static bool EsPrimerPlano() {
    IntPtr f = GetForegroundWindow(); if (f == IntPtr.Zero) return false;
    uint pid; GetWindowThreadProcessId(f, out pid);
    try { return Process.GetProcessById((int)pid).ProcessName.ToLower() == "stellaris"; } catch { return false; }
  }
  public static bool Asegurar() {
    if (EsPrimerPlano()) return true;
    IntPtr h = Ventana(); if (h == IntPtr.Zero) return false;
    keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, KEYUP, IntPtr.Zero); // ALT: permite SetForegroundWindow
    ShowWindow(h, 9); SetForegroundWindow(h); Thread.Sleep(400);
    return EsPrimerPlano();
  }
  static void Enviar(INPUT[] a) { SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))); }
  static INPUT Tec(ushort vk, ushort scan, uint flags) { INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i; }
  public static void Scan(ushort scan, bool extendida, int pausa) {
    uint e = extendida ? 1u : 0u;
    Enviar(new INPUT[] { Tec(0, scan, SCANCODE | e) }); Thread.Sleep(40);
    Enviar(new INPUT[] { Tec(0, scan, SCANCODE | KEYUP | e) }); Thread.Sleep(pausa);
  }
  public static void Texto(string s, int pausa) {
    foreach (char c in s) {
      Enviar(new INPUT[] { Tec(0, c, UNICODE), Tec(0, c, UNICODE | KEYUP) });
      Thread.Sleep(pausa);
    }
  }
  public static void Clic(int x, int y) {
    SetCursorPos(x, y); Thread.Sleep(120);
    INPUT a = new INPUT(); a.type = 0; a.u.mi.dwFlags = 0x2; // LEFTDOWN
    INPUT b = new INPUT(); b.type = 0; b.u.mi.dwFlags = 0x4; // LEFTUP
    Enviar(new INPUT[] { a }); Thread.Sleep(60); Enviar(new INPUT[] { b });
  }
  public static void Rueda(int x, int y, int pasos) {
    SetCursorPos(x, y); Thread.Sleep(100);
    for (int i = 0; i < Math.Abs(pasos); i++) {
      INPUT a = new INPUT(); a.type = 0; a.u.mi.dwFlags = 0x0800; a.u.mi.mouseData = (uint)(pasos > 0 ? 120 : -120);
      Enviar(new INPUT[] { a }); Thread.Sleep(60);
    }
  }
  // Consola abierta = borde inferior verde azulado en y=403..405 (medido 2560x1440: 58,102,86 abierta; 15,10,0 cerrada).
  public static bool ConsolaAbierta() {
    int verdes = 0;
    using (Bitmap b = new Bitmap(1, 1)) using (Graphics g = Graphics.FromImage(b)) {
      int[] xs = new int[] { 200, 400, 600 };
      foreach (int x in xs) {
        bool v = false;
        for (int y = 402; y <= 406 && !v; y++) {
          g.CopyFromScreen(x, y, 0, 0, new Size(1, 1)); Color c = b.GetPixel(0, 0);
          if (c.G > 80 && c.G > c.R + 25 && c.B > 50) v = true;
        }
        if (v) verdes++;
      }
    }
    return verdes >= 2;
  }
  public static RECT Rect() { RECT r; GetWindowRect(Ventana(), out r); return r; }
  public static void Captura(string ruta, int ancho, int rx, int ry, int rw, int rh) {
    RECT r = Rect(); int ox = r.Left, oy = r.Top, w = r.Right - r.Left, h = r.Bottom - r.Top;
    if (rw > 0 && rh > 0) { ox += rx; oy += ry; w = rw; h = rh; }
    using (Bitmap bmp = new Bitmap(w, h)) {
      using (Graphics g = Graphics.FromImage(bmp)) { g.CopyFromScreen(ox, oy, 0, 0, new Size(w, h)); }
      int aw = Math.Min(ancho, w); int ah = (int)((long)h * aw / w);
      using (Bitmap esc = new Bitmap(bmp, new Size(aw, ah))) { esc.Save(ruta, ImageFormat.Png); }
    }
  }
}
'@
}

# Códigos de escaneo (independientes de la distribución del teclado). CONSOLA = tecla a la izquierda del 1 (º en teclado ES).
$scan = @{ ENTER=0x1C; ESC=0x01; SPACE=0x39; CONSOLA=0x29; TAB=0x0F; BACK=0x0E; F1=0x3B; F2=0x3C; F3=0x3D; F10=0x44; F11=0x57; F12=0x58; UP=0x48; DOWN=0x50; LEFT=0x4B; RIGHT=0x4D; HOME=0x47; END=0x4F; PLUS=0x4E; MINUS=0x4A }
$extendidas = @('UP','DOWN','LEFT','RIGHT','HOME','END')

function Exigir-Ventana {
  if ([Inyector4]::Ventana() -eq [IntPtr]::Zero) { throw 'NO_VENTANA: stellaris no tiene ventana' }
  if (-not [Inyector4]::Asegurar()) { throw 'NO_PRIMER_PLANO: la ventana activa no es stellaris; no se envía nada' }
}

switch ($Accion) {
  'estado' {
    $h = [Inyector4]::Ventana(); $r = [Inyector4]::Rect()
    "ventana=$($h -ne [IntPtr]::Zero) primerPlano=$([Inyector4]::EsPrimerPlano()) rect=$($r.Left),$($r.Top),$($r.Right),$($r.Bottom)"
  }
  'captura' { [Inyector4]::Captura($Salida, $Ancho, $RX, $RY, $RW, $RH); "captura=$Salida" }
  'tecla' {
    Exigir-Ventana
    $k = $Tecla.ToUpper(); if (-not $scan.ContainsKey($k)) { throw "tecla desconocida $k" }
    [Inyector4]::Scan([uint16]$scan[$k], ($extendidas -contains $k), $PausaMs); "tecla=$k"
  }
  'escribir' { Exigir-Ventana; [Inyector4]::Texto($Texto, 25); "escrito=$Texto" }
  'rueda' { Exigir-Ventana; [Inyector4]::Rueda($X, $Y, [int]$Texto); "rueda=$Texto en $X,$Y" }   # -Texto pasos (+arriba, -abajo)
  'clic' { Exigir-Ventana; [Inyector4]::Clic($X, $Y); "clic=$X,$Y" }
  'consola' {
    Exigir-Ventana
    if (-not [Inyector4]::ConsolaAbierta()) {
      [Inyector4]::Scan([uint16]$scan['CONSOLA'], $false, 450)
      if (-not [Inyector4]::ConsolaAbierta()) { throw 'CONSOLA_NO_ABRE: no se detecta la consola; no se escribe nada' }
    }
    if (-not [Inyector4]::EsPrimerPlano()) { throw 'NO_PRIMER_PLANO tras abrir consola' }
    # Al cerrar la consola con su tecla queda un 'º' en la línea de entrada: borrar antes de escribir.
    [Inyector4]::Scan([uint16]$scan['END'], $true, 40)
    for ($b = 0; $b -lt 12; $b++) { [Inyector4]::Scan([uint16]$scan['BACK'], $false, 25) }
    [Inyector4]::Texto($Texto, 20); Start-Sleep -Milliseconds 150
    [Inyector4]::Scan([uint16]$scan['ENTER'], $false, 400)
    [Inyector4]::Scan([uint16]$scan['CONSOLA'], $false, 400)
    if ([Inyector4]::ConsolaAbierta()) { "consola=$Texto (AVISO: la consola sigue abierta)" } else { "consola=$Texto" }
  }
  'consola?' { "abierta=$([Inyector4]::ConsolaAbierta())" }
  # Avance cronometrado (24-11): con el juego EN PAUSA, ESPACIO reanuda, espera exactamente -Texto segundos y ESPACIO
  # pausa, todo en este proceso: evita 1-2 s de latencia de arrancar PowerShell y escribir en la consola (cientos de
  # días a velocidad 5). La velocidad se fija antes por consola. Quien llama confirma la pausa después (game_paused true).
  'avanzar' {
    Exigir-Ventana
    $ms = [int]([double]::Parse($Texto, [Globalization.CultureInfo]::InvariantCulture) * 1000)
    if ($ms -le 0 -or $ms -gt 60000) { throw "segundos fuera de rango: $Texto" }
    if ([Inyector4]::ConsolaAbierta()) { [Inyector4]::Scan([uint16]$scan['CONSOLA'], $false, 300) }
    if ([Inyector4]::ConsolaAbierta()) { throw 'CONSOLA_ABIERTA: no se envía ESPACIO (se escribiría en la consola)' }
    $reloj = [Diagnostics.Stopwatch]::StartNew()
    [Inyector4]::Scan([uint16]$scan['SPACE'], $false, 0)
    $resto = $ms - [int]$reloj.ElapsedMilliseconds
    if ($resto -gt 0) { [Threading.Thread]::Sleep($resto) }
    [Inyector4]::Scan([uint16]$scan['SPACE'], $false, 0)
    "avanzar=$ms ms real=$($reloj.ElapsedMilliseconds) ms"
  }
  default { throw "accion desconocida $Accion" }
}
