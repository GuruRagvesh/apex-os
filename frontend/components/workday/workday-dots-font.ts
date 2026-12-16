// The dot-matrix font of the workday widget and its pop-ups (owner, 15 Dec 2026).
// Loaded with next/font, so it is served from this app, not fetched from Google by the browser.
import { Doto } from 'next/font/google';

const doto = Doto({ subsets: ['latin'], weight: ['900'], display: 'swap', variable: '--workday-dots' });

/** Put on the element that holds dot-matrix text so `var(--workday-dots)` resolves. */
export const workdayDotsFontClass = doto.variable;
