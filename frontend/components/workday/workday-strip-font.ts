// The font of the workday widget's time strip (owner, 17 Dec 2026; canvas page 36, board 10 "F3 · Sora").
// Loaded with next/font, so it is served from this app, not fetched from Google by the browser.
import { Sora } from 'next/font/google';

const sora = Sora({ subsets: ['latin'], weight: ['500', '700'], display: 'swap', variable: '--workday-strip' });

/** Put on the element that holds the time strip so `var(--workday-strip)` resolves. */
export const workdayStripFontClass = sora.variable;
