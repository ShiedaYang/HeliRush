using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("HeliRush")]
[assembly: AssemblyProduct("HeliRush")]
[assembly: AssemblyDescription("HeliRush 3D 离线游戏启动器")]

internal static class HeliRush
{
    [STAThread]
    private static int Main(string[] args)
    {
        string directory = AppDomain.CurrentDomain.BaseDirectory;
        string game = Path.Combine(directory, "index.html");
        bool checkOnly = args.Length == 1 && args[0] == "--check";
        try
        {
            if (!File.Exists(game) || !File.Exists(Path.Combine(directory, "src", "app.js")))
                throw new FileNotFoundException("请先将压缩包完整解压，再从解压后的文件夹中启动游戏。");
            if (!checkOnly)
                Process.Start(new ProcessStartInfo(game) { UseShellExecute = true, WorkingDirectory = directory });
            return 0;
        }
        catch (Exception error)
        {
            if (!checkOnly)
                MessageBox.Show(error.Message + "\n\n也可以用浏览器打开解压目录中的 index.html。",
                    "HeliRush", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
