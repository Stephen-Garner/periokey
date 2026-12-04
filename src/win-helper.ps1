# PerioKey Windows helper. Reads one command per line on stdin:
# On start it prints DESKTOP<TAB>name of this thread's desktop ("Default" is the one the user sees).
#   K<TAB>delayMs<TAB>matchB64<TAB>programB64<TAB>keys1...
#                                          types each SendKeys string, waits delayMs between.
#                                          matchB64 is base64 UTF-8 text the front window title, or a
#                                          visible child (MDI) window title, must contain.
#                                          programB64 is base64 UTF-8 program file names split by
#                                          commas (Eaglesoft.exe, or chrome.exe, msedge.exe); the
#                                          front window's program must be one of them. Both are
#                                          checked before every key. Replies OK, LOST_FOCUS
#                                          <sentCount> if the target stopped matching, or ERR <message>
#   F<TAB>matchB64<TAB>programB64          replies F<TAB>MATCH, F<TAB>EMPTY (no front window or no
#                                          title), or F<TAB>MISMATCH. Titles and program paths hold
#                                          or hint at patient data, so they never leave this helper.
#   H<TAB>virtualKeyCode[<TAB>mods]        watches that key everywhere; mods is a bitmask (Ctrl 1,
#                                          Alt 2, Shift 4) that must all be held too. Prints H when
#                                          the combo goes down and HR when it comes back up (hold
#                                          mode push-to-talk for foot pedals)
#   P<TAB>status                           shows an always-on-top pill with that status
#                                          (Listening, Paused, Connecting, Repeat). Clicking the
#                                          pill prints HOTKEY. The pill never takes keyboard focus.
# -SelfTest runs the program-name and typing-guard checks below, with fake windows, then exits
# (0 on pass). It reads no stdin, shows no pill, and watches no keys.
param([switch]$SelfTest)
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PkWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder path, ref uint size);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint threadId);
  [DllImport("user32.dll")] public static extern bool GetUserObjectInformationW(IntPtr h, int index, byte[] info, int length, out int needed);
  public static string Title(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
  static bool Has(IntPtr h, string needle) { return Title(h).IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0; }
  // Eaglesoft's perio exam can be a visible MDI child inside the outer Chart window.
  public static bool WindowMatches(IntPtr h, string needle) {
    if (string.IsNullOrEmpty(needle)) return false;
    if (Has(h, needle)) return true;
    bool found = false;
    EnumChildWindows(h, (c, l) => { if (IsWindowVisible(c) && Has(c, needle)) { found = true; return false; } return true; }, IntPtr.Zero);
    return found;
  }
  // PROCESS_QUERY_LIMITED_INFORMATION = 0x1000. The path is compared here, never returned or logged.
  static string ProgramPath(IntPtr h) {
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    if (pid == 0) return null;
    var process = OpenProcess(0x1000, false, pid);
    if (process == IntPtr.Zero) return null;
    try {
      var sb = new StringBuilder(1024); uint size = (uint)sb.Capacity;
      return QueryFullProcessImageNameW(process, 0, sb, ref size) ? sb.ToString(0, (int)size) : null;
    } finally { CloseHandle(process); }
  }
  // Any program can copy a window title, so the program that owns the window must match too, by
  // file name. An empty or comma-only list means the office has not checked it yet: no match.
  public static bool ProgramMatches(IntPtr h, string programMatch) {
    if (string.IsNullOrEmpty(programMatch)) return false;
    return ProgramMatchesPath(ProgramPath(h), programMatch);
  }
  public static bool ProgramMatchesPath(string path, string programMatch) {
    if (string.IsNullOrEmpty(programMatch) || string.IsNullOrEmpty(path)) return false;
    var name = System.IO.Path.GetFileName(path);
    foreach (var entry in programMatch.Split(',')) {
      var wanted = entry.Trim();
      if (wanted.Length > 0 && string.Equals(name, wanted, StringComparison.OrdinalIgnoreCase)) return true;
    }
    return false;
  }
  public static bool TargetMatches(IntPtr h, string windowMatch, string programMatch) {
    return ProgramMatches(h, programMatch) && WindowMatches(h, windowMatch);
  }
  // The target is checked before the first key and again before every key; a miss stops typing.
  public static string RunKeys(string[] keys, int start, Func<bool> beforeFirst, Func<bool> beforeEach, Action<string> send) {
    if (!beforeFirst()) return "LOST_FOCUS 0";
    int sent = 0;
    for (int i = start; i < keys.Length; i++) {
      if (!beforeEach()) return "LOST_FOCUS " + sent;
      send(keys[i]);
      sent++;
    }
    return "OK";
  }
  public static string Focus(string needle, string programMatch) {
    var h = GetForegroundWindow();
    if (h == IntPtr.Zero || Title(h).Length == 0) return "EMPTY";
    return TargetMatches(h, needle, programMatch) ? "MATCH" : "MISMATCH";
  }
  // The hotkey counts as down only while its key is down and the held modifiers (Ctrl 1, Alt 2, Shift 4)
  // match exactly, so Ctrl+Shift+A never fires Ctrl+A and Ctrl+F9 never fires F9.
  public static bool HotkeyDown(bool keyDown, int mods, bool ctrl, bool alt, bool shift) {
    if (!keyDown) return false;
    if (((mods & 1) != 0) != ctrl) return false;
    if (((mods & 2) != 0) != alt) return false;
    if (((mods & 4) != 0) != shift) return false;
    return true;
  }
  static bool Held(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }
  // VK_CONTROL 0x11, VK_MENU (Alt) 0x12, VK_SHIFT 0x10.
  public static bool HotkeyHeld(int vk, int mods) {
    return HotkeyDown(Held(vk), mods, Held(0x11), Held(0x12), Held(0x10));
  }
  // UOI_NAME = 2. A sandboxed shell runs on its own desktop, where keys and the pill never show.
  public static string DesktopName() {
    var buf = new byte[512]; int needed;
    if (!GetUserObjectInformationW(GetThreadDesktop(GetCurrentThreadId()), 2, buf, buf.Length, out needed)) return "";
    return Encoding.Unicode.GetString(buf, 0, Math.Min(needed, buf.Length)).TrimEnd('\0');
  }
}
"@
if ($SelfTest) {
  $script:failures = @()
  function Expect($name, $actual, $expected) {
    if ($actual -ne $expected) { $script:failures += "${name}: got $actual, want $expected" }
  }
  $eagle = "C:\Program Files\Eaglesoft\Eaglesoft.exe"
  Expect "exact" ([PkWin]::ProgramMatchesPath($eagle, "Eaglesoft.exe")) $true
  Expect "case" ([PkWin]::ProgramMatchesPath("C:\x\EAGLESOFT.EXE", "eaglesoft.exe")) $true
  Expect "list" ([PkWin]::ProgramMatchesPath("C:\x\msedge.exe", "chrome.exe, msedge.exe")) $true
  Expect "other program" ([PkWin]::ProgramMatchesPath("C:\Windows\notepad.exe", "Eaglesoft.exe")) $false
  Expect "substring" ([PkWin]::ProgramMatchesPath("C:\x\mychrome.exe", "chrome.exe, msedge.exe")) $false
  Expect "empty list" ([PkWin]::ProgramMatchesPath($eagle, "")) $false
  Expect "comma-only list" ([PkWin]::ProgramMatchesPath($eagle, " , ,")) $false
  Expect "no path" ([PkWin]::ProgramMatchesPath("", "Eaglesoft.exe")) $false
  # A fake front window: its title, its program, and which window it is.
  $target = [Func[bool]]{
    $script:title.IndexOf("Perio Exam", [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
      [PkWin]::ProgramMatchesPath($script:path, "Eaglesoft.exe")
  }
  $each = [Func[bool]]{ $script:front -eq 1 -and $target.Invoke() }
  $line = [string[]]@("K", "10", "m", "p", "3", "4", "5")
  $cases = @(
    @{ name = "all keys"; path = $eagle; change = $null; reply = "OK"; sent = 3 },
    @{ name = "copied title, other program"; path = "C:\Windows\notepad.exe"; change = $null; reply = "LOST_FOCUS 0"; sent = 0 },
    @{ name = "program changes after key 1"; path = $eagle; change = "path"; reply = "LOST_FOCUS 1"; sent = 1 },
    @{ name = "window changes after key 1"; path = $eagle; change = "front"; reply = "LOST_FOCUS 1"; sent = 1 }
  )
  Expect "hotkey plain" ([PkWin]::HotkeyDown($true, 0, $false, $false, $false)) $true
  Expect "hotkey up" ([PkWin]::HotkeyDown($false, 0, $true, $true, $true)) $false
  Expect "hotkey ctrl+shift held" ([PkWin]::HotkeyDown($true, 5, $true, $false, $true)) $true
  Expect "hotkey ctrl+shift missing shift" ([PkWin]::HotkeyDown($true, 5, $true, $false, $false)) $false
  Expect "hotkey alt missing" ([PkWin]::HotkeyDown($true, 2, $true, $false, $true)) $false
  Expect "hotkey alt exact" ([PkWin]::HotkeyDown($true, 2, $false, $true, $false)) $true
  Expect "hotkey ctrl plus extra shift" ([PkWin]::HotkeyDown($true, 1, $true, $false, $true)) $false
  Expect "hotkey plain plus extra ctrl" ([PkWin]::HotkeyDown($true, 0, $true, $false, $false)) $false
  Expect "hotkey plain plus extra alt" ([PkWin]::HotkeyDown($true, 0, $false, $true, $false)) $false
  foreach ($case in $cases) {
    $script:title = "Chart - Perio Exam"
    $script:path = $case.path
    $script:front = 1
    $script:sent = @()
    $script:change = $case.change
    $send = [Action[string]]{
      param($key)
      $script:sent += $key
      if ($script:change -eq "path") { $script:path = "C:\Windows\notepad.exe" }
      if ($script:change -eq "front") { $script:front = 2 }
    }
    Expect "$($case.name) reply" ([PkWin]::RunKeys($line, 4, $target, $each, $send)) $case.reply
    Expect "$($case.name) keys sent" $script:sent.Count $case.sent
  }
  if ($script:failures.Count -gt 0) {
    [Console]::Error.WriteLine("SELFTEST FAILED: " + ($script:failures -join "; "))
    exit 1
  }
  [Console]::Out.WriteLine("SELFTEST OK")
  exit 0
}
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing @"
using System.Drawing;
using System.Windows.Forms;
public class PkPill : Form {
  public Label StatusLabel = new Label();
  public PkPill() {
    FormBorderStyle = FormBorderStyle.None;
    TopMost = true;
    ShowInTaskbar = false;
    StartPosition = FormStartPosition.Manual;
    Size = new Size(170, 44);
    var area = Screen.PrimaryScreen.WorkingArea;
    Location = new Point(area.Right - 190, area.Top + 20);
    StatusLabel.Dock = DockStyle.Fill;
    StatusLabel.TextAlign = ContentAlignment.MiddleCenter;
    StatusLabel.Font = new Font("Segoe UI", 12, FontStyle.Bold);
    StatusLabel.ForeColor = Color.White;
    StatusLabel.Cursor = Cursors.Hand;
    Controls.Add(StatusLabel);
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST: clicks never take focus from the dental software.
  protected override CreateParams CreateParams {
    get { var p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80 | 0x8; return p; }
  }
}
"@

$pill = $null
$pillColors = @{ Listening = "#1f7a52"; Repeat = "#b5651d"; Connecting = "#2b6cb0" }
$hotkey = 0
$hotkeyMods = 0
$wasDown = $false
[Console]::Out.WriteLine("DESKTOP`t" + ([PkWin]::DesktopName() -replace "\s", " "))
[Console]::Out.Flush()
# [Console]::In.ReadLineAsync() blocks on Windows PowerShell 5.1, so read raw stdin instead.
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$task = $reader.ReadLineAsync()
while ($true) {
  if ($task.Wait(25)) {
    $line = $task.Result
    if ($null -eq $line) { break }
    if ($line.StartsWith("K`t")) {
      $parts = $line.Split("`t")
      $delay = [int]$parts[1]
      $match = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[2]))
      $program = ""
      if ($parts.Length -gt 3) { $program = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[3])) }
      $window = [PkWin]::GetForegroundWindow()
      try {
        $reply = [PkWin]::RunKeys($parts, 4,
          [Func[bool]]{ [PkWin]::TargetMatches($window, $match, $program) },
          [Func[bool]]{ $front = [PkWin]::GetForegroundWindow(); ($front -eq $window) -and [PkWin]::TargetMatches($front, $match, $program) },
          [Action[string]]{ param($key) [System.Windows.Forms.SendKeys]::SendWait($key); Start-Sleep -Milliseconds $delay })
      } catch {
        $reply = "ERR " + ($_.Exception.GetBaseException().Message -replace "\s+", " ")
      }
      [Console]::Out.WriteLine($reply)
    } elseif ($line -eq "F" -or $line.StartsWith("F`t")) {
      $fparts = $line.Split("`t")
      $match = ""
      $program = ""
      if ($fparts.Length -gt 1) { $match = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($fparts[1])) }
      if ($fparts.Length -gt 2) { $program = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($fparts[2])) }
      [Console]::Out.WriteLine("F`t" + [PkWin]::Focus($match, $program))
    } elseif ($line.StartsWith("H`t")) {
      $hparts = $line.Split("`t")
      $hotkey = [int]$hparts[1]
      $hotkeyMods = 0
      if ($hparts.Length -gt 2) { $hotkeyMods = [int]$hparts[2] }
      $wasDown = $false
    } elseif ($line.StartsWith("P`t")) {
      $status = $line.Substring(2)
      if ($null -eq $pill) {
        $pill = New-Object PkPill
        $pill.StatusLabel.Add_Click({ [Console]::Out.WriteLine("HOTKEY"); [Console]::Out.Flush() })
        $pill.Show()
      }
      $color = $pillColors[$status]
      if (-not $color) { $color = "#6b7570" }
      $pill.BackColor = [System.Drawing.ColorTranslator]::FromHtml($color)
      $pill.StatusLabel.Text = $status
    }
    [Console]::Out.Flush()
    $task = $reader.ReadLineAsync()
  }
  [System.Windows.Forms.Application]::DoEvents()
  if ($hotkey -ne 0) {
    $down = [PkWin]::HotkeyHeld($hotkey, $hotkeyMods)
    if ($down -and -not $wasDown) { [Console]::Out.WriteLine("H"); [Console]::Out.Flush() }
    if ($wasDown -and -not $down) { [Console]::Out.WriteLine("HR"); [Console]::Out.Flush() }
    $wasDown = $down
  }
}
