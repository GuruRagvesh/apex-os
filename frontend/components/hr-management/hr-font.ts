// The owner's HR designs use Inter. Loaded with next/font (served from this app,
// no request to Google from the browser) and applied only inside the HR area.
import { Inter } from 'next/font/google';

export const hrFont = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700'], display: 'swap', variable: '--hr-font' });
