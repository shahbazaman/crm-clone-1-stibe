import "./globals.css";
import localFont from "next/font/local";
import { WORKSPACE_THEMES } from "@/lib/themes";

const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});
const jbMono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jb-mono",
  display: "swap",
});

export const metadata = {
  title: "Naume CRM",
  description: "Naume CRM workspace",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Naume CRM" },
};

const BOOTSTRAP_THEME_MAP = Object.fromEntries(
  WORKSPACE_THEMES.map((t) => [t.id, { light: t.light, dark: t.dark }])
);

const THEME_BOOTSTRAP_SCRIPT = `(() => {
  try {
    var m = ${JSON.stringify(BOOTSTRAP_THEME_MAP)};
    var id = localStorage.getItem("naume_theme") || "naume";
    if (!m[id]) id = "naume";
    var mode = localStorage.getItem("theme") === "dark" ? "dark" : "light";
    var r = document.documentElement;
    r.dataset.theme = id;
    r.classList.toggle("dark", mode === "dark");
    r.style.colorScheme = mode;
    var tk = m[id][mode];
    var map = {
      "--background": tk.background, "--foreground": tk.foreground, "--card": tk.card,
      "--muted": tk.muted, "--border": tk.border, "--subtle": tk.subtle,
      "--primary": tk.primary, "--primary-fg": tk.primaryFg,
      "--brand": tk.brand, "--brand-2": tk.brand2, "--brand-fg": tk.brandFg, "--brand-cream": tk.brandCream,
      "--hover-bg": tk.hoverBg, "--active-bg": tk.activeBg, "--focus-ring": tk.focusRing,
      "--success": tk.success, "--warning": tk.warning, "--error": tk.error
    };
    for (var k in map) r.style.setProperty(k, map[k]);
    for (var i = 0; i < tk.chart.length; i++) r.style.setProperty("--chart-" + (i + 1), tk.chart[i]);
  } catch (e) {}
})();`;

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${jbMono.variable}`}>
      <head>
        <meta name="theme-color" content="#7B392D" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icon.png" />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
