// The program Windows starts when you double-click a PGN file. It makes sure the small local server is running,
// hands it the game, and opens the coach in its own window. Built by build.ps1 with the compiler that comes with Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Chess Coach")]
[assembly: AssemblyProduct("Chess Coach")]
[assembly: AssemblyVersion("0.1.0.0")]

static class ChessCoach
{
    const string Site = "http://127.0.0.1:8766/";

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            byte[] game = null;
            if (args.Length > 0)
            {
                var info = new FileInfo(args[0]);
                if (!info.Exists) return Fail("I couldn't find this file:\n" + args[0]);
                if (info.Length > 4 * 1024 * 1024) return Fail("This file is too big to open (over 4 MB):\n" + args[0]);
                game = File.ReadAllBytes(args[0]);
            }
            if (!Ping() && !StartServer(dir)) return Fail("The local server didn't start. Restart the computer and try again.\nIf it keeps happening, another program may be using port 8766.");

            string url = Site;
            if (game != null)
            {
                using (var web = NewClient())
                {
                    web.Headers["X-Chess-Coach"] = "1";
                    url += "?game=" + System.Text.Encoding.ASCII.GetString(web.UploadData(Site + "api/inbox", "POST", game));
                }
            }
            OpenWindow(url);
            return 0;
        }
        catch (Exception e) { return Fail("Something went wrong:\n" + e.Message); }
    }

    static WebClient NewClient() { return new WebClient { Proxy = null }; }

    static bool Ping()
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(Site + "api/ping");
            r.Proxy = null; r.Timeout = 700;
            using (var a = r.GetResponse()) using (var s = new StreamReader(a.GetResponseStream())) return s.ReadToEnd() == "chess-coach";
        }
        catch { return false; }
    }

    static bool StartServer(string dir)
    {
        string node = FindNode();
        if (node == null) throw new Exception("Node.js is needed and wasn't found. Install it from nodejs.org, then try again.");
        Process.Start(new ProcessStartInfo(node, "\"" + Path.Combine(dir, "server.js") + "\" --auto-exit") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = dir });
        for (int i = 0; i < 60; i++) { if (Ping()) return true; Thread.Sleep(120); }
        return false;
    }

    static string FindNode()
    {
        string known = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe");
        if (File.Exists(known)) return known;
        foreach (string p in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            try { string f = Path.Combine(p.Trim('"', ' '), "node.exe"); if (p.Length > 0 && File.Exists(f)) return f; } catch { }
        }
        return null;
    }

    /// Edge or Chrome can show a page in a plain window of its own, without tabs or an address bar.
    static void OpenWindow(string url)
    {
        string x86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), x64 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string[] browsers = { x86 + @"\Microsoft\Edge\Application\msedge.exe", x64 + @"\Microsoft\Edge\Application\msedge.exe", x64 + @"\Google\Chrome\Application\chrome.exe", x86 + @"\Google\Chrome\Application\chrome.exe" };
        foreach (string b in browsers)
            if (File.Exists(b)) { Process.Start(new ProcessStartInfo(b, "--app=" + url + " --window-size=1340,940") { UseShellExecute = false }); return; }
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    static int Fail(string text) { MessageBox.Show(text, "Chess Coach", MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1; }
}
