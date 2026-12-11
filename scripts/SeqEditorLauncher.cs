// SeqEditorLauncher.cs - Zero-console Windows GUI launcher for shared/network folders.
// Finds the newest SeqEditor*.exe (with or without a version number in its filename) in
// SeqEditor\, app\, bin\, or the same folder, copies it into %LOCALAPPDATA%\SeqEditor-Local
// (only when newer), and launches the local copy so nobody holds a network file lock.
// Build: csc /target:winexe /optimize+ /nologo /win32icon:build\icon.ico /r:System.Windows.Forms.dll /out:SeqEditor.exe scripts\SeqEditorLauncher.cs
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("SeqEditor Launcher")]
[assembly: AssemblyDescription("Launches a local copy of the newest SeqEditor portable executable from a shared folder without holding a network lock.")]
[assembly: AssemblyProduct("SeqEditor")]
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyFileVersion("1.1.0.0")]

internal static class Program
{
    // A real Electron portable build is ~140 MB; the launcher itself is < 100 KB.
    // Skipping files below 512 KB prevents the launcher from ever picking itself or a renamed copy of itself.
    private const long MinPortableBytes = 512L * 1024L;
    private static readonly Regex VersionInNameRx = new Regex(
        @"(?:^|[^0-9])v?(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([A-Za-z0-9._-]+))?",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private sealed class Candidate
    {
        public string FullPath;
        public int Major;
        public int Minor;
        public int Patch;
        public int Rev;
        public bool HasVersion;
        public bool IsPreRelease;
        public long LastWriteUtcTicks;
        public long Size;
    }

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            string ownExe = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
            string ownDir = Path.GetDirectoryName(ownExe) ?? AppDomain.CurrentDomain.BaseDirectory;
            string localBase = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrWhiteSpace(localBase))
            {
                localBase = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            }
            string localDir = Path.Combine(localBase, "SeqEditor-Local");
            Directory.CreateDirectory(localDir);

