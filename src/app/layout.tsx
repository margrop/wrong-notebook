import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "@/components/providers";
import { getAppTimeZone, getQuestionNumbering } from "@/lib/config";
import { PROMISE_WITH_RESOLVERS_POLYFILL_SCRIPT } from "@/lib/promise-with-resolvers-polyfill";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

export const dynamic = 'force-dynamic';

const geistSans = localFont({
  src: './fonts/Geist-Variable.woff2',
  variable: "--font-geist-sans",
  weight: '100 900',
  display: 'swap',
});

const geistMono = localFont({
  src: './fonts/GeistMono-Variable.woff2',
  variable: "--font-geist-mono",
  weight: '100 900',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#177C52',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

// 浏览器标题由各页面通过 usePageTitle 设置，这里的 <title> 只作首屏默认值；
// 不放进 metadata，避免 Next 流式输出的 metadata 覆盖页面设置的标题
export const metadata: Metadata = {
  description: "拾错本：AI 驱动的错题整理、练习与复习工具",
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: '拾错本',
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: '/icons/icon-fork.svg', type: 'image/svg+xml' },
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon.png', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>拾错本</title>
        {/* 旧内核（HarmonyOS ArkWeb / Chromium < 119）缺少 Promise.withResolvers，图片导入依赖该 API */}
        <script dangerouslySetInnerHTML={{ __html: PROMISE_WITH_RESOLVERS_POLYFILL_SCRIPT }} />
        {/* 首屏绘制前按本地缓存的主题偏好设置 dark 类，避免深色模式下先闪现浅色页面 */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
        suppressHydrationWarning={true}
      >
        <Providers timeZone={getAppTimeZone()} questionNumbering={getQuestionNumbering()}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
