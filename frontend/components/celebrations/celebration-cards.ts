import { CARD_FONTS } from './celebration-fonts';

// The owner's Canva cards (frontend/public/celebration-cards). The Canva sample text was
// cut out of each file; the name, wish, photo and years are drawn on top here, in the
// card's own drawing units. Agreed with the owner on 11 Dec 2026.

export type TextSlot = {
  x: number;
  y: number;
  size: number;
  font: string;
  fill: string;
  weight?: number;
  style?: 'italic';
  spacing?: number;
  anchor?: 'start' | 'middle';
};

export type WrappedTextSlot = TextSlot & { lineHeight: number; chars: number };

export type CardInput = { name: string; years?: number; photoUrl?: string | null };

export type CardDesign = {
  file: string;
  /** Extra space added above or below the artwork, filled with the card's paper colour. */
  extendTop?: number;
  extendBottom?: number;
  paper?: string;
  name: TextSlot & { format?: (name: string) => string; maxWidth?: number; wrap?: boolean };
  lines?: Array<TextSlot & { format: (input: CardInput) => string }>;
  wish: WrappedTextSlot;
  wishes: string[];
  photo?: { cx: number; cy: number; r: number; ring: string };
  /** Purple card: the person's years drawn where the Canva "25" was. */
  number?: TextSlot & { stroke: string };
  /** Aria label for the whole card. */
  label: (input: CardInput) => string;
};

export const yearsText = (years: number) => `${years} ${years === 1 ? 'year' : 'years'}`;
const firstName = (name: string) => name.split(/\s+/)[0] ?? name;

export type CardId =
  | 'beige-blue' | 'watercolour-floral' | 'sage-gold' | 'brown-typographic'
  | 'brown-watercolour' | 'purple-floral' | 'birthday-reminder' | 'anniversary-reminder';

const REMINDER_FILE = '/celebration-cards/reminder.svg';

