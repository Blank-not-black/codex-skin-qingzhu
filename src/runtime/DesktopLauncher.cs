// Built locally as a .NET Framework Windows application. No console or login service.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("Codex · 青猪")]
[assembly: AssemblyProduct("Codex Anime Skin")]
[assembly: AssemblyDescription("青猪 · 放学以后 | 非官方主题加载器")]

internal static class DesktopLauncher
{
    private const string Title = "Codex · 青猪";
    private static volatile string status = "正在启动";

    // Use a small original rabbit in the tray so the two exit commands are distinct.
    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr handle);

    private static Icon TrayIcon()
    {
        using (Bitmap bitmap = new Bitmap(32, 32))
        using (Graphics g = Graphics.FromImage(bitmap))
        using (Brush ink = new SolidBrush(Color.FromArgb(54, 34, 58)))
        using (Brush ivory = new SolidBrush(Color.FromArgb(250, 245, 235)))
        using (Brush rose = new SolidBrush(Color.FromArgb(184, 84, 112)))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.FillEllipse(ink, 0, 0, 32, 32);
            g.FillEllipse(ivory, 8, 3, 6, 16);
            g.FillEllipse(ivory, 18, 3, 6, 16);
            g.FillEllipse(ivory, 5, 12, 22, 16);
            g.FillEllipse(ink, 10, 18, 3, 3);
            g.FillEllipse(ink, 19, 18, 3, 3);
            g.FillEllipse(rose, 14, 21, 4, 3);
            IntPtr handle = bitmap.GetHicon();
            try { using (Icon icon = Icon.FromHandle(handle)) return (Icon)icon.Clone(); }
            finally { DestroyIcon(handle); }
        }
    }

    private static ProcessStartInfo StartInfo(bool check)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string[] config = File.ReadAllLines(Path.Combine(root, "current.txt"));
        if (config.Length != 2 || !Regex.IsMatch(config[0], @"^\d+\.\d+\.\d+$") ||
            !Regex.IsMatch(config[1], @"^[A-Za-z]:\\") || !File.Exists(config[1]) ||
            !String.Equals(Path.GetFileName(config[1]), "node.exe", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException();
        string dir = Path.Combine(root, "versions", config[0]);
        string entry = check ? @"scripts\check.mjs" : @"src\runtime\windows.mjs";
        if (!File.Exists(Path.Combine(dir, entry))) throw new FileNotFoundException();
        return new ProcessStartInfo {
            FileName = config[1], WorkingDirectory = dir,
            Arguments = check ? entry : entry + " --current-profile --background",
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
    }

    private static void ReceiveStatus(object sender, DataReceivedEventArgs line)
    {
        switch (line.Data)
        {
            case "Theme: home": status = "图书馆 · 首页"; break;
            case "Theme: thread": status = "图书馆 · 任务"; break;
            case "Theme: dot": status = "图书馆 · Dot"; break;
            case "Theme: recovering": status = "正在恢复主题"; break;
            case "Theme: native": status = "原生"; break;
            case "Theme: suspended": status = "等待支持的页面"; break;
        }
    }

    private static int Run(bool check)
    {
        using (Icon icon = TrayIcon())
        using (Process worker = new Process())
        {
            worker.StartInfo = StartInfo(check);
            worker.OutputDataReceived += ReceiveStatus;
            worker.Start();
            worker.BeginOutputReadLine();
            worker.BeginErrorReadLine();
            if (check)
            {
                worker.StandardInput.Close();
                return worker.WaitForExit(15000) ? worker.ExitCode : 2;
            }

            using (ContextMenuStrip menu = new ContextMenuStrip())
            using (NotifyIcon tray = new NotifyIcon())
            using (Timer timer = new Timer())
            {
                bool stopping = false;
                ToolStripItem heading = menu.Items.Add(Title);
                heading.Enabled = false;
                menu.Items.Add("关闭调试端口需从托盘退出 Codex").Enabled = false;
                menu.Items.Add(new ToolStripSeparator());
                ToolStripItem stop = menu.Items.Add("撤去主题并退出加载器");
                stop.Click += delegate {
                    stopping = true;
                    stop.Enabled = false;
                    worker.StandardInput.Close();
                };
                tray.Icon = icon;
                tray.ContextMenuStrip = menu;
                tray.Text = Title;
                tray.Visible = true;
                timer.Interval = 500;
                timer.Tick += delegate {
                    if (worker.HasExited) { Application.ExitThread(); return; }
                    string label = Title + "  |  " + (stopping ? "正在退出" : status);
                    if (tray.Text != label) tray.Text = heading.Text = label;
                };
                timer.Start();
                Application.Run();
                tray.Visible = false;
                return stopping || !worker.HasExited ? 0 : worker.ExitCode;
            }
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool check = args.Length == 1 && args[0] == "--check";
        if (args.Length != 0 && !check) return 2;
        int code;
        try {
            bool first;
            using (var single = new System.Threading.Mutex(false, @"Local\CodexAnimeSkin.Tray", out first)) {
                if (!check && !first) return 0;
                Application.EnableVisualStyles();
                code = Run(check);
                GC.KeepAlive(single);
            }
        }
        catch (Exception) { code = 1; }
        if (check || code == 0) return code;
        string message;
        switch (code)
        {
            case 23: message = "Codex 已在运行。请保存进度并从系统托盘退出后再打开主题。当前窗口未改动。"; break;
            case 24: message = "当前 Codex 版本尚未适配。请先用官方入口启动。"; break;
            case 25: message = "商店应用或主题文件未通过检查。"; break;
            case 26: message = "未能启动或确认官方客户端的本机监听。"; break;
            case 27: message = "等待唯一的 Codex 主窗口超时，或窗口地址校验失败。"; break;
            case 28: message = "主窗口已找到，但页面尚未就绪或未接受主题。"; break;
            case 29: message = "主窗口已就绪，图书馆素材解码失败。"; break;
            case 30: message = "主题曾成功加载，随后连接中断。"; break;
            case 31: message = "本次启动凭据或窗口身份校验失败。"; break;
            default: message = "后台程序启动失败。请检查主题安装和 Node.js。"; break;
        }
        if (code >= 27 && code <= 29)
            message += "\n可在启动后五分钟内重新点击主题入口重试。";
        if (code >= 26)
            message += "\n如需关闭调试端口，请保存进度后从托盘退出 Codex。";
        message = "启动检查 " + code + "  ·  " + message;
        MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
        return code;
    }
}
