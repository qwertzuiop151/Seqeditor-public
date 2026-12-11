// SeqEditorLauncher.cs - Zero-console Windows GUI launcher for shared/network and local folders.
// Features:
//   1. Instant Named Pipe handoff (~15 ms) for double-clicked files when SeqEditor is already running
//      (skips network share checks, file copying, NSIS extraction, and second Electron process startup).
//   2. Persistent unpacked local cache (%LOCALAPPDATA%\SeqEditor-Local\app\<key>\) so warm launches
//      start native Electron directly (~0.7 s) instead of re-extracting 300+ MB on every launch.
//   3. Supports both single-file portable executables (SeqEditor*.exe) and fast zip archives
//      (SeqEditor*.zip). Portable executables automatically stage their unpacked copy in the
//      background on first run (--stage-unpacked-dir); zip archives extract in one streaming pass.
//   4. Double-buffered 4 MB network copy with a subtle dark progress pill only if first-run staging
//      takes longer than 350 ms. Never opens a console window and never holds a network file lock.
//
// Build:
//   csc /target:winexe /optimize+ /nologo /win32icon:build\icon.ico ^
//       /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll ^
//       /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll ^
//       /out:SeqEditor.exe scripts\SeqEditorLauncher.cs
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.IO.Pipes;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("SeqEditor Launcher")]
[assembly: AssemblyDescription("Fast zero-console launcher for SeqEditor with instant file-open handoff and persistent local unpacked cache.")]
[assembly: AssemblyProduct("SeqEditor")]
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