export const CARD_DESIGNS: Record<CardId, CardDesign> = {
  // Birthday, ages 20–35
  'beige-blue': {
    file: '/celebration-cards/beige-blue.svg',
    extendTop: 40,
    paper: '#ecead4',
    name: { x: 209.6, y: -6, size: 24, font: CARD_FONTS.ibarra, style: 'italic', weight: 600, fill: '#2c3a87', format: (name) => `Dear ${firstName(name)},` },
    wish: { x: 209.6, y: 222, size: 11.5, lineHeight: 15, chars: 52, font: CARD_FONTS.ibarra, fill: '#2c3a87' },
    wishes: [
      'Another year wiser, cooler, and still the reason the coffee runs out. Have a brilliant one!',
      'Make a wish, blow out the candles, and leave the to-do list for tomorrow. Today is all yours.',
      'Level up unlocked! May this year bring big wins, good friends and plenty of cake.',
    ],
    label: ({ name }) => `Happy birthday, ${name}`,
  },
  'watercolour-floral': {
    file: '/celebration-cards/watercolour-floral.svg',
    name: { x: 181, y: 240, size: 40, font: CARD_FONTS.dancing, weight: 700, fill: '#42694b', maxWidth: 230 },
    wish: { x: 180, y: 300, size: 9.5, lineHeight: 13, chars: 40, font: CARD_FONTS.quicksand, weight: 600, fill: '#42694b', spacing: 0.4 },
    wishes: [
      'Wishing you a year as bright as your smile and as calm as a Sunday morning.',
      'May every day this year bloom with good news, kind people and little joys.',
      'Age is just a number, and yours is looking great. Have a lovely day!',
    ],
    label: ({ name }) => `Happy birthday, ${name}`,
  },
  // Birthday, ages 35 and up
  'sage-gold': {
    file: '/celebration-cards/sage-gold.svg',
    name: { x: 210, y: 142, size: 26, font: CARD_FONTS.dancing, weight: 700, fill: '#5e5856', maxWidth: 200 },
    wish: { x: 210, y: 160, size: 9, lineHeight: 12, chars: 50, font: CARD_FONTS.poppins, fill: '#5e5856' },
    wishes: [
      'Calories don’t count today. Neither do emails. Enjoy every bite of your special day!',
      'Here’s to more laughter, more adventures and more cake than is strictly necessary.',
      'You bring the fun to every team. Today, the fun is all for you!',
    ],
    label: ({ name }) => `Happy birthday, ${name}`,
  },
  'brown-typographic': {
    file: '/celebration-cards/brown-typographic.svg',
    name: { x: 722, y: 556, size: 64, font: CARD_FONTS.dancing, weight: 700, fill: '#af7b43', maxWidth: 560 },
    wish: { x: 722, y: 598, size: 23, lineHeight: 30, chars: 58, font: CARD_FONTS.poppins, fill: '#8b6729' },
    wishes: [
      'Another year of grace, grit and great ideas. May the next one be your best yet.',
      'They say we get better with age. You are clearly the proof. Happy birthday!',
      'May your day be full of warm wishes, good food and someone else doing the dishes.',
    ],
    label: ({ name }) => `Happy birthday, ${name}`,
  },
  // Work anniversary, sent to the person
  'brown-watercolour': {
    file: '/celebration-cards/brown-watercolour.svg',
    photo: { cx: 54, cy: 60, r: 40, ring: '#c9a25a' },
    lines: [{ x: 209.6, y: 109, size: 18.5, font: CARD_FONTS.montserrat, weight: 700, fill: '#4e331e', spacing: 0.4, format: () => 'HAPPY WORK' }],
    name: { x: 209.6, y: 186, size: 19, font: CARD_FONTS.dancing, weight: 700, fill: '#4e331e', maxWidth: 200 },
    wish: { x: 209.6, y: 201, size: 8, lineHeight: 10.5, chars: 58, font: CARD_FONTS.montserrat, fill: '#4e331e' },
    wishes: [
      '{n} of hard work, good humour and a lot of meetings. Thank you for being part of the journey!',
      'From day one to today, thank you for everything you bring to the team. Here’s to many more!',
      '{n} and still everyone’s favourite colleague. (Don’t tell the others.)',
    ],
    label: ({ name, years }) => `Happy work anniversary, ${name}: ${yearsText(years ?? 1)} with us`,
  },
  'purple-floral': {
    file: '/celebration-cards/purple-floral.svg',
    extendBottom: 30,
    paper: '#ffffff',
    number: { x: 207, y: 232, size: 310, font: CARD_FONTS.playfair, weight: 700, fill: '#906ccb', stroke: '#e4b3ff' },
    photo: { cx: 54, cy: 60, r: 40, ring: '#906ccb' },
    lines: [{ x: 209.6, y: 259, size: 15.5, font: CARD_FONTS.cormorant, weight: 600, fill: '#5c3b8c', spacing: 3.2, format: () => 'HAPPY WORK ANNIVERSARY' }],
    name: { x: 54, y: 120, size: 16, font: CARD_FONTS.cormorant, weight: 600, fill: '#5c3b8c', maxWidth: 100, wrap: true },
    wish: { x: 209.6, y: 278, size: 9, lineHeight: 12, chars: 72, font: CARD_FONTS.montserrat, fill: '#5c3b8c' },
    wishes: [
      '{n} of making it look easy. Thank you for your dedication, and here’s to many more milestones.',
      'Some people count the years. You made every one of them count.',
      'Congratulations on {n} with us. We couldn’t have done it without you!',
    ],
    label: ({ name, years }) => `Happy work anniversary, ${name}: ${yearsText(years ?? 1)} with us`,
  },
  // Reminder card for everyone else: green for birthdays, chocolate brown for work anniversaries
  'birthday-reminder': {
    file: REMINDER_FILE,
    photo: { cx: 209.6, cy: 76, r: 30, ring: '#465844' },
    name: { x: 209.6, y: 140, size: 26, font: CARD_FONTS.dmSerif, fill: '#2F5A3A', maxWidth: 250 },
    lines: [{ x: 209.6, y: 160, size: 10.5, font: CARD_FONTS.poppins, weight: 500, fill: '#2F5A3A', spacing: 0.3, format: () => 'is celebrating a birthday today!' }],
    wish: { x: 209.6, y: 236, size: 11, lineHeight: 14, chars: 46, font: CARD_FONTS.poppins, fill: '#2F5A3A' },
    wishes: [
      'Make their day: send them your warm wishes.',
      'A kind word goes a long way. Drop {first} a birthday wish today!',
      'Cake is optional, wishes are not. Say happy birthday to {first}!',
    ],
    label: ({ name }) => `${name} is celebrating a birthday today`,
  },
  'anniversary-reminder': {
    file: REMINDER_FILE,
    photo: { cx: 209.6, cy: 76, r: 30, ring: '#5A3825' },
    name: { x: 209.6, y: 140, size: 26, font: CARD_FONTS.dmSerif, fill: '#5A3825', maxWidth: 250 },
    lines: [{ x: 209.6, y: 160, size: 10.5, font: CARD_FONTS.poppins, weight: 500, fill: '#5A3825', spacing: 0.3, format: ({ years }) => `completes ${yearsText(years ?? 1)} with us today!` }],
    wish: { x: 209.6, y: 236, size: 11, lineHeight: 14, chars: 46, font: CARD_FONTS.poppins, fill: '#5A3825' },
    wishes: [
      'Make their day with your warm wishes.',
      '{n} of hard work deserves a big thank you. Send {first} your wishes!',
      'Celebrate a teammate: drop {first} a note to mark the day.',
    ],
    label: ({ name, years }) => `${name} completes ${yearsText(years ?? 1)} with us today`,
  },
};

export function fillWish(template: string, input: CardInput) {
  return template.replace('{n}', yearsText(input.years ?? 1)).replace('{first}', firstName(input.name));
}

/** Same wish all day for a person, a different one on another day. */
export function wishIndex(seed: string, count: number) {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash % count;
}

export function wrapWords(text: string, chars: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > chars && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
