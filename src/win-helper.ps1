# PerioKey Windows helper. Reads one command per line on stdin:
# On start it prints DESKTOP<TAB>name of this thread's desktop ("Default" is the one the user sees).
#   K<TAB>delayMs<TAB>matchB64<TAB>programB64<TAB>keys1...
#                                          types each SendKeys string, waits delayMs (at most 1000)
#                                          between. Every key is checked first; one bad key types
#                                          nothing and replies ERR invalid_key. matchB64 is base64
#                                          UTF-8 text that the focused control, or a window holding
#                                          it, must have in its title (never a minimized one).
#                                          programB64 is base64 UTF-8 program file names split by
#                                          commas (Eaglesoft.exe, or chrome.exe, msedge.exe); the
#                                          front window's program must be one of them. The front
#                                          window and the matched exam window from key 0 must both
#                                          still match before every key. Replies OK, LOST_FOCUS
#                                          <sent>, MODIFIER_HELD <sent>, STOPPED <sent>, or
#                                          ERR invalid_key / ERR send_failed
#   S                                      Stop: the phrase that is typing quits before its next
#                                          key. No reply. A Stop sent before a K line never stops it.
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
using System.Collections.Concurrent;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class PkWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct GUITHREADINFO {
    public int cbSize; public int flags; public IntPtr hwndActive; public IntPtr hwndFocus; public IntPtr hwndCapture;
    public IntPtr hwndMenuOwner; public IntPtr hwndMoveSize; public IntPtr hwndCaret; public RECT rcCaret;
  }
  [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint thread, ref GUITHREADINFO info);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder path, ref uint size);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint threadId);
  [DllImport("user32.dll")] public static extern bool GetUserObjectInformationW(IntPtr h, int index, byte[] info, int length, out int needed);
  public static string Title(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
  // Eaglesoft's perio exam can be an MDI child inside the outer Chart window. Only the control
  // with keyboard focus and the windows holding it are checked, so an exam left open behind the
  // Patient Ledger, or minimized, never matches. A blank or spaces-only needle matches nothing.
  public static IntPtr MatchWalk(IntPtr start, IntPtr front, string needle, Func<IntPtr, IntPtr> parent, Func<IntPtr, bool> iconic, Func<IntPtr, string> title) {
    if (string.IsNullOrWhiteSpace(needle)) return IntPtr.Zero;
    needle = needle.Trim();
    var h = start;
    for (int i = 0; i < 32; i++) {
      if (h == IntPtr.Zero) return IntPtr.Zero;
      if (!iconic(h) && title(h).IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) return h;
      if (h == front) return IntPtr.Zero;
      h = parent(h);
    }
    return IntPtr.Zero;
  }
  public static IntPtr ExamWindow(IntPtr front, string needle) {
    if (front == IntPtr.Zero) return IntPtr.Zero;
    uint pid;
    uint thread = GetWindowThreadProcessId(front, out pid);
    var info = new GUITHREADINFO();
    info.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
    var start = GetGUIThreadInfo(thread, ref info) && info.hwndFocus != IntPtr.Zero ? info.hwndFocus : front;
    return MatchWalk(start, front, needle, GetParent, IsIconic, Title);
  }
  public static bool WindowMatches(IntPtr h, string needle) {
    return ExamWindow(h, needle) != IntPtr.Zero;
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
  // The matched exam window, so typing can stop when another matching exam takes its place.
  public static IntPtr MatchedTarget(IntPtr h, string windowMatch, string programMatch) {
    return ProgramMatches(h, programMatch) ? ExamWindow(h, windowMatch) : IntPtr.Zero;
  }
  static readonly string[] NamedKeys = { "{BACKSPACE}", "{DELETE}", "{LEFT}", "{RIGHT}", "{UP}", "{DOWN}", "{TAB}", "{ENTER}",
    "{F1}", "{F2}", "{F3}", "{F4}", "{F5}", "{F6}", "{F7}", "{F8}", "{F9}", "{F10}", "{F11}", "{F12}" };
  const string SpecialChars = "+^%~(){}[]";
  // A SendKeys token as injector.ts builds it: Ctrl (^), Alt (%), Shift (+) each at most once,
  // then a named key, a braced special character, or one printable character.
  public static bool ValidKey(string token) {
    if (string.IsNullOrEmpty(token)) return false;
    int i = 0;
    string seen = "";
    while (i < token.Length && "^%+".IndexOf(token[i]) >= 0) {
      if (seen.IndexOf(token[i]) >= 0) return false;
      seen += token[i];
      i++;
    }
    var body = token.Substring(i);
    if (Array.IndexOf(NamedKeys, body) >= 0) return true;
    if (body.Length == 3 && body[0] == '{' && body[2] == '}' && SpecialChars.IndexOf(body[1]) >= 0) return true;
    return body.Length == 1 && !char.IsControl(body[0]) && !char.IsSurrogate(body[0]) && SpecialChars.IndexOf(body[0]) < 0;
  }
  // Every key is checked before key 0, so one bad key types nothing. Then Stop, the target, held
  // modifiers, and Stop again (it can land during the checks) are checked before every key.
  // pause runs only between keys, never after the last one, and before that key's checks.
  public static string RunKeys(string[] keys, int start, Func<bool> stopped, Func<bool> beforeFirst, Func<bool> beforeEach, Func<bool> modifierHeld, Action<string> send, Action pause) {
    for (int i = start; i < keys.Length; i++) {
      if (!ValidKey(keys[i])) return "ERR invalid_key";
    }
    if (stopped()) return "STOPPED 0";
    if (!beforeFirst()) return "LOST_FOCUS 0";
    int sent = 0;
    for (int i = start; i < keys.Length; i++) {
      if (sent > 0) pause();
      if (stopped()) return "STOPPED " + sent;
      if (!beforeEach()) return "LOST_FOCUS " + sent;
      if (modifierHeld()) return "MODIFIER_HELD " + sent;
      if (stopped()) return "STOPPED " + sent;
      send(keys[i]);
      sent++;
    }
    return "OK";
  }
  // The wait between keys is cut into short slices, and Stop (which also watches the hotkey) is
  // read in each, so a quick hotkey press and release during the wait is still seen, and a Stop
  // ends the wait at once.
  public static void WaitBetweenKeys(int ms, int slice, Func<bool> stopped, Action<int> sleep) {
    for (int waited = 0; waited < ms; waited += slice) {
      if (stopped()) return;
      sleep(Math.Min(slice, ms - waited));
    }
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
  // A held Ctrl turns "3" into Ctrl+3. VK_CONTROL 0x11, VK_MENU 0x12, VK_SHIFT 0x10, VK_LWIN 0x5B, VK_RWIN 0x5C.
  public static bool ModifierHeld() {
    return Held(0x11) || Held(0x12) || Held(0x10) || Held(0x5B) || Held(0x5C);
  }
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
// A reader thread takes stdin lines, so an S (Stop) line is seen while a phrase is typing. Each
// other line keeps the count of S lines read before it, so a Stop sent before a phrase never stops it.
public class PkIn {
  class Item { public string Line; public long Stops; }
  readonly BlockingCollection<Item> queue = new BlockingCollection<Item>();
  long stops;
  public long LineStops;
  public long Stops { get { return Interlocked.Read(ref stops); } }
  public bool Ended { get { return queue.IsCompleted; } }
  public void Start(Stream input) {
    var reader = new StreamReader(input);
    var thread = new Thread(() => {
      try {
        string line;
        while ((line = reader.ReadLine()) != null) {
          if (line == "S") Interlocked.Increment(ref stops);
          else queue.Add(new Item { Line = line, Stops = Interlocked.Read(ref stops) });
        }
      } catch (Exception) {
      } finally {
        queue.CompleteAdding();
      }
    });
    thread.IsBackground = true;
    thread.Start();
  }
  public string Next(int ms) {
    Item item;
    if (!queue.TryTake(out item, ms)) return null;
    LineStops = item.Stops;
    return item.Line;
  }
  public bool StoppedSinceLine() { return Stops > LineStops; }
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
  # A fake front window: its title, its program, which window it is, and which exam matched.
  $target = [Func[bool]]{
    $script:title.IndexOf("Perio Exam", [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
      [PkWin]::ProgramMatchesPath($script:path, "Eaglesoft.exe")
  }
  $each = [Func[bool]]{ $script:front -eq 1 -and $script:exam -eq 10 -and $target.Invoke() }
  $stopped = [Func[bool]]{ $script:stopAfter -ge 0 -and $script:sent.Count -ge $script:stopAfter }
  $held = [Func[bool]]{ $script:heldAfter -ge 0 -and $script:sent.Count -ge $script:heldAfter }
  $first = [Func[bool]]{ $script:checked = $true; $target.Invoke() }
  $line = [string[]]@("K", "10", "m", "p", "3", "4", "5")
  $cases = @(
    @{ name = "all keys"; path = $eagle; reply = "OK"; sent = 3 },
    @{ name = "copied title, other program"; path = "C:\Windows\notepad.exe"; reply = "LOST_FOCUS 0"; sent = 0 },
    @{ name = "program changes after key 1"; path = $eagle; change = "path"; reply = "LOST_FOCUS 1"; sent = 1 },
    @{ name = "window changes after key 1"; path = $eagle; change = "front"; reply = "LOST_FOCUS 1"; sent = 1 },
    @{ name = "another matching exam in the same window after key 1"; path = $eagle; change = "exam"; reply = "LOST_FOCUS 1"; sent = 1 },
    @{ name = "modifier held after key 1"; path = $eagle; heldAfter = 1; reply = "MODIFIER_HELD 1"; sent = 1 },
    @{ name = "stop after key 2"; path = $eagle; stopAfter = 2; reply = "STOPPED 2"; sent = 2 },
    @{ name = "stop before key 0 skips the focus check"; path = $eagle; stopAfter = 0; reply = "STOPPED 0"; sent = 0; noCheck = $true },
    @{ name = "valid then invalid key"; path = $eagle; keys = @("K", "10", "m", "p", "3", "{F13}"); reply = "ERR invalid_key"; sent = 0; noCheck = $true },
    @{ name = "tab inside a key"; path = $eagle; keys = @("K", "10", "m", "p", "3", "4`t5"); reply = "ERR invalid_key"; sent = 0; noCheck = $true }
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
    $script:exam = 10
    $script:sent = @()
    $script:checked = $false
    $script:change = $case.change
    $script:stopAfter = -1
    $script:heldAfter = -1
    if ($null -ne $case.stopAfter) { $script:stopAfter = $case.stopAfter }
    if ($null -ne $case.heldAfter) { $script:heldAfter = $case.heldAfter }
    $keys = $line
    # A Hashtable has its own Keys property, so $case.keys is never $null; ask for the entry.
    if ($case.ContainsKey("keys")) { $keys = [string[]]$case.keys }
    $send = [Action[string]]{
      param($key)
      $script:sent += $key
      if ($script:change -eq "path") { $script:path = "C:\Windows\notepad.exe" }
      if ($script:change -eq "front") { $script:front = 2 }
      if ($script:change -eq "exam") { $script:exam = 11 }
    }
    Expect "$($case.name) reply" ([PkWin]::RunKeys($keys, 4, $stopped, $first, $each, $held, $send, [Action]{ })) $case.reply
    Expect "$($case.name) keys sent" $script:sent.Count $case.sent
    $want = @()
    if ($case.sent -gt 0) { $want = $keys[4..(3 + $case.sent)] }
    Expect "$($case.name) keys" ($script:sent -join ",") ($want -join ",")
    if ($case.noCheck) { Expect "$($case.name) skipped the focus check" $script:checked $false }
  }
  # A hotkey pressed and released inside one wait between keys is still seen. PerioKey answers
  # H with S, so here the press, once seen, stops the phrase. One long sleep would miss it.
  $script:title = "Chart - Perio Exam"
  $script:path = $eagle
  $script:front = 1
  $script:exam = 10
  $script:change = $null
  $script:clock = 0
  $script:pressSeen = $false
  $script:sent = @()
  $script:sleeps = @()
  $tapStop = [Func[bool]]{
    if ($script:clock -ge 30 -and $script:clock -lt 50) { $script:pressSeen = $true }
    $script:pressSeen
  }
  $fakeSleep = [Action[int]]{ param($ms) $script:sleeps += $ms; $script:clock += $ms }
  $tapWait = [Action]{ [PkWin]::WaitBetweenKeys(100, 10, $tapStop, $fakeSleep) }
  $tapSend = [Action[string]]{ param($key) $script:sent += $key }
  $noHeld = [Func[bool]]{ $false }
  Expect "hotkey tapped during a wait reply" ([PkWin]::RunKeys($line, 4, $tapStop, $first, $each, $noHeld, $tapSend, $tapWait)) "STOPPED 1"
  Expect "hotkey tapped during a wait keys" ($script:sent -join ",") "3"
  Expect "hotkey tapped during a wait ends the wait" $script:clock 30
  # With no Stop, the waits come only between keys, in slices, and never after the last key.
  $script:clock = 0
  $script:sleeps = @()
  $script:sent = @()
  $never = [Func[bool]]{ $false }
  $wait = [Action]{ [PkWin]::WaitBetweenKeys(25, 10, $never, $fakeSleep) }
  Expect "waits between keys reply" ([PkWin]::RunKeys($line, 4, $never, $first, $each, $noHeld, $tapSend, $wait)) "OK"
  Expect "waits between keys keys" ($script:sent -join ",") "3,4,5"
  Expect "waits between keys slices" ($script:sleeps -join ",") "10,10,5,10,10,5"
  foreach ($good in @("3", "b", " ", "/", "{TAB}", "{ENTER}", "{F1}", "{F12}", "^2", "%=", "+1", "^+{F10}", "+{+}",
      "{+}", "{^}", "{%}", "{~}", "{(}", "{)}", "{{}", "{}}", "{[}", "{]}")) {
    Expect "valid key $good" ([PkWin]::ValidKey($good)) $true
  }
  foreach ($bad in @("", "+", "^", "%", "^^3", "+^+3", "ab", "{F13}", "{TAB", "{x}", "~", "(", ")", "{", "}", "[", "]",
      "`t", "`r", "`n", [string][char]0, [string][char]0x1f, [string][char]0x7f, "{BACKSPACE}x")) {
    Expect "invalid key $([int[]][char[]]$bad -join ',')" ([PkWin]::ValidKey($bad)) $false
  }
  # Fake windows: 1 is the outer Chart window, 2 the Perio Exam child, 3 the Patient Ledger
  # child, 4 a minimized Perio Exam child. Titles never leave this test.
  $titles = @{ 1 = "Eaglesoft - Chart"; 2 = "Perio Exam - Doe"; 3 = "Patient Ledger - Doe"; 4 = "Perio Exam - Roe" }
  $parentOf = [Func[IntPtr, IntPtr]]{ param($h) if ($h.ToInt32() -eq 1) { [IntPtr]::Zero } else { [IntPtr]1 } }
  $iconic = [Func[IntPtr, bool]]{ param($h) $h.ToInt32() -eq 4 }
  $titleOf = [Func[IntPtr, string]]{ param($h) [string]$titles[$h.ToInt32()] }
  $walk = { param($start, $needle) ([PkWin]::MatchWalk([IntPtr]$start, [IntPtr]1, $needle, $parentOf, $iconic, $titleOf)).ToInt32() }
  Expect "focused exam matches" (& $walk 2 "Perio Exam") 2
  Expect "focused exam, padded needle" (& $walk 2 "  perio exam ") 2
  Expect "exam behind the focused ledger" (& $walk 3 "Perio Exam") 0
  Expect "minimized exam" (& $walk 4 "Perio Exam") 0
  Expect "outer title" (& $walk 3 "Eaglesoft") 1
  Expect "blank needle" (& $walk 2 "") 0
  Expect "spaces-only needle" (& $walk 2 "   ") 0
  Expect "tab-only needle" (& $walk 2 "`t") 0
  # Stop lines: an S before a phrase is old, an S after it stops it.
  $in = New-Object PkIn
  $in.Start((New-Object System.IO.MemoryStream (, [Text.Encoding]::UTF8.GetBytes("S`nK`tx`nS`nP`tq`n"))))
  Expect "first line" ($in.Next(5000)) "K`tx"
  $kStops = $in.LineStops
  Expect "an S sent before K is counted before it" $kStops 1
  Expect "next line" ($in.Next(5000)) "P`tq"
  Expect "an S sent after K stops K" ($in.Stops -gt $kStops) $true
  Expect "an S sent before P does not stop P" ($in.StoppedSinceLine()) $false
  Expect "no more lines" ($in.Next(5000)) $null
  Expect "stdin ended" ($in.Ended) $true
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
# The hotkey is watched between commands and between typed keys, so a press during a long
# phrase still reaches PerioKey, which can then send S to stop it.
function Watch-Hotkey {
  if ($script:hotkey -ne 0) {
    $down = [PkWin]::HotkeyHeld($script:hotkey, $script:hotkeyMods)
    if ($down -and -not $script:wasDown) { [Console]::Out.WriteLine("H"); [Console]::Out.Flush() }
    if ($script:wasDown -and -not $down) { [Console]::Out.WriteLine("HR"); [Console]::Out.Flush() }
    $script:wasDown = $down
  }
}
# [Console]::In.ReadLineAsync() blocks on Windows PowerShell 5.1, so a reader thread reads raw stdin instead.
$stdin = New-Object PkIn
$stdin.Start([Console]::OpenStandardInput())
while ($true) {
  $line = $stdin.Next(25)
  if ($null -eq $line) {
    if ($stdin.Ended) { break }
  } else {
    if ($line.StartsWith("K`t")) {
      # Errors are fixed text: exception messages can quote keys or window details.
      try {
        $parts = $line.Split("`t")
        $delay = [Math]::Min([Math]::Max([int]$parts[1], 0), 1000)
        $match = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[2]))
        $program = ""
        if ($parts.Length -gt 3) { $program = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[3])) }
        $window = [PkWin]::GetForegroundWindow()
        $script:exam = [IntPtr]::Zero
        $reply = [PkWin]::RunKeys($parts, 4,
          [Func[bool]]{ Watch-Hotkey; $stdin.StoppedSinceLine() },
          [Func[bool]]{ $script:exam = [PkWin]::MatchedTarget($window, $match, $program); $script:exam -ne [IntPtr]::Zero },
          [Func[bool]]{ $front = [PkWin]::GetForegroundWindow(); ($front -eq $window) -and ([PkWin]::MatchedTarget($front, $match, $program) -eq $script:exam) },
          [Func[bool]]{ [PkWin]::ModifierHeld() },
          [Action[string]]{ param($key) [System.Windows.Forms.SendKeys]::SendWait($key) },
          [Action]{ [PkWin]::WaitBetweenKeys($delay, 10,
            [Func[bool]]{ Watch-Hotkey; $stdin.StoppedSinceLine() },
            [Action[int]]{ param($ms) Start-Sleep -Milliseconds $ms }) })
      } catch {
        $reply = "ERR send_failed"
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
  }
  [System.Windows.Forms.Application]::DoEvents()
  Watch-Hotkey
}
