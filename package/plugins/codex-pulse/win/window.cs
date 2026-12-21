// Compiled by Windows PowerShell 5.1 or PowerShell 7. No window hooks are installed.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class PulseWindow
{
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }

    delegate bool Visitor(IntPtr window, IntPtr state);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visitor visitor, IntPtr state);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder text, int length);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out int pid);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr w);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr w, int flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int width, int height, int flags);

    // The title includes a random session-specific suffix. Never select a window by
    // foreground state, process alone, or by a generic title such as "Codex".
    static bool Matches(IntPtr w, string title)
    {
        if (!IsWindowVisible(w)) return false;
        var text = new StringBuilder(256);
        GetClassName(w, text, text.Capacity);
        if (text.ToString() != "Chrome_WidgetWin_1") return false;
        GetWindowText(w, text, text.Capacity);
        // --app captions are exact. A normal browser tab adds a browser suffix.
        if (text.ToString() != title) return false;
        int pid;
        if (GetWindowThreadProcessId(w, out pid) == 0) return false;
        try
        {
            using (Process process = Process.GetProcessById(pid))
            {
                string name = process.ProcessName;
                return name == "msedge" || name == "chrome";
            }
        }
        catch (Exception) { return false; } // window closed or access denied
    }

    static IntPtr Find(string title)
    {
        IntPtr found = IntPtr.Zero;
        bool success = EnumWindows(delegate(IntPtr w, IntPtr unused) {
            if (!Matches(w, title)) return true;
            if (found != IntPtr.Zero) return false; // ambiguous
            found = w;
            return true;
        }, IntPtr.Zero);
        return success ? found : IntPtr.Zero;
    }

    const int NoActivate = 0x0010, NoOwnerZOrder = 0x0200, NoZOrder = 0x0004, NoMove = 0x0002, NoSize = 0x0001;
    public static bool Apply(string title, string mode, bool launching)
    {
        var timer = Stopwatch.StartNew();
        IntPtr window = Find(title);
        while (launching && window == IntPtr.Zero && timer.ElapsedMilliseconds < 9500)
        {
            Thread.Sleep(140);
            window = Find(title);
        }
        if (window == IntPtr.Zero) return false;
        if (mode == "pin" || mode == "unpin")
            return SetWindowPos(window, new IntPtr(mode == "pin" ? -1 : -2), 0, 0, 0, 0, NoActivate | NoMove | NoSize | NoOwnerZOrder);

        if (IsZoomed(window))
        {
            ShowWindowAsync(window, 9); // SW_RESTORE
            for (int i = 0; i < 20 && IsZoomed(window); i++) Thread.Sleep(25);
        }
        if (!Matches(window, title) || IsZoomed(window)) return false;
        IntPtr prior = SetThreadDpiAwarenessContext(new IntPtr(-4)); // per-monitor V2
        try
        {
            MonitorInfo info = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
            if (!GetMonitorInfo(MonitorFromWindow(window, 2), ref info)) return false;
            Rect area = info.Work; // excludes the taskbar, preserves negative monitor origins
            double scale = GetDpiForWindow(window) / 96.0;
            if (scale <= 0) return false;
            int margin = (int)Math.Round(12 * scale);
            int availableWidth = area.Right - area.Left - 2 * margin;
            int availableHeight = area.Bottom - area.Top - 2 * margin;
            if (availableWidth < 1 || availableHeight < 1) return false;
            int width = Math.Min(availableWidth, (int)Math.Round((mode == "side" ? 380 : mode == "mini" ? 430 : 1150) * scale));
            int height = Math.Min(availableHeight, (int)Math.Round((mode == "side" ? 800 : mode == "mini" ? 210 : 840) * scale));
            int dx = availableWidth - width, dy = availableHeight - height;
            int x = area.Left + margin + (mode == "side" ? dx : mode == "mini" ? dx * 2 / 3 : dx / 2);
            int y = area.Top + margin + (mode == "mini" ? Math.Max(0, dy - (int)(105 * scale)) : dy / 2);
            return SetWindowPos(window, IntPtr.Zero, x, y, width, height, NoActivate | NoOwnerZOrder | NoZOrder);
        }
        finally
        {
            if (prior != IntPtr.Zero) SetThreadDpiAwarenessContext(prior);
        }
    }
}
