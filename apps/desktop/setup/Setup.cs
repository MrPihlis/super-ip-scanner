// Super IP Scanner — Windows setup & uninstaller (one source, compiled twice by scripts/build-win.cjs).
// Uses only what ships with Windows 10/11 (.NET Framework 4.x + WPF), so it starts instantly and adds no runtime.
// The setup build embeds the app as "payload.zip"; the copy without a payload acts as the uninstaller.
// Per-user install (%LOCALAPPDATA%\Programs) → no administrator prompt, nothing machine-wide is touched.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Shapes;
using System.Windows.Shell;
using Microsoft.Win32;
using Path = System.Windows.Shapes.Path;

namespace SuperIPScanner.Setup
{
    static class Product
    {
        public const string Name = "Super IP Scanner";
        public const string ExeName = "Super IP Scanner.exe";
        public const string UninstallerName = "Uninstall Super IP Scanner.exe";
        public const string AppUserModelId = "com.superipscanner.desktop";
        public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SuperIPScanner";

        public static string InstallDir
        {
            get { return System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name); }
        }
        public static string PortableRoot
        {
            get { return System.IO.Path.Combine(System.IO.Path.GetTempPath(), "SuperIPScanner"); }
        }
        public static string PortableDir
        {
            get { return System.IO.Path.Combine(PortableRoot, BuildInfo.Version); }
        }
        public static string StartMenuLink
        {
            get { return System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk"); }
        }
        public static string DesktopLink
        {
            get { return System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Name + ".lnk"); }
        }
    }

    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            // An installed uninstaller cannot delete its own folder: run a temporary copy instead.
            if (SetupWindow.IsUninstaller && !args.Contains("--from-temp"))
            {
                try
                {
                    string self = Assembly.GetExecutingAssembly().Location;
                    string tmp = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "sip-uninstall-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".exe");
                    File.Copy(self, tmp, true);
                    Process.Start(new ProcessStartInfo(tmp, "--from-temp --dir \"" + System.IO.Path.GetDirectoryName(self) + "\"") { UseShellExecute = false });
                    return 0;
                }
                catch { /* fall back to uninstalling in place */ }
            }
            bool created;
            using (var mutex = new Mutex(true, "SuperIPScanner.Setup", out created))
            {
                if (!created) return 0; // another setup/uninstaller window is already open
                var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
                app.DispatcherUnhandledException += (s, e) =>
                {
                    MessageBox.Show(e.Exception.Message, Product.Name, MessageBoxButton.OK, MessageBoxImage.Error);
                    e.Handled = true;
                    app.Shutdown(1);
                };
                return app.Run(new SetupWindow(args));
            }
        }
    }

    enum Page { Lang, Mode, Options, Progress, Done, Error, Uninstall, UninstallProgress, UninstallDone }

    sealed class SetupWindow : Window
    {
        readonly bool uninstaller;
        readonly string uninstallDir;
        readonly FrameworkElement root;
        string lang = "en";
        Page page;
        bool busy;
        bool portable;
        string launchExe;

        public static bool IsUninstaller
        {
            get { using (var p = Payload()) return p == null; }
        }

        public SetupWindow(string[] args)
        {
            uninstaller = IsUninstaller;
            uninstallDir = ArgValue(args, "--dir") ?? AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            lang = ArgValue(args, "--lang") ?? (uninstaller ? SavedLanguage() : null) ?? DetectLanguage();
            if (!L.Has(lang)) lang = "en";

            Width = 980;
            Height = 630;
            ResizeMode = ResizeMode.CanMinimize;
            WindowStyle = WindowStyle.None;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            Background = new SolidColorBrush(Color.FromRgb(6, 10, 20));
            UseLayoutRounding = true;
            WindowChrome.SetWindowChrome(this, new WindowChrome
            {
                CaptionHeight = 76,
                ResizeBorderThickness = new Thickness(0),
                GlassFrameThickness = new Thickness(0, 0, 0, 1), // keeps the native DWM shadow
                CornerRadius = new CornerRadius(0),
                UseAeroCaptionButtons = false,
            });

            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("Ui.xaml"))
                root = (FrameworkElement)XamlReader.Load(s);
            root.Opacity = 0;
            Content = root;

            BuildChrome();
            BuildLanguageTiles();
            Get<ContentControl>("PrevSystem").Content = ThemePreview(null);
            Get<ContentControl>("PrevDark").Content = ThemePreview(true);
            Get<ContentControl>("PrevLight").Content = ThemePreview(false);
            Get<TextBlock>("InstallPath").Text = Product.InstallDir;
            Get<TextBlock>("PortablePath").Text = Product.PortableDir;

            Get<Button>("BtnNext").Click += (s, e) => Next();
            Get<Button>("BtnBack").Click += (s, e) => Back();
            Get<Button>("BtnMin").Click += (s, e) => WindowState = WindowState.Minimized;
            Get<Button>("BtnClose").Click += (s, e) => Close();
            Closing += (s, e) => { if (busy) e.Cancel = true; };
            SourceInitialized += (s, e) => Native.StyleWindow(new WindowInteropHelper(this).Handle);
            Loaded += (s, e) => Intro();

            ApplyLanguage();
            if (!Environment.Is64BitOperatingSystem || Environment.OSVersion.Version.Major < 10)
                ShowError(L.T(lang, "err.os"), false);
            else
                Show(uninstaller ? Page.Uninstall : Page.Lang, false);
        }

        // ------------------------------------------------------------------ helpers

        T Get<T>(string name) where T : class { return (T)root.FindName(name); }

        static string ArgValue(string[] args, string name)
        {
            int i = Array.IndexOf(args, name);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        /// The app zip is appended to the end of the setup exe, followed by "SIPPAYLD" + offset + length.
        /// Reading it from disk keeps the setup's memory use small (the loader never maps it).
        static Stream Payload()
        {
            string self = Assembly.GetExecutingAssembly().Location;
            var fs = new FileStream(self, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16);
            try
            {
                // Search the tail (a code-signing certificate may follow the trailer).
                int tail = (int)Math.Min(fs.Length, 256 * 1024);
                var buf = new byte[tail];
                fs.Seek(-tail, SeekOrigin.End);
                int read = 0;
                while (read < tail) { int n = fs.Read(buf, read, tail - read); if (n <= 0) break; read += n; }
                byte[] magic = Encoding.ASCII.GetBytes("SIPPAYLD");
                for (int i = tail - 24; i >= 0; i--)
                {
                    bool hit = true;
                    for (int j = 0; j < 8 && hit; j++) hit = buf[i + j] == magic[j];
                    if (!hit) continue;
                    long offset = BitConverter.ToInt64(buf, i + 8), length = BitConverter.ToInt64(buf, i + 16);
                    if (offset <= 0 || length <= 0 || offset + length > fs.Length) break;
                    return new SubStream(fs, offset, length);
                }
            }
            catch { }
            fs.Dispose();
            return null;
        }

        static string DetectLanguage()
        {
            string n = CultureInfo.CurrentUICulture.Name;
            if (n.Equals("pt-BR", StringComparison.OrdinalIgnoreCase)) return "pt-BR";
            string two = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
            return L.Has(two) ? two : "en";
        }

        static string SavedLanguage()
        {
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(Product.UninstallKey))
                    return k == null ? null : k.GetValue("SipLanguage") as string;
            }
            catch { return null; }
        }

        static Brush Hex(string hex) { return (Brush)new BrushConverter().ConvertFromString(hex); }
        Brush Res(string key) { return (Brush)root.FindResource(key); }

        static Color Hsl(double h, double s, double l, byte a = 255)
        {
            h = ((h % 360) + 360) % 360 / 360.0;
            Func<double, double, double, double> f = (p, q, t) =>
            {
                if (t < 0) t += 1; if (t > 1) t -= 1;
                if (t < 1 / 6.0) return p + (q - p) * 6 * t;
                if (t < 1 / 2.0) return q;
                if (t < 2 / 3.0) return p + (q - p) * (2 / 3.0 - t) * 6;
                return p;
            };
            double q2 = l < 0.5 ? l * (1 + s) : l + s - l * s, p2 = 2 * l - q2;
            return Color.FromArgb(a, (byte)(f(p2, q2, h + 1 / 3.0) * 255), (byte)(f(p2, q2, h) * 255), (byte)(f(p2, q2, h - 1 / 3.0) * 255));
        }

        static void Animate(Animatable target, DependencyProperty prop, double to, double ms, IEasingFunction ease = null, double? from = null)
        {
            var a = new DoubleAnimation { To = to, Duration = TimeSpan.FromMilliseconds(ms), EasingFunction = ease ?? new CubicEase { EasingMode = EasingMode.EaseOut } };
            if (from.HasValue) a.From = from.Value;
            target.BeginAnimation(prop, a);
        }
        static void Animate(UIElement target, DependencyProperty prop, double to, double ms, IEasingFunction ease = null, double? from = null)
        {
            var a = new DoubleAnimation { To = to, Duration = TimeSpan.FromMilliseconds(ms), EasingFunction = ease ?? new CubicEase { EasingMode = EasingMode.EaseOut } };
            if (from.HasValue) a.From = from.Value;
            target.BeginAnimation(prop, a);
        }

        // ------------------------------------------------------------------ visuals

        /// The sonar mark (same geometry as the app icon). Optionally with a rotating sweep and sonar pings.
        FrameworkElement Logo(bool animated, bool pings)
        {
            var c = new Canvas { Width = 64, Height = 64 };
            var bg = new RadialGradientBrush(Color.FromRgb(0x13, 0x20, 0x40), Color.FromRgb(0x04, 0x07, 0x0E)) { Center = new Point(0.3, 0.2), GradientOrigin = new Point(0.3, 0.2), RadiusX = 1, RadiusY = 1 };
            c.Children.Add(new Rectangle { Width = 64, Height = 64, RadiusX = 14, RadiusY = 14, Fill = bg, Stroke = Hex("#3822E3FF"), StrokeThickness = 1.2 });
            c.Children.Add(new Path
            {
                Data = Geometry.Parse("M32,7 L53.6,19.5 L53.6,44.5 L32,57 L10.4,44.5 L10.4,19.5 Z"),
                Stroke = Res("Grad"), StrokeThickness = 3.2, StrokeLineJoin = PenLineJoin.Round, Fill = Hex("#1022E3FF"),
            });
            var sweep = new Path { Data = Geometry.Parse("M32,32 L32,15 A17,17 0 0 1 46.7,23.5 Z"), Fill = Res("Grad"), Opacity = 0.62 };
            var rot = new RotateTransform(0, 32, 32);
            sweep.RenderTransform = rot;
            c.Children.Add(sweep);
            var ring = new Ellipse { Width = 20, Height = 20, Stroke = Res("Grad"), StrokeThickness = 2.2, Opacity = 0.75 };
            Canvas.SetLeft(ring, 22); Canvas.SetTop(ring, 22);
            c.Children.Add(ring);
            var core = new Ellipse { Width = 6.8, Height = 6.8, Fill = Hex("#2FF5A0"), Effect = new DropShadowEffect { Color = Color.FromRgb(0x2F, 0xF5, 0xA0), BlurRadius = 8, ShadowDepth = 0, Opacity = 0.9 } };
            Canvas.SetLeft(core, 28.6); Canvas.SetTop(core, 28.6);
            c.Children.Add(core);

            if (animated)
            {
                var spin = new DoubleAnimation(0, 360, TimeSpan.FromSeconds(2.6)) { RepeatBehavior = RepeatBehavior.Forever };
                Timeline.SetDesiredFrameRate(spin, 40);
                rot.BeginAnimation(RotateTransform.AngleProperty, spin);
            }
            var box = new Viewbox { Child = c, FlowDirection = FlowDirection.LeftToRight };
            if (!pings) return box;

            // Expanding sonar rings behind the mark.
            var g = new Grid();
            for (int i = 0; i < 3; i++)
            {
                var e = new Ellipse { Stroke = Res("Grad"), StrokeThickness = 1.5, Opacity = 0, RenderTransformOrigin = new Point(0.5, 0.5) };
                var st = new ScaleTransform(0.55, 0.55);
                e.RenderTransform = st;
                var begin = TimeSpan.FromSeconds(i * 0.9);
                var grow = new DoubleAnimation(0.55, 1.35, TimeSpan.FromSeconds(2.7)) { BeginTime = begin, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new QuadraticEase { EasingMode = EasingMode.EaseOut } };
                var fade = new DoubleAnimationUsingKeyFrames { BeginTime = begin, RepeatBehavior = RepeatBehavior.Forever, Duration = TimeSpan.FromSeconds(2.7) };
                fade.KeyFrames.Add(new LinearDoubleKeyFrame(0.55, KeyTime.FromTimeSpan(TimeSpan.FromSeconds(0.15))));
                fade.KeyFrames.Add(new LinearDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.FromSeconds(2.7))));
                Timeline.SetDesiredFrameRate(grow, 40);
                Timeline.SetDesiredFrameRate(fade, 40);
                st.BeginAnimation(ScaleTransform.ScaleXProperty, grow);
                st.BeginAnimation(ScaleTransform.ScaleYProperty, grow);
                e.BeginAnimation(OpacityProperty, fade);
                g.Children.Add(e);
            }
            box.Margin = new Thickness(38);
            g.Children.Add(box);
            return g;
        }

        FrameworkElement ThemePreview(bool? dark)
        {
            Func<bool, FrameworkElement> mock = d =>
            {
                var bg = d ? "#0A0F1C" : "#F3F6FB"; var bar = d ? "#141D33" : "#FFFFFF"; var line = d ? "#22304F" : "#DCE3EF";
                var g = new Grid { Width = 92, Height = 60, Background = Hex(bg) };
                var top = new Border { Height = 12, VerticalAlignment = VerticalAlignment.Top, Background = Hex(bar) };
                g.Children.Add(top);
                g.Children.Add(new Ellipse { Width = 6, Height = 6, Fill = Res("Grad"), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(6, 3, 0, 0) });
                for (int i = 0; i < 3; i++)
                    g.Children.Add(new Border { Height = 5, CornerRadius = new CornerRadius(2.5), Background = Hex(i == 0 ? "#22E3FF" : line), Opacity = i == 0 ? 0.85 : 1, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, Width = i == 0 ? 46 : 70 - i * 12, Margin = new Thickness(8, 20 + i * 11, 0, 0) });
                g.Children.Add(new Ellipse { Width = 7, Height = 7, Fill = Hex(d ? "#2FF5A0" : "#0B9467"), HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(0, 0, 8, 7) });
                return g;
            };
            FrameworkElement content;
            if (dark.HasValue) content = mock(dark.Value);
            else
            {
                var g = new Grid { Width = 92, Height = 60 };
                g.Children.Add(mock(false));
                var d = mock(true);
                d.Clip = new PathGeometry(new[] { new PathFigure(new Point(0, 0), new PathSegment[] { new LineSegment(new Point(56, 0), true), new LineSegment(new Point(36, 60), true), new LineSegment(new Point(0, 60), true) }, true) });
                g.Children.Add(d);
                content = g;
            }
            return new Border
            {
                CornerRadius = new CornerRadius(9), BorderBrush = Hex("#2A3A5E"), BorderThickness = new Thickness(1), FlowDirection = FlowDirection.LeftToRight,
                Child = new Border { CornerRadius = new CornerRadius(8), ClipToBounds = true, Child = content },
                Clip = new RectangleGeometry(new Rect(0, 0, 94, 62), 9, 9),
            };
        }

        void BuildChrome()
        {
            Get<ContentControl>("HeaderLogo").Content = Logo(true, false);
            Get<ContentControl>("ProgressHero").Content = Logo(true, true);
            Get<ContentControl>("UninstallHero").Content = Logo(true, false);
            // Fake letter-spacing for the tagline (WPF has no tracking): hair spaces between letters.
            Get<TextBlock>("Tagline").Text = string.Join(" ", "NETWORK INTELLIGENCE SUITE".Select(ch => ch == ' ' ? " " : ch.ToString()).ToArray());

            // Slow aurora drift; low frame rate keeps the GPU/CPU cost negligible.
            int k = 0;
            foreach (var name in new[] { "Blob1", "Blob2" })
            {
                var t = (TranslateTransform)Get<Ellipse>(name).RenderTransform;
                var ax = new DoubleAnimation(0, k == 0 ? 90 : -80, TimeSpan.FromSeconds(13 + k * 4)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase() };
                var ay = new DoubleAnimation(0, k == 0 ? 60 : -50, TimeSpan.FromSeconds(17 + k * 3)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase() };
                Timeline.SetDesiredFrameRate(ax, 24);
                Timeline.SetDesiredFrameRate(ay, 24);
                t.BeginAnimation(TranslateTransform.XProperty, ax);
                t.BeginAnimation(TranslateTransform.YProperty, ay);
                k++;
            }
        }

        void BuildLanguageTiles()
        {
            var grid = Get<UniformGrid>("LangGrid");
            foreach (var l in L.Languages)
            {
                var glyph = new TextBlock { Text = l.Glyph, FontWeight = FontWeights.Bold, FontSize = 14, Foreground = new SolidColorBrush(Hsl(l.Hue, 0.95, 0.78)), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
                var tick = new Path { Data = Geometry.Parse("M10,18.5 L15.5,24 L26,13"), Stroke = Hex("#03101A"), StrokeThickness = 2.6, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round, FlowDirection = FlowDirection.LeftToRight, Visibility = Visibility.Collapsed };
                var badgeBg = new SolidColorBrush(Hsl(l.Hue, 0.85, 0.55, 46));
                var badgeLine = new SolidColorBrush(Hsl(l.Hue, 0.9, 0.62, 110));
                var badgeContent = new Grid();
                badgeContent.Children.Add(glyph);
                badgeContent.Children.Add(tick);
                var badge = new Border { Width = 36, Height = 36, CornerRadius = new CornerRadius(11), Background = badgeBg, BorderBrush = badgeLine, BorderThickness = new Thickness(1), Child = badgeContent };
                var text = new StackPanel { Margin = new Thickness(11, 0, 2, 0), VerticalAlignment = VerticalAlignment.Center };
                text.Children.Add(new TextBlock { Text = l.Native, FontSize = 14, FontWeight = FontWeights.SemiBold, TextTrimming = TextTrimming.CharacterEllipsis });
                text.Children.Add(new TextBlock { Text = l.English, FontSize = 11.5, Foreground = Hex("#7E8CA8"), TextTrimming = TextTrimming.CharacterEllipsis, Margin = new Thickness(0, 1, 0, 0) });
                var row = new DockPanel { FlowDirection = l.Rtl ? FlowDirection.RightToLeft : FlowDirection.LeftToRight };
                DockPanel.SetDock(badge, Dock.Left);
                row.Children.Add(badge);
                row.Children.Add(text);
                var tile = new RadioButton { GroupName = "lang", Style = (Style)root.FindResource("Tile"), Margin = new Thickness(5), Height = 64, Content = row, Tag = l.Code, IsChecked = l.Code == lang };
                System.Windows.Automation.AutomationProperties.SetAutomationId(tile, "Lang_" + l.Code.Replace("-", "_"));
                string code = l.Code;
                Action<bool> mark = on =>
                {
                    badge.Background = on ? Res("Grad") : badgeBg;
                    badge.BorderBrush = on ? Brushes.Transparent : badgeLine;
                    glyph.Visibility = on ? Visibility.Collapsed : Visibility.Visible;
                    tick.Visibility = on ? Visibility.Visible : Visibility.Collapsed;
                };
                mark(tile.IsChecked == true);
                tile.Loaded += (s, e) =>
                {
                    var c = tile.Template.FindName("Check", tile) as FrameworkElement;
                    if (c != null) c.Visibility = Visibility.Collapsed;
                };
                tile.Unchecked += (s, e) => mark(false);
                tile.Checked += (s, e) => { mark(true); lang = code; ApplyLanguage(); };
                tile.MouseDoubleClick += (s, e) => Next();
                grid.Children.Add(tile);
            }
        }

        // ------------------------------------------------------------------ language

        void ApplyLanguage()
        {
            root.FlowDirection = L.IsRtl(lang) ? FlowDirection.RightToLeft : FlowDirection.LeftToRight;
            Get<FrameworkElement>("NextArrow").Visibility = Visibility.Visible;
            Title = L.T(lang, uninstaller ? "win.uninstall" : "win.setup");
            Language = XmlLanguage.GetLanguage(L.Culture(lang));
            foreach (var tb in Descendants(root).OfType<TextBlock>())
            {
                var tag = tb.Tag as string;
                if (tag != null && tag.StartsWith("t:")) tb.Text = L.T(lang, tag.Substring(2));
            }
            Get<TextBlock>("VersionText").Text = L.T(lang, "footer.version").Replace("{v}", BuildInfo.Version);
            Get<Button>("BtnMin").ToolTip = L.T(lang, "win.minimize");
            Get<Button>("BtnClose").ToolTip = L.T(lang, "win.close");
            BuildStepper();
            UpdateButtons();
        }

        static IEnumerable<DependencyObject> Descendants(DependencyObject d)
        {
            foreach (var child in LogicalTreeHelper.GetChildren(d).OfType<DependencyObject>())
            {
                yield return child;
                foreach (var x in Descendants(child)) yield return x;
            }
        }

        void BuildStepper()
        {
            var sp = Get<StackPanel>("Stepper");
            sp.Children.Clear();
            sp.Visibility = uninstaller ? Visibility.Collapsed : Visibility.Visible;
            if (uninstaller) return;
            string[] keys = { "step.lang", "step.mode", "step.options", "step.finish" };
            int current = page == Page.Lang ? 0 : page == Page.Mode ? 1 : page == Page.Options ? 2 : 3;
            if (page == Page.Done) current = 4;
            for (int i = 0; i < keys.Length; i++)
            {
                bool done = i < current, active = i == current;
                if (i > 0) sp.Children.Add(new Border { Width = 18, Height = 1.5, Margin = new Thickness(8, 0, 8, 0), Background = Hex(done ? "#4022E3FF" : "#1F2B45"), VerticalAlignment = VerticalAlignment.Center });
                var dot = new Border
                {
                    Width = 22, Height = 22, CornerRadius = new CornerRadius(11),
                    Background = active ? Res("Grad") : done ? Hex("#1A2FF5A0") : Brushes.Transparent,
                    BorderBrush = active ? Brushes.Transparent : Hex(done ? "#552FF5A0" : "#2A3A5E"), BorderThickness = new Thickness(1),
                };
                if (done)
                    dot.Child = new Path { Data = Geometry.Parse("M6,11 L9.4,14.2 L16,7.6"), Stroke = Hex("#2FF5A0"), StrokeThickness = 1.8, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round, FlowDirection = FlowDirection.LeftToRight };
                else
                    dot.Child = new TextBlock { Text = (i + 1).ToString(), FontSize = 11, FontWeight = FontWeights.Bold, Foreground = active ? Hex("#03101A") : Hex("#6F7E9C"), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
                var item = new StackPanel { Orientation = Orientation.Horizontal, FlowDirection = L.IsRtl(lang) ? FlowDirection.RightToLeft : FlowDirection.LeftToRight };
                item.Children.Add(dot);
                item.Children.Add(new TextBlock { Text = L.T(lang, keys[i]), FontSize = 12, Margin = new Thickness(7, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center, FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal, Foreground = active ? Hex("#EAF1FF") : done ? Hex("#9AA9C6") : Hex("#5F6D89") });
                sp.Children.Add(item);
            }
        }

        // ------------------------------------------------------------------ navigation

        void Intro()
        {
            var t = new ScaleTransform(0.97, 0.97);
            root.RenderTransformOrigin = new Point(0.5, 0.5);
            root.RenderTransform = t;
            Animate(root, OpacityProperty, 1, 420, null, 0);
            Animate(t, ScaleTransform.ScaleXProperty, 1, 520, new QuinticEase { EasingMode = EasingMode.EaseOut });
            Animate(t, ScaleTransform.ScaleYProperty, 1, 520, new QuinticEase { EasingMode = EasingMode.EaseOut });
        }

        static string PageName(Page p)
        {
            switch (p)
            {
                case Page.Lang: return "PageLang";
                case Page.Mode: return "PageMode";
                case Page.Options: return "PageOptions";
                case Page.Progress: case Page.UninstallProgress: return "PageProgress";
                case Page.Done: case Page.UninstallDone: return "PageDone";
                case Page.Error: return "PageError";
                default: return "PageUninstall";
            }
        }

        void Show(Page p, bool forward = true)
        {
            var oldEl = Get<FrameworkElement>(PageName(page));
            var newEl = Get<FrameworkElement>(PageName(p));
            page = p;
            if (oldEl != newEl) oldEl.Visibility = Visibility.Collapsed;
            newEl.Visibility = Visibility.Visible;
            var tt = new TranslateTransform();
            newEl.RenderTransform = tt;
            double dir = (forward ? 1 : -1) * (L.IsRtl(lang) ? -1 : 1);
            Animate(newEl, OpacityProperty, 1, 340, null, 0);
            Animate(tt, TranslateTransform.XProperty, 0, 460, new QuinticEase { EasingMode = EasingMode.EaseOut }, 34 * dir);
            if (p == Page.Options)
            {
                Get<FrameworkElement>("ShortcutCard").Visibility = portable ? Visibility.Collapsed : Visibility.Visible;
                Get<FrameworkElement>("PortableCard").Visibility = portable ? Visibility.Visible : Visibility.Collapsed;
            }
            BuildStepper();
            UpdateButtons();
            var next = Get<Button>("BtnNext");
            if (next.IsVisible) next.Focus();
        }

        void UpdateButtons()
        {
            var next = Get<Button>("BtnNext");
            var back = Get<Button>("BtnBack");
            var nextText = Get<TextBlock>("NextText");
            var arrow = Get<FrameworkElement>("NextArrow");
            string n = "btn.next", b = "btn.back";
            bool showNext = true, showBack = true, showArrow = true;
            next.Style = (Style)root.FindResource("Primary");
            switch (page)
            {
                case Page.Lang: showBack = false; break;
                case Page.Options: n = portable ? "btn.start" : "btn.install"; showArrow = portable; break;
                case Page.Progress: case Page.UninstallProgress: showNext = showBack = false; break;
                case Page.Done: n = "btn.launch"; b = "btn.close"; showArrow = false; break;
                case Page.Error: n = "btn.retry"; b = "btn.close"; showArrow = false; showNext = !osError; break;
                case Page.Uninstall: n = "un.button"; b = "btn.cancel"; showArrow = false; next.Style = (Style)root.FindResource("Danger"); break;
                case Page.UninstallDone: n = "btn.close"; showBack = false; showArrow = false; break;
            }
            nextText.Text = L.T(lang, n);
            Get<TextBlock>("BackText").Text = L.T(lang, b);
            next.Visibility = showNext ? Visibility.Visible : Visibility.Collapsed;
            back.Visibility = showBack ? Visibility.Visible : Visibility.Collapsed;
            arrow.Visibility = showArrow ? Visibility.Visible : Visibility.Collapsed;
            Get<Button>("BtnClose").IsEnabled = !busy;
        }

        void Next()
        {
            switch (page)
            {
                case Page.Lang: Show(Page.Mode); break;
                case Page.Mode: portable = Get<RadioButton>("ModePortable").IsChecked == true; Show(Page.Options); break;
                case Page.Options: Run(); break;
                case Page.Done: Launch(launchExe, null); CloseSoon(); break;
                case Page.Error: Show(Page.Options, false); break;
                case Page.Uninstall: RunUninstall(); break;
                case Page.UninstallDone: Close(); break;
            }
        }

        void Back()
        {
            switch (page)
            {
                case Page.Mode: Show(Page.Lang, false); break;
                case Page.Options: Show(Page.Mode, false); break;
                default: Close(); break;
            }
        }

        bool osError;
        void ShowError(string message, bool retry)
        {
            osError = !retry;
            busy = false;
            Get<TextBlock>("ErrorText").Text = message;
            Show(Page.Error, false);
        }

        void CloseSoon()
        {
            var a = new DoubleAnimation(0, TimeSpan.FromMilliseconds(260));
            a.Completed += (s, e) => Close();
            root.BeginAnimation(OpacityProperty, a);
        }

        // ------------------------------------------------------------------ progress

        DateTime lastTick;
        void Progress(double fraction, string statusKey)
        {
            var now = DateTime.UtcNow;
            if (fraction < 1 && (now - lastTick).TotalMilliseconds < 40) return;
            lastTick = now;
            Dispatcher.BeginInvoke(new Action(() =>
            {
                if (statusKey != null) Get<TextBlock>("ProgressStatus").Text = L.T(lang, statusKey);
                var fill = Get<Border>("ProgressFill");
                double w = 440 * Math.Max(0, Math.Min(1, fraction));
                var a = new DoubleAnimation(w, TimeSpan.FromMilliseconds(160));
                fill.BeginAnimation(WidthProperty, a);
                Get<TextBlock>("ProgressPct").Text = ((int)Math.Round(fraction * 100)).ToString(CultureInfo.InvariantCulture) + " %";
            }));
        }

        void ResetProgress(string titleKey)
        {
            Get<TextBlock>("ProgressTitle").Text = L.T(lang, titleKey);
            var fill = Get<Border>("ProgressFill");
            fill.BeginAnimation(WidthProperty, null);
            fill.Width = 0;
            Get<TextBlock>("ProgressPct").Text = "0 %";
            Get<TextBlock>("ProgressStatus").Text = "";
        }

        // ------------------------------------------------------------------ install / run

        string Prefs(string id)
        {
            string theme = Get<RadioButton>("ThemeDark").IsChecked == true ? "dark" : Get<RadioButton>("ThemeLight").IsChecked == true ? "light" : "system";
            return "{\"id\":\"" + id + "\",\"lang\":\"" + lang + "\",\"theme\":\"" + theme + "\"}";
        }

        async void Run()
        {
            busy = true;
            bool startMenu = Get<CheckBox>("ChkStart").IsChecked == true;
            bool desktop = Get<CheckBox>("ChkDesktop").IsChecked == true;
            string prefs = Prefs(Guid.NewGuid().ToString("N"));
            ResetProgress(portable ? "prog.portable" : "prog.install");
            Show(Page.Progress);
            try
            {
                if (portable)
                {
                    string dir = Product.PortableDir;
                    await Task.Run(() =>
                    {
                        if (!File.Exists(System.IO.Path.Combine(dir, ".complete")))
                        {
                            Progress(0, "prog.closing");
                            CloseRunning(dir);
                            if (Directory.Exists(dir)) Directory.Delete(dir, true);
                            Extract(dir, f => Progress(f * 0.97, "prog.copying"));
                            File.WriteAllText(System.IO.Path.Combine(dir, ".complete"), BuildInfo.Version);
                        }
                        // Older unpacked versions are no longer needed.
                        foreach (var other in Directory.GetDirectories(Product.PortableRoot))
                            if (!string.Equals(other.TrimEnd('\\'), dir, StringComparison.OrdinalIgnoreCase))
                                try { Directory.Delete(other, true); } catch { }
                        Progress(1, "prog.starting");
                    });
                    await Task.Delay(350);
                    Launch(System.IO.Path.Combine(dir, Product.ExeName), "--sip-prefs=" + Convert.ToBase64String(Encoding.UTF8.GetBytes(prefs)));
                    busy = false;
                    await Task.Delay(500);
                    CloseSoon();
                    return;
                }

                string target = Product.InstallDir;
                await Task.Run(() =>
                {
                    Progress(0, "prog.closing");
                    CloseRunning(target);
                    if (Directory.Exists(target)) DeleteContents(target);
                    Extract(target, f => Progress(f * 0.92, "prog.copying"));
                    Progress(0.94, "prog.finishing");
                    File.WriteAllText(System.IO.Path.Combine(target, "resources", "setup-prefs.json"), prefs, new UTF8Encoding(false));
                    Register(target);
                });
                string exe = System.IO.Path.Combine(target, Product.ExeName);
                Shortcut(Product.StartMenuLink, exe, target, startMenu);
                Shortcut(Product.DesktopLink, exe, target, desktop);
                Native.NotifyShell();
                Progress(1, "prog.finishing");
                await Task.Delay(450);
                launchExe = exe;
                busy = false;
                Get<ContentControl>("DoneHero").Content = SuccessMark();
                Get<TextBlock>("DoneTitle").Text = L.T(lang, "done.title");
                Get<TextBlock>("DoneSub").Text = L.T(lang, "done.sub");
                var credit = Get<TextBlock>("DoneCredit");
                credit.Text = BuildInfo.Author;
                credit.Visibility = Visibility.Visible;
                Show(Page.Done);
            }
            catch (Exception ex)
            {
                ShowError(L.T(lang, "err.generic").Replace("{msg}", ex.Message), true);
            }
        }

        static void Extract(string dir, Action<double> report)
        {
            string full = System.IO.Path.GetFullPath(dir).TrimEnd('\\') + "\\";
            using (var s = Payload())
            using (var zip = new ZipArchive(s, ZipArchiveMode.Read))
            {
                long total = Math.Max(1, zip.Entries.Sum(e => e.Length)), done = 0;
                var buffer = new byte[1 << 20];
                foreach (var entry in zip.Entries)
                {
                    string path = System.IO.Path.GetFullPath(System.IO.Path.Combine(full, entry.FullName.Replace('/', '\\')));
                    if (!path.StartsWith(full, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("bad entry");
                    if (entry.FullName.EndsWith("/")) { Directory.CreateDirectory(path); continue; }
                    Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path));
                    using (var src = entry.Open())
                    using (var dst = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
                    {
                        int n;
                        while ((n = src.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            dst.Write(buffer, 0, n);
                            done += n;
                            report((double)done / total);
                        }
                    }
                }
            }
        }

        static void DeleteContents(string dir)
        {
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    foreach (var f in Directory.GetFiles(dir)) { File.SetAttributes(f, FileAttributes.Normal); File.Delete(f); }
                    foreach (var d in Directory.GetDirectories(dir)) Directory.Delete(d, true);
                    return;
                }
                catch (Exception)
                {
                    if (attempt >= 8) throw;
                    Thread.Sleep(400);
                }
            }
        }

        /// Asks running copies from `dir` to quit (like closing their window), then ends any leftovers.
        static void CloseRunning(string dir)
        {
            string prefix = System.IO.Path.GetFullPath(dir).TrimEnd('\\') + "\\";
            Func<Process[]> mine = () => Process.GetProcessesByName(System.IO.Path.GetFileNameWithoutExtension(Product.ExeName)).Where(p =>
            {
                try { return p.MainModule.FileName.StartsWith(prefix, StringComparison.OrdinalIgnoreCase); } catch { return false; }
            }).ToArray();
            var running = mine();
            if (running.Length == 0) return;
            foreach (var p in running) try { p.CloseMainWindow(); } catch { }
            for (int i = 0; i < 25 && mine().Length > 0; i++) Thread.Sleep(200);
            foreach (var p in mine()) try { p.Kill(); p.WaitForExit(3000); } catch { }
            Thread.Sleep(300);
        }

        void Register(string dir)
        {
            long bytes = new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length);
            using (var k = Registry.CurrentUser.CreateSubKey(Product.UninstallKey))
            {
                string exe = System.IO.Path.Combine(dir, Product.ExeName);
                k.SetValue("DisplayName", Product.Name);
                k.SetValue("DisplayVersion", BuildInfo.Version);
                k.SetValue("Publisher", BuildInfo.Author);
                k.SetValue("DisplayIcon", exe + ",0");
                k.SetValue("InstallLocation", dir);
                k.SetValue("UninstallString", "\"" + System.IO.Path.Combine(dir, Product.UninstallerName) + "\"");
                k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd", CultureInfo.InvariantCulture));
                k.SetValue("EstimatedSize", (int)(bytes / 1024), RegistryValueKind.DWord);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                k.SetValue("SipLanguage", lang);
            }
        }

        static void Shortcut(string link, string exe, string dir, bool wanted)
        {
            try { if (File.Exists(link)) File.Delete(link); } catch { }
            if (!wanted) return;
            Native.CreateShortcut(link, exe, dir, Product.Name, Product.AppUserModelId);
        }

        static void Launch(string exe, string args)
        {
            if (exe == null) return;
            Process.Start(new ProcessStartInfo(exe, args ?? "") { WorkingDirectory = System.IO.Path.GetDirectoryName(exe), UseShellExecute = false });
        }

        FrameworkElement SuccessMark()
        {
            var g = new Grid { Width = 128, Height = 128 };
            g.Children.Add(new Ellipse { Fill = Hex("#142FF5A0"), Stroke = Hex("#402FF5A0"), StrokeThickness = 1 });
            var ring = new Ellipse { Margin = new Thickness(10), Stroke = Res("Grad"), StrokeThickness = 3, Effect = new DropShadowEffect { Color = Color.FromRgb(0x22, 0xE3, 0xFF), BlurRadius = 22, ShadowDepth = 0, Opacity = 0.7 } };
            g.Children.Add(ring);
            var check = new Path
            {
                Data = Geometry.Parse("M42,66 L57,80 L88,49"), Stroke = Hex("#2FF5A0"), StrokeThickness = 6,
                StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round,
                StrokeDashArray = new DoubleCollection { 12, 12 }, StrokeDashOffset = 12, FlowDirection = FlowDirection.LeftToRight,
            };
            g.Children.Add(check);
            // Draw the check stroke in (dash length is in stroke-thickness units: path ≈ 65px / 6 ≈ 11).
            check.BeginAnimation(Shape.StrokeDashOffsetProperty, new DoubleAnimation(12, 0, TimeSpan.FromMilliseconds(520)) { BeginTime = TimeSpan.FromMilliseconds(180), EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
            var st = new ScaleTransform(0.6, 0.6, 64, 64);
            g.RenderTransform = st;
            var pop = new DoubleAnimation(0.6, 1, TimeSpan.FromMilliseconds(520)) { EasingFunction = new BackEase { EasingMode = EasingMode.EaseOut, Amplitude = 0.45 } };
            st.BeginAnimation(ScaleTransform.ScaleXProperty, pop);
            st.BeginAnimation(ScaleTransform.ScaleYProperty, pop);
            return g;
        }

        // ------------------------------------------------------------------ uninstall

        async void RunUninstall()
        {
            busy = true;
            ResetProgress("un.progress");
            Show(Page.UninstallProgress);
            string dir = uninstallDir;
            try
            {
                await Task.Run(() =>
                {
                    Progress(0.05, "prog.closing");
                    CloseRunning(dir);
                    CloseRunning(Product.PortableDir);
                    Progress(0.2, "un.removing");
                    string exe = System.IO.Path.Combine(dir, Product.ExeName);
                    foreach (var link in new[] { Product.StartMenuLink, Product.DesktopLink })
                        try { if (File.Exists(link)) File.Delete(link); } catch { }
                    try { Registry.CurrentUser.DeleteSubKeyTree(Product.UninstallKey, false); } catch { }
                    if (File.Exists(exe) || File.Exists(System.IO.Path.Combine(dir, "resources", "setup-prefs.json")))
                    {
                        var files = Directory.GetFiles(dir, "*", SearchOption.AllDirectories);
                        for (int i = 0; i < files.Length; i++)
                        {
                            for (int attempt = 0; ; attempt++)
                            {
                                try { File.SetAttributes(files[i], FileAttributes.Normal); File.Delete(files[i]); break; }
                                catch (Exception) { if (attempt >= 6) throw; Thread.Sleep(300); }
                            }
                            Progress(0.2 + 0.75 * (i + 1) / files.Length, "un.removing");
                        }
                        Directory.Delete(dir, true);
                    }
                    try { if (Directory.Exists(Product.PortableRoot)) Directory.Delete(Product.PortableRoot, true); } catch { }
                    Progress(1, "un.removing");
                });
                Native.NotifyShell();
                await Task.Delay(350);
                busy = false;
                Get<ContentControl>("DoneHero").Content = SuccessMark();
                Get<TextBlock>("DoneTitle").Text = L.T(lang, "un.doneTitle");
                Get<TextBlock>("DoneSub").Text = L.T(lang, "un.doneSub");
                Show(Page.UninstallDone);
            }
            catch (Exception ex)
            {
                ShowError(L.T(lang, "err.generic").Replace("{msg}", ex.Message), false);
            }
        }

        protected override void OnClosed(EventArgs e)
        {
            base.OnClosed(e);
            // The temporary uninstaller copy removes itself a moment after it exits.
            if (uninstaller && Environment.GetCommandLineArgs().Contains("--from-temp"))
            {
                string self = Assembly.GetExecutingAssembly().Location;
                try
                {
                    Process.Start(new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 3 > nul & del /f /q \"" + self + "\"")
                    { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden });
                }
                catch { }
            }
        }
    }

    /// Read-only, seekable window onto part of another stream (the payload inside the setup exe).
    sealed class SubStream : Stream
    {
        readonly Stream inner; readonly long start, length; long pos;
        public SubStream(Stream inner, long start, long length) { this.inner = inner; this.start = start; this.length = length; }
        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return length; } }
        public override long Position { get { return pos; } set { pos = value; } }
        public override int Read(byte[] buffer, int offset, int count)
        {
            long left = length - pos;
            if (left <= 0) return 0;
            if (count > left) count = (int)left;
            inner.Position = start + pos;
            int n = inner.Read(buffer, offset, count);
            pos += n;
            return n;
        }
        public override long Seek(long offset, SeekOrigin origin)
        {
            pos = origin == SeekOrigin.Begin ? offset : origin == SeekOrigin.Current ? pos + offset : length + offset;
            return pos;
        }
        public override void Flush() { }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
        protected override void Dispose(bool disposing) { if (disposing) inner.Dispose(); base.Dispose(disposing); }
    }

    // ---------------------------------------------------------------------- native interop

    static class Native
    {
        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        [DllImport("shell32.dll")]
        static extern void SHChangeNotify(int eventId, uint flags, IntPtr item1, IntPtr item2);

        public static void StyleWindow(IntPtr hwnd)
        {
            int dark = 1, round = 2; // DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWCP_ROUND (Windows 11; ignored on 10)
            try { DwmSetWindowAttribute(hwnd, 20, ref dark, 4); } catch { }
            try { DwmSetWindowAttribute(hwnd, 33, ref round, 4); } catch { }
        }

        public static void NotifyShell()
        {
            try { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); } catch { } // SHCNE_ASSOCCHANGED: refresh icons
        }

        [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
        class CShellLink { }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
        interface IShellLinkW
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cch, IntPtr pfd, uint fFlags);
            void GetIDList(out IntPtr ppidl);
            void SetIDList(IntPtr pidl);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cch);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cch);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cch);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
            void GetHotkey(out short pwHotkey);
            void SetHotkey(short wHotkey);
            void GetShowCmd(out int piShowCmd);
            void SetShowCmd(int iShowCmd);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cch, out int piIcon);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
            void Resolve(IntPtr hwnd, uint fFlags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
        }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
        interface IPropertyStore
        {
            void GetCount(out uint cProps);
            void GetAt(uint iProp, out PropertyKey pkey);
            void GetValue(ref PropertyKey key, IntPtr pv);
            void SetValue(ref PropertyKey key, ref PropVariant pv);
            void Commit();
        }

        [StructLayout(LayoutKind.Sequential, Pack = 4)]
        struct PropertyKey { public Guid fmtid; public uint pid; }

        [StructLayout(LayoutKind.Explicit, Size = 24)]
        struct PropVariant { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }

        /// .lnk with our icon and the app's AppUserModelID, so the taskbar groups the running window with the shortcut.
        public static void CreateShortcut(string link, string exe, string dir, string description, string appId)
        {
            var sl = (IShellLinkW)new CShellLink();
            sl.SetPath(exe);
            sl.SetWorkingDirectory(dir);
            sl.SetDescription(description);
            sl.SetIconLocation(exe, 0);
            var store = (IPropertyStore)sl;
            var key = new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
            var pv = new PropVariant { vt = 31 /* VT_LPWSTR */, p = Marshal.StringToCoTaskMemUni(appId) };
            try
            {
                store.SetValue(ref key, ref pv);
                store.Commit();
            }
            finally { Marshal.FreeCoTaskMem(pv.p); }
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(link));
            ((IPersistFile)sl).Save(link, true);
            Marshal.FinalReleaseComObject(sl);
        }
    }
}
