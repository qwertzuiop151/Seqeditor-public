// SeqEditorLauncher.cs - Zero-console Windows GUI launcher for shared/network folders.
// Copies SeqEditor-portable.exe into %LOCALAPPDATA%\SeqEditor-Local (only when newer)
// and launches the local copy so nobody holds a file lock on the shared executable.
// Build: csc /target:winexe /optimize+ /nologo /win32icon:build\icon.ico /r:System.Windows.Forms.dll /out:SeqEditor.exe scripts\SeqEditorLauncher.cs
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("SeqEditor Launcher")]
[assembly: AssemblyDescription("Launches a local copy of SeqEditor-portable.exe from a shared folder without holding a network lock.")]
[assembly: AssemblyProduct("SeqEditor")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class Program
{
    private const string PortableName = "SeqEditor-portable.exe";

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            string ownExe = Assembly.GetExecutingAssembly().Location;
            string ownDir = Path.GetDirectoryName(ownExe) ?? AppDomain.CurrentDomain.BaseDirectory;
            string localBase = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrWhiteSpace(localBase))
            {
                localBase = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            }
            string localDir = Path.Combine(localBase, "SeqEditor-Local");
            Directory.CreateDirectory(localDir);

            string src = FindSharedPortable(ownDir);
            if (src == null)
            {
                // Shared exe may be mid-replacement; wait briefly before falling back to local cache.
                Thread.Sleep(2000);
                src = FindSharedPortable(ownDir);
            }

            string target = null;
            if (src != null)
            {
                target = EnsureLocalCopy(src, localDir);
            }

            if (target == null)
            {
                target = FindLatestLocalCopy(localDir);
            }

            if (target == null)
            {
                MessageBox.Show(
                    "SeqEditor-portable.exe was not found in:\n\n" +
                    "  " + Path.Combine(ownDir, "SeqEditor", PortableName) + "\n" +
                    "  " + Path.Combine(ownDir, "app", PortableName) + "\n" +
                    "  " + Path.Combine(ownDir, "bin", PortableName) + "\n" +
                    "  " + Path.Combine(ownDir, PortableName) + "\n\n" +
                    "Place SeqEditor-portable.exe in a SeqEditor or app subfolder next to SeqEditor.exe and try again.",
                    "SeqEditor",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return 1;
            }

            CleanupOldCopies(localDir, Path.GetFileName(target));

            var psi = new ProcessStartInfo
            {
                FileName = target,
                Arguments = BuildArguments(args),
                UseShellExecute = false,
                WorkingDirectory = ownDir
            };
            Process.Start(psi);
            return 0;
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                "Could not start SeqEditor:\n\n" + ex.Message,
                "SeqEditor",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string FindSharedPortable(string ownDir)
    {
        string[] candidates =
        {
            Path.Combine(ownDir, "SeqEditor", PortableName),
            Path.Combine(ownDir, "app", PortableName),
            Path.Combine(ownDir, "bin", PortableName),
            Path.Combine(ownDir, PortableName)
        };
        foreach (string path in candidates)
        {
            try
            {
                if (File.Exists(path)) return path;
            }
            catch
            {
                // Ignore transient network errors and try next candidate.
            }
        }
        return null;
    }

    private static string EnsureLocalCopy(string src, string localDir)
    {
        try
        {
            var info = new FileInfo(src);
            long size = info.Length;
            long ticks = info.LastWriteTimeUtc.Ticks;
            string targetName = "SeqEditor-portable_" + size + "_" + ticks + ".exe";
            string target = Path.Combine(localDir, targetName);
            if (File.Exists(target))
            {
                var existing = new FileInfo(target);
                if (existing.Length == size) return target;
            }

            string tmp = target + ".tmp." + Process.GetCurrentProcess().Id + "." + Environment.TickCount;
            try
            {
                using (var input = new FileStream(src, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var output = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    input.CopyTo(output, 1024 * 1024);
                }

                try
                {
                    File.Move(tmp, target);
                }
                catch (IOException)
                {
                    // Another concurrent launch may have completed the exact same copy.
                    if (File.Exists(target) && new FileInfo(target).Length == size)
                    {
                        TryDelete(tmp);
                        return target;
                    }
                    throw;
                }
                return target;
            }
            catch
            {
                TryDelete(tmp);
                if (File.Exists(target) && new FileInfo(target).Length == size) return target;
                return null;
            }
        }
        catch
        {
            return null;
        }
    }

    private static void CleanupOldCopies(string localDir, string keepFileName)
    {
        try
        {
            foreach (string file in Directory.GetFiles(localDir, "SeqEditor-portable_*.exe"))
            {
                if (!string.Equals(Path.GetFileName(file), keepFileName, StringComparison.OrdinalIgnoreCase))
                {
                    TryDelete(file);
                }
            }
        }
        catch
        {
            // Best-effort cleanup; running older copies stay until next launch.
        }
    }

    private static string FindLatestLocalCopy(string localDir)
    {
        try
        {
            string best = null;
            DateTime bestTime = DateTime.MinValue;
            foreach (string file in Directory.GetFiles(localDir, "SeqEditor-portable_*.exe"))
            {
                DateTime t = File.GetLastWriteTimeUtc(file);
                if (t > bestTime)
                {
                    bestTime = t;
                    best = file;
                }
            }
            return best;
        }
        catch
        {
            return null;
        }
    }

    private static void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch
        {
            // Ignore locked files (e.g. an older instance still open on this PC).
        }
    }

    private static string BuildArguments(string[] args)
    {
        if (args == null || args.Length == 0) return string.Empty;
        var sb = new StringBuilder();
        for (int i = 0; i < args.Length; i++)
        {
            if (i > 0) sb.Append(' ');
            string a = args[i] ?? string.Empty;
            if (a.Length > 0 && a.IndexOfAny(new[] { ' ', '\t', '"', '\n', '\v' }) < 0)
            {
                sb.Append(a);
            }
            else
            {
                sb.Append('"');
                int bs = 0;
                foreach (char c in a)
                {
                    if (c == '\\') bs++;
                    else if (c == '"')
                    {
                        sb.Append('\\', bs * 2 + 1);
                        sb.Append('"');
                        bs = 0;
                    }
                    else
                    {
                        if (bs > 0) { sb.Append('\\', bs); bs = 0; }
                        sb.Append(c);
                    }
                }
                if (bs > 0) sb.Append('\\', bs * 2);
                sb.Append('"');
            }
        }
        return sb.ToString();
    }
}
