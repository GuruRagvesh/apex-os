// Fonts for the birthday and work anniversary cards only. Loaded with next/font
// (served from this app, no request to Google from the browser).
import {
  Cormorant_Garamond, Dancing_Script, DM_Serif_Display, Ibarra_Real_Nova,
  Montserrat, Playfair_Display, Poppins, Quicksand,
} from 'next/font/google';

const ibarra = Ibarra_Real_Nova({ subsets: ['latin'], weight: ['400', '600'], style: ['normal', 'italic'], display: 'swap', variable: '--cel-ibarra' });
const dancing = Dancing_Script({ subsets: ['latin'], weight: ['700'], display: 'swap', variable: '--cel-dancing' });
const quicksand = Quicksand({ subsets: ['latin'], weight: ['600'], display: 'swap', variable: '--cel-quicksand' });
const poppins = Poppins({ subsets: ['latin'], weight: ['400', '500'], display: 'swap', variable: '--cel-poppins' });
const dmSerif = DM_Serif_Display({ subsets: ['latin'], weight: ['400'], style: ['normal', 'italic'], display: 'swap', variable: '--cel-dmserif' });
const montserrat = Montserrat({ subsets: ['latin'], weight: ['500', '700'], display: 'swap', variable: '--cel-montserrat' });
const playfair = Playfair_Display({ subsets: ['latin'], weight: ['700'], display: 'swap', variable: '--cel-playfair' });
const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['600'], display: 'swap', variable: '--cel-cormorant' });

/** Put on the element that holds a card so the font variables below resolve. */
export const celebrationFontClasses = [ibarra, dancing, quicksand, poppins, dmSerif, montserrat, playfair, cormorant]
  .map((font) => font.variable)
  .join(' ');

export const CARD_FONTS = {
  ibarra: 'var(--cel-ibarra), Georgia, serif',
  dancing: 'var(--cel-dancing), cursive',
  quicksand: 'var(--cel-quicksand), sans-serif',
  poppins: 'var(--cel-poppins), sans-serif',
  dmSerif: 'var(--cel-dmserif), Georgia, serif',
  montserrat: 'var(--cel-montserrat), sans-serif',
  playfair: 'var(--cel-playfair), Georgia, serif',
  cormorant: 'var(--cel-cormorant), Georgia, serif',
} as const;
