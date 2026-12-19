import { Sora } from 'next/font/google';

/** Sora for the side menu's pages (owner's pick C1, 18 Dec 2026); used through --apex-menu-font. */
const sora = Sora({ subsets: ['latin'], weight: ['400', '500', '600'], display: 'swap', variable: '--apex-menu-font' });
export const sidebarFontClass = sora.variable;
