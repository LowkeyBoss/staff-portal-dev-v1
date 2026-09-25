import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./globals.css";
import { AppProviders } from "@/providers/app-providers";
import { APP_CONFIG } from "@/config/app.config";

const inter = localFont({
  src: "../assets/fonts/Inter-Variable.woff2",
  variable: "--font-inter",
  display: "swap",
  weight: "100 900",
  style: "normal",
});
const sora = localFont({
  src: [
    { path: "../assets/fonts/Sora-Variable.woff2", weight: "500", style: "normal" },
    { path: "../assets/fonts/Sora-Variable.woff2", weight: "600", style: "normal" },
    { path: "../assets/fonts/Sora-Variable.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-sora",
  display: "swap",
});

const PRIDE_HAVEN_ICON = "https://res.cloudinary.com/dnhwhex3n/image/upload/v1790298242/bcf111fadf0920b14530e01d94c9af81-removebg-preview_cypsb5.png";

export const metadata: Metadata = {
  title: { default: APP_CONFIG.appName, template: `%s · ${APP_CONFIG.shortName}` },
  description: APP_CONFIG.tagline,
  applicationName: APP_CONFIG.appName,
  icons: {
    icon: [
      { url: PRIDE_HAVEN_ICON, type: "image/png" },
      { url: PRIDE_HAVEN_ICON, sizes: "any" },
    ],
    apple: [{ url: PRIDE_HAVEN_ICON, type: "image/png" }],
    shortcut: [PRIDE_HAVEN_ICON],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a0912" },
    { media: "(prefers-color-scheme: light)", color: "#f4f3fb" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const K = APP_CONFIG.storage;

/**
 * Applies persisted theme, palette, accent and appearance settings before first paint
 * so there is no flash of the wrong theme after a reload.
 */
const bootScript = `(function(){try{var r=document.documentElement;
var t=localStorage.getItem(${JSON.stringify(K.theme)});t=t?t.replace(/^"|"$/g,''):'dark';
var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);r.classList.toggle('dark',d);
var pal=localStorage.getItem(${JSON.stringify(K.palette)});if(pal)pal=pal.replace(/^"|"$/g,'');if(pal)r.setAttribute('data-palette',pal);
var tint=localStorage.getItem(${JSON.stringify(K.paletteCustom)});if(tint){tint=tint.replace(/^"|"$/g,'');if(pal==='custom'&&tint)r.style.setProperty('--tint',tint);}
var av=localStorage.getItem(${JSON.stringify(K.accentVars)});if(av){var p=JSON.parse(av);if(p&&p.vars&&p.dark===d){for(var k in p.vars){r.style.setProperty(k,p.vars[k]);}}}
var ap=localStorage.getItem(${JSON.stringify(K.appearance)});if(ap){var a=JSON.parse(ap);
if(a.scrollbars)r.setAttribute('data-scrollbars',a.scrollbars);
if(a.density)r.setAttribute('data-density',a.density);
r.setAttribute('data-reduce-motion',String(!!a.reduceMotion));
r.setAttribute('data-url-bar',String(!!a.urlBar));}
}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${sora.variable}`} data-palette="midnight" data-scrollbars="accent" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body className="min-h-screen bg-bg font-sans text-fg antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