internal static class Program
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateHardLinkW(string lpFileName, string lpExistingFileName, IntPtr lpSecurityAttributes);

    // A real Electron portable build or zip archive is > 100 MB; the launcher itself is < 120 KB.
    // Skipping files below 512 KB prevents the launcher from ever picking itself or a renamed copy.
    private const long MinPayloadBytes = 512L * 1024L;
    private const int CopyBufferBytes = 4 * 1024 * 1024;
    private const int ZipReadBufferBytes = 1024 * 1024;
    private const int ProgressDelayMs = 350;

    private static readonly Regex VersionInNameRx = new Regex(
        @"(?:^|[^0-9])v?(\d+)\.(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([A-Za-z0-9._-]+))?",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly HashSet<string> PackagingSuffixes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "portable", "win", "win64", "x64", "unpacked", "app"
    };

    private sealed class Candidate
    {
        public string FullPath;
        public bool IsZip;
        public int Major;
        public int Minor;
        public int Patch;
        public int Rev;
        public bool HasVersion;
        public bool IsPreRelease;
        public long LastWriteUtcTicks;
        public long Size;

        public string VersionString()
        {
            if (!HasVersion) return string.Empty;
            if (Rev > 0) return string.Format("{0}.{1}.{2}.{3}", Major, Minor, Patch, Rev);
            return string.Format("{0}.{1}.{2}", Major, Minor, Patch);
        }

        public string CacheKey()
        {
            string stem = SanitizeFileStem(Path.GetFileNameWithoutExtension(FullPath));
            return stem + "_" + Size + "_" + LastWriteUtcTicks;
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            string[] safeArgs = args ?? new string[0];
            bool isIsolated = IsIsolatedInvocation(safeArgs);
            string pipeName = ResolvePipeName(isIsolated);
            List<string> fileArgs = ExtractExistingFileArgs(safeArgs);

            // FAST PATH 0: Double-clicked file(s) while SeqEditor is already running -> ~15 ms handoff.
            // Runs BEFORE touching any network share, scanning directories, or spawning Electron.
            if (pipeName != null && fileArgs.Count > 0)
            {
                string reply;
                if (TrySendPipeCommand(pipeName, BuildOpenPayload(fileArgs), 60, 450, out reply))
                {
                    return 0;
                }
            }

            string ownExe = Path.GetFullPath(Assembly.GetExecutingAssembly().Location);
            string ownDir = Path.GetDirectoryName(ownExe) ?? AppDomain.CurrentDomain.BaseDirectory;
            string localDir = ResolveLocalCacheDir();
            string appsRoot = Path.Combine(localDir, "app");
            Directory.CreateDirectory(localDir);
            Directory.CreateDirectory(appsRoot);

            Candidate src = FindNewestSharedCandidate(ownDir, ownExe);
            if (src == null)
            {
                // Shared file may be mid-replacement; wait briefly before falling back to local cache.
                Thread.Sleep(1500);
                src = FindNewestSharedCandidate(ownDir, ownExe);
            }

            if (src != null)
            {
                string key = src.CacheKey();
                string unpackedDir = Path.Combine(appsRoot, key);
                string unpackedExe = Path.Combine(unpackedDir, "SeqEditor.exe");
                string readyMarker = Path.Combine(unpackedDir, ".ready");

                // FAST PATH 1: Persistent unpacked local cache HIT -> native Electron launch (~0.7 s).
                if (File.Exists(readyMarker) && File.Exists(unpackedExe))
                {
                    // If launched with no file args while this exact version is already running, just focus it.
                    if (pipeName != null && safeArgs.Length == 0)
                    {
                        if (TryFocusMatchingRunningInstance(pipeName, src.VersionString()))
                        {
                            return 0;
                        }
                    }

                    StartProcess(unpackedExe, BuildArguments(safeArgs), ownDir);
                    CleanupAfterLaunch(localDir, appsRoot, key, null);
                    return 0;
                }

                // FIRST RUN OF A NEW VERSION (Cache MISS):
                if (src.IsZip)
                {
                    string extractedExe = EnsureExtractedZip(src, appsRoot, unpackedDir, readyMarker);
                    if (extractedExe != null)
                    {
                        StartProcess(extractedExe, BuildArguments(safeArgs), ownDir);
                        CleanupAfterLaunch(localDir, appsRoot, key, null);
                        return 0;
                    }
                }
                else
                {
                    string localPortable = EnsureLocalPortableCopy(src, localDir, key);
                    if (localPortable != null)
                    {
                        // Launch immediately AND instruct the app to cache its already-extracted runtime
                        // quietly in the background after the UI has painted.
                        var launchArgs = new List<string>(safeArgs);
                        launchArgs.Add("--stage-unpacked-dir=" + unpackedDir);
                        StartProcess(localPortable, BuildArguments(launchArgs.ToArray()), ownDir);
                        CleanupAfterLaunch(localDir, appsRoot, key, Path.GetFileName(localPortable));
                        return 0;
                    }
                }
            }

            // FALLBACK: Network unavailable or staging failed -> use latest cached local copy.
            string fallbackUnpacked = FindLatestLocalUnpackedExe(appsRoot);
            if (fallbackUnpacked != null)
            {
                StartProcess(fallbackUnpacked, BuildArguments(safeArgs), ownDir);
                return 0;
            }

            string fallbackPortable = FindLatestLocalPortableCopy(localDir);
            if (fallbackPortable != null)
            {
                StartProcess(fallbackPortable, BuildArguments(safeArgs), ownDir);
                return 0;
            }

            MessageBox.Show(
                "No SeqEditor build (SeqEditor*.exe or SeqEditor*.zip) was found in:\n\n" +
                "  " + Path.Combine(ownDir, "SeqEditor") + "\n" +
                "  " + Path.Combine(ownDir, "app") + "\n" +
                "  " + Path.Combine(ownDir, "bin") + "\n" +
                "  " + ownDir + "\n\n" +
                "Place a SeqEditor portable executable (for example SeqEditor-2.17.31-portable.exe) or zip package in the SeqEditor subfolder next to SeqEditor.exe and try again.",
                "SeqEditor",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return 1;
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

    private static void StartProcess(string exePath, string arguments, string workingDir)
    {
        var psi = new ProcessStartInfo
        {
            FileName = exePath,
            Arguments = arguments,
            UseShellExecute = false,
            WorkingDirectory = Directory.Exists(workingDir) ? workingDir : Path.GetDirectoryName(exePath)
        };
        Process.Start(psi);
    }

    private static string ResolveLocalCacheDir()
    {
        string overrideDir = Environment.GetEnvironmentVariable("SEQEDITOR_LOCAL_CACHE_DIR");
        if (!string.IsNullOrWhiteSpace(overrideDir))
        {
            return Path.GetFullPath(overrideDir.Trim());
        }
        string localBase = Environment.GetEnvironmentVariable("LOCALAPPDATA");
        if (string.IsNullOrWhiteSpace(localBase))
        {
            localBase = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        }
        return Path.Combine(localBase, "SeqEditor-Local");
    }

    private static bool IsIsolatedInvocation(string[] args)
    {
        foreach (string a in args)
        {
            if (string.IsNullOrEmpty(a)) continue;
            if (string.Equals(a, "--compare", StringComparison.Ordinal)) return true;
            if (a.StartsWith("--user-data-dir", StringComparison.Ordinal)) return true;
            if (a.StartsWith("--remote-debugging-port", StringComparison.Ordinal)) return true;
        }
        return false;
    }

    private static string ResolvePipeName(bool isIsolated)
    {
        string overridePipe = Environment.GetEnvironmentVariable("SEQEDITOR_FAST_OPEN_PIPE");
        if (!string.IsNullOrWhiteSpace(overridePipe))
        {
            string p = overridePipe.Trim();
            const string prefix = @"\\.\pipe\";
            return p.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) ? p.Substring(prefix.Length) : p;
        }
        if (isIsolated) return null;
        return "SeqEditor-Open-" + SanitizePipeToken(Environment.UserName);
    }

    private static string SanitizePipeToken(string raw)
    {
        if (string.IsNullOrEmpty(raw)) return "user";
        var sb = new StringBuilder(raw.Length);
        foreach (char c in raw)
        {
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_')
                sb.Append(c);
            else
                sb.Append('_');
        }
        return sb.Length > 0 ? sb.ToString() : "user";
    }

    private static List<string> ExtractExistingFileArgs(string[] args)
    {
        var files = new List<string>();
        foreach (string a in args)
        {
            if (string.IsNullOrWhiteSpace(a) || a.StartsWith("-", StringComparison.Ordinal)) continue;
            try
            {
                if (File.Exists(a)) files.Add(Path.GetFullPath(a));
            }
            catch
            {
                // Ignore invalid path strings.
            }
        }
        return files;
    }

    private static string BuildOpenPayload(List<string> paths)
    {
        var sb = new StringBuilder();
        sb.Append("{\"action\":\"open\",\"paths\":[");
        for (int i = 0; i < paths.Count; i++)
        {
            if (i > 0) sb.Append(',');
            AppendJsonString(sb, paths[i]);
        }
        sb.Append("]}\n");
        return sb.ToString();
    }

    private static void AppendJsonString(StringBuilder sb, string value)
    {
        sb.Append('"');
        foreach (char c in value)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
    }

    private static bool TryFocusMatchingRunningInstance(string pipeName, string expectedVersion)
    {
        string pingReply;
        if (!TrySendPipeCommand(pipeName, "{\"action\":\"ping\"}\n", 40, 200, out pingReply))
        {
            return false;
        }
        if (!string.IsNullOrEmpty(expectedVersion))
        {
            string expectedToken = "\"version\":\"" + expectedVersion + "\"";
            if (pingReply == null || pingReply.IndexOf(expectedToken, StringComparison.OrdinalIgnoreCase) < 0)
            {
                return false;
            }
        }
        string focusReply;
        return TrySendPipeCommand(pipeName, "{\"action\":\"focus\"}\n", 40, 250, out focusReply);
    }

    private static bool TrySendPipeCommand(string pipeName, string payloadLine, int connectTimeoutMs, int readTimeoutMs, out string replyLine)
    {
        replyLine = null;
        try
        {
            using (var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut))
            {
                pipe.Connect(connectTimeoutMs);
                byte[] bytes = Encoding.UTF8.GetBytes(payloadLine);
                pipe.Write(bytes, 0, bytes.Length);
                pipe.Flush();

                string line = null;
                Exception readErr = null;
                var done = new ManualResetEventSlim(false);
                ThreadPool.QueueUserWorkItem(_ =>
                {
                    try
                    {
                        using (var reader = new StreamReader(pipe, Encoding.UTF8, false, 1024, true))
                        {
                            line = reader.ReadLine();
                        }
                    }
                    catch (Exception ex)
                    {
                        readErr = ex;
                    }
                    finally
                    {
                        done.Set();
                    }
                });

                if (!done.Wait(readTimeoutMs))
                {
                    return false;
                }
                if (readErr != null || string.IsNullOrEmpty(line)) return false;
                replyLine = line;
                return line.IndexOf("\"ok\":true", StringComparison.Ordinal) >= 0;
            }
        }
        catch
        {
            return false;
        }
    }

    private static Candidate FindNewestSharedCandidate(string ownDir, string ownExe)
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
                return found[0];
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
            ScanPattern(dir, "SeqEditor*.exe", false, ownExe, list);
            ScanPattern(dir, "SeqEditor*.zip", true, ownExe, list);
        }
        catch
        {
            // Ignore transient network directory errors.
        }
        return list;
    }

    private static void ScanPattern(string dir, string pattern, bool isZip, string ownExe, List<Candidate> list)
    {
        try
        {
            foreach (string path in Directory.GetFiles(dir, pattern))
            {
                try
                {
                    string full = Path.GetFullPath(path);
                    if (!isZip && string.Equals(full, ownExe, StringComparison.OrdinalIgnoreCase)) continue;
                    var info = new FileInfo(full);
                    if (!info.Exists || info.Length < MinPayloadBytes) continue;
                    list.Add(BuildCandidate(full, info, isZip));
                }
                catch
                {
                    // Skip unreadable entry and continue.
                }
            }
        }
        catch
        {
            // Ignore pattern scan error.
        }
    }

    private static Candidate BuildCandidate(string fullPath, FileInfo info, bool isZip)
    {
        var c = new Candidate
        {
            FullPath = fullPath,
            IsZip = isZip,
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
            c.IsPreRelease = suffix.Length > 0 && !PackagingSuffixes.Contains(suffix);
            return c;
        }

        // Only open PE metadata over the network if an .exe has no version number in its filename.
        if (!isZip)
        {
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
        }
        return c;
    }

    private static int CompareCandidatesDesc(Candidate a, Candidate b)
    {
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
            cmp = a.IsPreRelease.CompareTo(b.IsPreRelease);
            if (cmp != 0) return cmp;
        }
        // For the same version, a .zip package unpacks directly in one pass without NSIS overhead.
        cmp = b.IsZip.CompareTo(a.IsZip);
        if (cmp != 0) return cmp;
        return b.LastWriteUtcTicks.CompareTo(a.LastWriteUtcTicks);
    }

    private static int ParseInt(string s)
    {
        int v;
        return int.TryParse(s, out v) ? v : 0;
    }

    private sealed class ManifestItem
    {
        public string SourcePath;
        public long Length;
        public long CompressedLength;
        public long LastWriteUtcTicks;
    }

    private sealed class ZipPlanItem
    {
        public int EntryIndex;
        public string DestPath;
        public long Length;
    }

    private static Dictionary<string, ManifestItem> LoadLatestReadyManifest(string appsRoot, string excludeDir)
    {
        var map = new Dictionary<string, ManifestItem>(StringComparer.OrdinalIgnoreCase);
        try
        {
            if (!Directory.Exists(appsRoot)) return map;
            string bestDir = null;
            DateTime bestTime = DateTime.MinValue;
            foreach (string dir in Directory.GetDirectories(appsRoot))
            {
                if (string.Equals(dir, excludeDir, StringComparison.OrdinalIgnoreCase)) continue;
                string ready = Path.Combine(dir, ".ready");
                string manifest = Path.Combine(dir, ".manifest");
                if (!File.Exists(ready) || !File.Exists(manifest)) continue;
                DateTime t = File.GetLastWriteTimeUtc(ready);
                if (t > bestTime)
                {
                    bestTime = t;
                    bestDir = dir;
                }
            }
            if (bestDir == null) return map;

            foreach (string line in File.ReadAllLines(Path.Combine(bestDir, ".manifest"), Encoding.UTF8))
            {
                string[] parts = line.Split('|');
                if (parts.Length != 4) continue;
                long len, compLen, ticks;
                if (!long.TryParse(parts[1], out len)) continue;
                if (!long.TryParse(parts[2], out compLen)) continue;
                if (!long.TryParse(parts[3], out ticks)) continue;
                string full = Path.Combine(bestDir, parts[0]);
                if (File.Exists(full))
                {
                    map[parts[0]] = new ManifestItem
                    {
                        SourcePath = full,
                        Length = len,
                        CompressedLength = compLen,
                        LastWriteUtcTicks = ticks
                    };
                }
            }
        }
        catch
        {
            map.Clear();
        }
        return map;
    }

    private static bool IsImmutableRuntimePath(string relPath)
    {
        // Always extract app code under resources\app\ fresh (~2.5 MB zipped).
        // Only reuse unchanged Electron runtime files outside resources\app\ (305 MB).
        string norm = relPath.Replace('/', '\\');
        if (norm.StartsWith("resources\\app\\", StringComparison.OrdinalIgnoreCase)) return false;
        if (string.Equals(norm, ".ready", StringComparison.OrdinalIgnoreCase)) return false;
        if (string.Equals(norm, ".manifest", StringComparison.OrdinalIgnoreCase)) return false;
        return true;
    }

    private static string EnsureExtractedZip(Candidate src, string appsRoot, string unpackedDir, string readyMarker)
    {
        string unpackedExe = Path.Combine(unpackedDir, "SeqEditor.exe");
        if (File.Exists(readyMarker) && File.Exists(unpackedExe)) return unpackedExe;

        string tmpDir = unpackedDir + ".tmp." + Process.GetCurrentProcess().Id + "." + Environment.TickCount;
        string title = src.HasVersion ? ("Updating SeqEditor " + src.VersionString() + "...") : "Preparing SeqEditor...";
        using (var pill = new DelayedProgressPill(title))
        {
            try
            {
                Directory.CreateDirectory(tmpDir);
                string tmpRootFull = Path.GetFullPath(tmpDir);
                if (!tmpRootFull.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal))
                    tmpRootFull += Path.DirectorySeparatorChar;

                var prevManifest = LoadLatestReadyManifest(appsRoot, unpackedDir);
                var toExtract = new List<ZipPlanItem>();
                var manifestLines = new List<string>();
                long totalExtractBytes = 0;

                using (var fs = new FileStream(src.FullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, ZipReadBufferBytes, FileOptions.SequentialScan))
                using (var archive = new ZipArchive(fs, ZipArchiveMode.Read, false))
                {
                    string stripPrefix = DetectCommonRootPrefix(archive);
                    for (int i = 0; i < archive.Entries.Count; i++)
                    {
                        var entry = archive.Entries[i];
                        string rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                        if (stripPrefix.Length > 0 && rel.StartsWith(stripPrefix, StringComparison.OrdinalIgnoreCase))
                        {
                            rel = rel.Substring(stripPrefix.Length);
                        }
                        rel = rel.TrimStart(Path.DirectorySeparatorChar);
                        if (rel.Length == 0) continue;

                        string destPath = Path.GetFullPath(Path.Combine(tmpDir, rel));
                        if (!destPath.StartsWith(tmpRootFull, StringComparison.OrdinalIgnoreCase)) continue;

                        if (entry.FullName.EndsWith("/", StringComparison.Ordinal) || entry.FullName.EndsWith("\\", StringComparison.Ordinal))
                        {
                            Directory.CreateDirectory(destPath);
                            continue;
                        }

                        string parent = Path.GetDirectoryName(destPath);
                        if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);

                        long ticks = entry.LastWriteTime.UtcTicks;
                        manifestLines.Add(rel + "|" + entry.Length + "|" + entry.CompressedLength + "|" + ticks);

                        // Fast delta path: hard-link unchanged Electron runtime files from previous cached version (0 bytes copied!).
                        ManifestItem prev;
                        if (IsImmutableRuntimePath(rel)
                            && prevManifest.TryGetValue(rel, out prev)
                            && prev.Length == entry.Length
                            && prev.CompressedLength == entry.CompressedLength
                            && prev.LastWriteUtcTicks == ticks)
                        {
                            if (CreateHardLinkW(destPath, prev.SourcePath, IntPtr.Zero))
                            {
                                continue;
                            }
                        }

                        toExtract.Add(new ZipPlanItem
                        {
                            EntryIndex = i,
                            DestPath = destPath,
                            Length = entry.Length
                        });
                        totalExtractBytes += Math.Max(0, entry.Length);
                    }
                }

                // Extract remaining (changed or first-time) files. Use parallel workers when extracting heavy payloads.
                if (toExtract.Count > 0)
                {
                    // Largest files first so SeqEditor.exe starts immediately on Worker 0 while other workers finish small files.
                    toExtract.Sort((a, b) => b.Length.CompareTo(a.Length));
                    int workerCount = (toExtract.Count >= 4 && totalExtractBytes > 8L * 1024L * 1024L)
                        ? Math.Min(4, Math.Max(1, Environment.ProcessorCount))
                        : 1;

                    long written = 0;
                    if (workerCount == 1)
                    {
                        byte[] buf = new byte[256 * 1024];
                        using (var fs = new FileStream(src.FullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, ZipReadBufferBytes, FileOptions.SequentialScan))
                        using (var archive = new ZipArchive(fs, ZipArchiveMode.Read, false))
                        {
                            foreach (var item in toExtract)
                            {
                                ExtractEntry(archive.Entries[item.EntryIndex], item.DestPath, buf, totalExtractBytes, ref written, pill);
                            }
                        }
                    }
                    else
                    {
                        var queue = new ConcurrentQueue<ZipPlanItem>(toExtract);
                        Exception firstError = null;
                        var threads = new Thread[workerCount];
                        for (int w = 0; w < workerCount; w++)
                        {
                            threads[w] = new Thread(() =>
                            {
                                try
                                {
                                    byte[] buf = new byte[256 * 1024];
                                    using (var fs = new FileStream(src.FullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, ZipReadBufferBytes, FileOptions.SequentialScan))
                                    using (var archive = new ZipArchive(fs, ZipArchiveMode.Read, false))
                                    {
                                        ZipPlanItem item;
                                        while (Volatile.Read(ref firstError) == null && queue.TryDequeue(out item))
                                        {
                                            ExtractEntry(archive.Entries[item.EntryIndex], item.DestPath, buf, totalExtractBytes, ref written, pill);
                                        }
                                    }
                                }
                                catch (Exception ex)
                                {
                                    Interlocked.CompareExchange(ref firstError, ex, null);
                                }
                            });
                            threads[w].IsBackground = true;
                            threads[w].Start();
                        }
                        foreach (var t in threads) t.Join();
                        if (firstError != null) throw firstError;
                    }
                }

                string stagedExe = Path.Combine(tmpDir, "SeqEditor.exe");
                if (!File.Exists(stagedExe))
                {
                    TryDeleteDir(tmpDir);
                    return null;
                }

                File.WriteAllLines(Path.Combine(tmpDir, ".manifest"), manifestLines.ToArray(), Encoding.UTF8);
                File.WriteAllText(Path.Combine(tmpDir, ".ready"), "zip:" + src.VersionString() + "\n", Encoding.UTF8);

                try
                {
                    if (Directory.Exists(unpackedDir)) TryDeleteDir(unpackedDir);
                    Directory.Move(tmpDir, unpackedDir);
                }
                catch (IOException)
                {
                    if (File.Exists(readyMarker) && File.Exists(unpackedExe))
                    {
                        TryDeleteDir(tmpDir);
                        return unpackedExe;
                    }
                    throw;
                }
                return unpackedExe;
            }
            catch
            {
                TryDeleteDir(tmpDir);
                if (File.Exists(readyMarker) && File.Exists(unpackedExe)) return unpackedExe;
                return null;
            }
        }
    }

    private static void ExtractEntry(ZipArchiveEntry entry, string destPath, byte[] buf, long totalBytes, ref long written, DelayedProgressPill pill)
    {
        using (var inStream = entry.Open())
        using (var outStream = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None, 256 * 1024))
        {
            int n;
            while ((n = inStream.Read(buf, 0, buf.Length)) > 0)
            {
                outStream.Write(buf, 0, n);
                long now = Interlocked.Add(ref written, n);
                if (totalBytes > 0)
                    pill.SetProgress((int)Math.Min(100, (now * 100L) / totalBytes));
            }
        }
    }

    private static string DetectCommonRootPrefix(ZipArchive archive)
    {
        // If SeqEditor.exe sits directly at root, keep paths as-is.
        foreach (var e in archive.Entries)
        {
            if (string.Equals(e.FullName, "SeqEditor.exe", StringComparison.OrdinalIgnoreCase))
                return string.Empty;
        }
        // If all entries sit inside one folder (e.g. "SeqEditor/SeqEditor.exe"), strip that top folder.
        foreach (var e in archive.Entries)
        {
            string norm = e.FullName.Replace('\\', '/');
            int slash = norm.IndexOf('/');
            if (slash > 0 && string.Equals(norm.Substring(slash + 1), "SeqEditor.exe", StringComparison.OrdinalIgnoreCase))
            {
                return norm.Substring(0, slash + 1).Replace('/', Path.DirectorySeparatorChar);
            }
        }
        return string.Empty;
    }

    private static string EnsureLocalPortableCopy(Candidate src, string localDir, string key)
    {
        try
        {
            string target = Path.Combine(localDir, key + ".exe");
            if (File.Exists(target))
            {
                var existing = new FileInfo(target);
                if (existing.Length == src.Size) return target;
            }

            string tmp = target + ".tmp." + Process.GetCurrentProcess().Id + "." + Environment.TickCount;
            string title = src.HasVersion ? ("Updating SeqEditor " + src.VersionString() + "...") : "Preparing SeqEditor...";
            using (var pill = new DelayedProgressPill(title))
            {
                try
                {
                    CopyDoubleBuffered(src.FullPath, tmp, src.Size, pct => pill.SetProgress(pct));
                    try
                    {
                        File.Move(tmp, target);
                    }
                    catch (IOException)
                    {
                        if (File.Exists(target) && new FileInfo(target).Length == src.Size)
                        {
                            TryDeleteFile(tmp);
                            return target;
                        }
                        throw;
                    }
                    return target;
                }
                catch
                {
                    TryDeleteFile(tmp);
                    if (File.Exists(target) && new FileInfo(target).Length == src.Size) return target;
                    return null;
                }
            }
        }
        catch
        {
            return null;
        }
    }

    // Overlaps SMB/network reads of chunk N+1 with local SSD writes of chunk N using two 4 MB buffers.
    private static void CopyDoubleBuffered(string srcPath, string dstPath, long totalBytes, Action<int> onPercent)
    {
        using (var input = new FileStream(srcPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, CopyBufferBytes, FileOptions.SequentialScan))
        using (var output = new FileStream(dstPath, FileMode.CreateNew, FileAccess.Write, FileShare.None, CopyBufferBytes, FileOptions.SequentialScan))
        {
            if (totalBytes > 0)
            {
                try { output.SetLength(totalBytes); } catch { /* best-effort pre-allocation */ }
            }

            byte[] bufA = new byte[CopyBufferBytes];
            byte[] bufB = new byte[CopyBufferBytes];
            byte[] activeRead = bufA;
            byte[] activeWrite = bufB;

            int bytesRead = input.Read(activeRead, 0, activeRead.Length);
            long totalWritten = 0;

            while (bytesRead > 0)
            {
                byte[] toWrite = activeRead;
                int writeCount = bytesRead;
                byte[] nextRead = activeWrite;

                int nextCount = 0;
                Exception readErr = null;
                var readDone = new ManualResetEventSlim(false);
                ThreadPool.QueueUserWorkItem(_ =>
                {
                    try { nextCount = input.Read(nextRead, 0, nextRead.Length); }
                    catch (Exception ex) { readErr = ex; }
                    finally { readDone.Set(); }
                });

                output.Write(toWrite, 0, writeCount);
                totalWritten += writeCount;
                if (totalBytes > 0 && onPercent != null)
                {
                    onPercent((int)Math.Min(100, (totalWritten * 100L) / totalBytes));
                }

                readDone.Wait();
                if (readErr != null) throw readErr;

                activeRead = nextRead;
                activeWrite = toWrite;
                bytesRead = nextCount;
            }

            if (output.Length != totalWritten) output.SetLength(totalWritten);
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

    private static void CleanupAfterLaunch(string localDir, string appsRoot, string keepAppKey, string keepPortableFileName)
    {
        try
        {
            foreach (string file in Directory.GetFiles(localDir, "SeqEditor*.exe"))
            {
                string name = Path.GetFileName(file);
                if (keepPortableFileName != null && string.Equals(name, keepPortableFileName, StringComparison.OrdinalIgnoreCase))
                    continue;
                TryDeleteFile(file);
            }
            // Remove stray aborted temp copies older than 5 minutes.
            DateTime cutoff = DateTime.UtcNow.AddMinutes(-5);
            foreach (string file in Directory.GetFiles(localDir, "*.tmp.*"))
            {
                try
                {
                    if (File.GetLastWriteTimeUtc(file) < cutoff) TryDeleteFile(file);
                }
                catch { }
            }
        }
        catch { }

        try
        {
            if (!Directory.Exists(appsRoot)) return;
            DateTime cutoff = DateTime.UtcNow.AddMinutes(-5);
            foreach (string dir in Directory.GetDirectories(appsRoot))
            {
                string name = Path.GetFileName(dir);
                if (string.Equals(name, keepAppKey, StringComparison.OrdinalIgnoreCase)) continue;
                bool isTemp = name.IndexOf(".tmp.", StringComparison.OrdinalIgnoreCase) >= 0
                    || name.IndexOf(".staging.", StringComparison.OrdinalIgnoreCase) >= 0;
                if (isTemp)
                {
                    try
                    {
                        if (Directory.GetLastWriteTimeUtc(dir) < cutoff) TryDeleteDir(dir);
                    }
                    catch { }
                }
                else
                {
                    TryDeleteDir(dir);
                }
            }
        }
        catch { }
    }

    private static string FindLatestLocalUnpackedExe(string appsRoot)
    {
        try
        {
            if (!Directory.Exists(appsRoot)) return null;
            string best = null;
            DateTime bestTime = DateTime.MinValue;
            foreach (string dir in Directory.GetDirectories(appsRoot))
            {
                string ready = Path.Combine(dir, ".ready");
                string exe = Path.Combine(dir, "SeqEditor.exe");
                if (!File.Exists(ready) || !File.Exists(exe)) continue;
                DateTime t = File.GetLastWriteTimeUtc(ready);
                if (t > bestTime)
                {
                    bestTime = t;
                    best = exe;
                }
            }
            return best;
        }
        catch
        {
            return null;
        }
    }

    private static string FindLatestLocalPortableCopy(string localDir)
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

    private static void TryDeleteFile(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch
        {
            // Ignore locked files (e.g. an older instance still running).
        }
    }

    private static void TryDeleteDir(string path)
    {
        try
        {
            if (Directory.Exists(path)) Directory.Delete(path, true);
        }
        catch
        {
            // Ignore locked folders (e.g. an older instance still running).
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

    // Minimal frameless dark progress indicator shown ONLY if a first-run copy/extract takes > 350 ms.
    // Never creates a window on warm cache hits or fast launches.
    private sealed class DelayedProgressPill : IDisposable
    {
        private readonly string _title;
        private readonly bool _quiet;
        private readonly ManualResetEventSlim _cancel = new ManualResetEventSlim(false);
        private volatile int _percent;
        private Form _form;
        private Thread _uiThread;

        public DelayedProgressPill(string title)
        {
            _title = title;
            _quiet = string.Equals(Environment.GetEnvironmentVariable("SEQEDITOR_LAUNCHER_QUIET"), "1", StringComparison.Ordinal);
            if (_quiet) return;

            _uiThread = new Thread(RunUi) { IsBackground = true };
            _uiThread.SetApartmentState(ApartmentState.STA);
            _uiThread.Start();
        }

        public void SetProgress(int percent)
        {
            _percent = Math.Max(0, Math.Min(100, percent));
        }

        private void RunUi()
        {
            if (_cancel.Wait(ProgressDelayMs)) return;
            try
            {
                Application.EnableVisualStyles();
                var form = new Form
                {
                    FormBorderStyle = FormBorderStyle.None,
                    StartPosition = FormStartPosition.CenterScreen,
                    Size = new Size(320, 66),
                    BackColor = Color.FromArgb(24, 28, 32),
                    ShowInTaskbar = false,
                    TopMost = false
                };

                try { form.Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch { }

                var label = new Label
                {
                    Text = _title,
                    ForeColor = Color.FromArgb(228, 234, 240),
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Regular),
                    AutoSize = false,
                    Location = new Point(16, 13),
                    Size = new Size(288, 20)
                };
                form.Controls.Add(label);

                var track = new Panel
                {
                    BackColor = Color.FromArgb(46, 54, 64),
                    Location = new Point(16, 40),
                    Size = new Size(288, 8)
                };
                var fill = new Panel
                {
                    BackColor = Color.FromArgb(72, 148, 224),
                    Location = new Point(0, 0),
                    Size = new Size(0, 8)
                };
                track.Controls.Add(fill);
                form.Controls.Add(track);

                form.Paint += (s, e) =>
                {
                    using (var pen = new Pen(Color.FromArgb(62, 72, 84), 1))
                    {
                        e.Graphics.DrawRectangle(pen, 0, 0, form.Width - 1, form.Height - 1);
                    }
                };

                var timer = new System.Windows.Forms.Timer { Interval = 50 };
                timer.Tick += (s, e) =>
                {
                    if (_cancel.IsSet)
                    {
                        timer.Stop();
                        form.Close();
                        return;
                    }
                    int p = _percent;
                    fill.Width = (int)Math.Round(track.Width * (p / 100.0));
                    if (p > 0) label.Text = _title + " " + p + "%";
                };
                timer.Start();

                _form = form;
                Application.Run(form);
                timer.Dispose();
            }
            catch
            {
                // Non-fatal: launcher works identically without the visual indicator.
            }
        }

        public void Dispose()
        {
            _cancel.Set();
            try
            {
                var f = _form;
                if (f != null && f.IsHandleCreated && !f.IsDisposed)
                {
                    f.BeginInvoke((Action)(() => { try { f.Close(); } catch { } }));
                }
            }
            catch { }
            try
            {
                if (_uiThread != null && _uiThread.IsAlive) _uiThread.Join(300);
            }
            catch { }
            _cancel.Dispose();
        }
    }
}