            string src = FindNewestSharedPortable(ownDir, ownExe);
            if (src == null)
            {
                // Shared exe may be mid-replacement; wait briefly before falling back to local cache.
                Thread.Sleep(2000);
                src = FindNewestSharedPortable(ownDir, ownExe);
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
                    "No SeqEditor executable (SeqEditor*.exe) was found in:\n\n" +
                    "  " + Path.Combine(ownDir, "SeqEditor") + "\n" +
                    "  " + Path.Combine(ownDir, "app") + "\n" +
                    "  " + Path.Combine(ownDir, "bin") + "\n" +
                    "  " + ownDir + "\n\n" +
                    "Place a SeqEditor portable executable (for example SeqEditor-2.17.27-portable.exe or SeqEditor-portable.exe) in the SeqEditor subfolder next to SeqEditor.exe and try again.",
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

    private static string FindNewestSharedPortable(string ownDir, string ownExe)
    {
        string[] searchDirs =
        {
            Path.Combine(ownDir, "SeqEditor"),
            Path.Combine(ownDir, "app"),
            Path.Combine(ownDir, "bin"),
            ownDir
        };

        foreach (string dir in searchDirs)
        {
            var found = ScanDir(dir, ownExe);
            if (found.Count > 0)
            {
                found.Sort(CompareCandidatesDesc);
                return found[0].FullPath;
            }
        }
        return null;
    }

    private static List<Candidate> ScanDir(string dir, string ownExe)
    {
        var list = new List<Candidate>();
        try
        {
            if (!Directory.Exists(dir)) return list;
            foreach (string path in Directory.GetFiles(dir, "SeqEditor*.exe"))
            {
                try
                {
                    string full = Path.GetFullPath(path);
                    if (string.Equals(full, ownExe, StringComparison.OrdinalIgnoreCase)) continue;
                    var info = new FileInfo(full);
                    if (!info.Exists || info.Length < MinPortableBytes) continue;
                    list.Add(BuildCandidate(full, info));
                }
                catch
                {
                    // Skip unreadable entry and continue.
                }
            }
        }
        catch
        {
            // Ignore transient network directory errors.
        }
        return list;
    }

    private static Candidate BuildCandidate(string fullPath, FileInfo info)
    {
        var c = new Candidate
        {
            FullPath = fullPath,
            LastWriteUtcTicks = info.LastWriteTimeUtc.Ticks,
            Size = info.Length
        };

        string fileName = Path.GetFileNameWithoutExtension(fullPath) ?? string.Empty;
        Match m = VersionInNameRx.Match(fileName);
        if (m.Success)
        {
            c.HasVersion = true;
            c.Major = ParseInt(m.Groups[1].Value);
            c.Minor = ParseInt(m.Groups[2].Value);
            c.Patch = ParseInt(m.Groups[3].Value);
            c.Rev = ParseInt(m.Groups[4].Value);
            string suffix = m.Groups[5].Value ?? string.Empty;
            // "-portable" is packaging metadata, not a pre-release tag.
            c.IsPreRelease = suffix.Length > 0
                && !string.Equals(suffix, "portable", StringComparison.OrdinalIgnoreCase);
            return c;
        }

        // No version in filename (e.g. SeqEditor-portable.exe): fall back to Windows PE FileVersion metadata.
        try
        {
            FileVersionInfo fvi = FileVersionInfo.GetVersionInfo(fullPath);
            if (fvi != null && (fvi.FileMajorPart > 0 || fvi.FileMinorPart > 0 || fvi.FileBuildPart > 0))
            {
                c.HasVersion = true;
                c.Major = fvi.FileMajorPart;
                c.Minor = fvi.FileMinorPart;
                c.Patch = fvi.FileBuildPart;
                c.Rev = fvi.FilePrivatePart;
                c.IsPreRelease = !string.IsNullOrEmpty(fvi.ProductVersion) && fvi.ProductVersion.Contains("-");
            }
        }
        catch
        {
            // Leave HasVersion = false; LastWriteTimeUtc decides.
        }
        return c;
    }

    private static int CompareCandidatesDesc(Candidate a, Candidate b)
    {
        // Prefer versioned candidates over unversioned ones.
        int cmp = b.HasVersion.CompareTo(a.HasVersion);
        if (cmp != 0) return cmp;
        if (a.HasVersion && b.HasVersion)
        {
            cmp = b.Major.CompareTo(a.Major);
            if (cmp != 0) return cmp;
            cmp = b.Minor.CompareTo(a.Minor);
            if (cmp != 0) return cmp;
            cmp = b.Patch.CompareTo(a.Patch);
            if (cmp != 0) return cmp;
            cmp = b.Rev.CompareTo(a.Rev);
            if (cmp != 0) return cmp;
            // Final release beats pre-release of the same version number.
            cmp = a.IsPreRelease.CompareTo(b.IsPreRelease);
            if (cmp != 0) return cmp;
        }
        return b.LastWriteUtcTicks.CompareTo(a.LastWriteUtcTicks);
    }

    private static int ParseInt(string s)
    {
        int v;
        return int.TryParse(s, out v) ? v : 0;
    }

    private static string EnsureLocalCopy(string src, string localDir)
    {
        try
        {
            var info = new FileInfo(src);
            long size = info.Length;
            long ticks = info.LastWriteTimeUtc.Ticks;
            string stem = SanitizeFileStem(Path.GetFileNameWithoutExtension(src));
            string targetName = stem + "_" + size + "_" + ticks + ".exe";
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

    private static string SanitizeFileStem(string s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "SeqEditor-portable";
        var sb = new StringBuilder(s.Length);
        foreach (char c in s)
        {
            if (char.IsLetterOrDigit(c) || c == '-' || c == '_' || c == '.') sb.Append(c);
            else sb.Append('_');
        }
        return sb.ToString();
    }

    private static void CleanupOldCopies(string localDir, string keepFileName)
    {
        try
        {
            foreach (string file in Directory.GetFiles(localDir, "SeqEditor*.exe"))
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
            foreach (string file in Directory.GetFiles(localDir, "SeqEditor*.exe"))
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
