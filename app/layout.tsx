import type { Metadata, Viewport } from 'next'
import { Cormorant_Garamond, Inter, Manrope } from 'next/font/google'
import './globals.css'

const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope' })
const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['400', '500', '600'], style: ['normal', 'italic'], variable: '--font-cormorant' })

export const metadata: Metadata = {
  title: 'Elyon Nest | Furnished Apartments in Kampala',
  description: 'Discover furnished serviced apartments for short and longer stays in Kansanga and Munyonyo, Kampala, Uganda.',
  openGraph: {
    title: 'Elyon Nest | Stay a little longer',
    description: 'Thoughtfully furnished stays in Kampala, Uganda.',
    type: 'website',
    images: [{ url: '/web-app-manifest-512x512.png', width: 512, height: 512, alt: 'Elyon Nest' }],
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-96x96.png', type: 'image/png', sizes: '96x96' },
    ],
    shortcut: '/favicon.ico',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  manifest: '/site.webmanifest',
  appleWebApp: { title: 'Elyon Nest' },
}
export const viewport: Viewport = { themeColor: '#671E29', colorScheme: 'light' }

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`bg-background ${manrope.variable} ${inter.variable} ${cormorant.variable}`}><body className="font-sans antialiased">{children}</body></html>
}
