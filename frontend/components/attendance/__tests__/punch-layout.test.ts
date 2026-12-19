import { choosePunchLayout, type PunchLayout, type PunchScreenFacts } from '../punch-layout';

/**
 * The Start Work / End Day photo screen on real devices. Sizes are CSS pixels
 * as the browser reports them (window, then the whole screen). "Desktop site"
 * rows are the trap that showed the laptop layout on a OnePlus 13.
 */
type Kind = 'phone' | 'tablet' | 'laptop';
const T = { phone: { touchPoints: 5, canHover: false, coarsePointer: true, mainPointerCoarse: true } };

function device(kind: Kind, win: [number, number], screen: [number, number], extra: Partial<PunchScreenFacts> = {}): PunchScreenFacts {
  const base =
    kind === 'laptop'
      ? { touchPoints: 0, canHover: true, coarsePointer: false, mainPointerCoarse: false }
      : T.phone;
  return { viewportWidth: win[0], viewportHeight: win[1], screenWidth: screen[0], screenHeight: screen[1], ...base, ...extra };
}

const CASES: Array<[string, PunchScreenFacts, PunchLayout]> = [
  // ── Phones, upright ──
  ['iPhone SE', device('phone', [375, 553], [375, 667]), 'phone'],
  ['iPhone 13 mini', device('phone', [375, 629], [375, 812]), 'phone'],
  ['iPhone 14', device('phone', [390, 664], [390, 844]), 'phone'],
  ['iPhone 15 Pro Max', device('phone', [430, 739], [430, 932]), 'phone'],
  ['Pixel 7', device('phone', [412, 839], [412, 915]), 'phone'],
  ['Galaxy S23', device('phone', [360, 680], [360, 780]), 'phone'],
  ['Galaxy S23 Ultra with S Pen (can hover)', device('phone', [384, 750], [384, 824], { canHover: true }), 'phone'],
  ['OnePlus 13', device('phone', [412, 829], [412, 919]), 'phone'],
  ['Xiaomi that reports a fine main pointer', device('phone', [393, 786], [393, 873], { mainPointerCoarse: false }), 'phone'],
  ['Small Android (Galaxy A03)', device('phone', [360, 640], [360, 760]), 'phone'],
  // ── Phones, sideways ──
  ['iPhone 14 sideways', device('phone', [844, 340], [844, 390]), 'phone'],
  ['iPhone 15 Pro Max sideways', device('phone', [932, 380], [932, 430]), 'phone'],
  ['Pixel 7 sideways', device('phone', [915, 360], [915, 412]), 'phone'],
  ['OnePlus 13 sideways', device('phone', [919, 372], [919, 412]), 'phone'],
  // ── Phones with "Desktop site" on ──
  ['OnePlus 13, Desktop site', device('phone', [980, 1978], [412, 919]), 'phone'],
  ['OnePlus 13, Desktop site, sideways', device('phone', [980, 434], [919, 412]), 'phone'],
  ['Galaxy S23 Ultra, Desktop site, sideways, S Pen', device('phone', [1280, 560], [824, 384], { canHover: true }), 'phone'],
  ['Phone whose screen size is unknown, Desktop site, sideways, says it hovers', device('phone', [1280, 600], [0, 0], { canHover: true }), 'phone'],
  ['Phone reporting its screen in device pixels', device('phone', [1280, 600], [1440, 3168], { canHover: true }), 'phone'],
  // ── Foldables ──
  ['Galaxy Z Fold, folded', device('phone', [344, 812], [344, 882]), 'phone'],
  ['Galaxy Z Fold, open', device('tablet', [884, 1030], [884, 1104]), 'phone'],
  ['Galaxy Z Fold, open, sideways', device('tablet', [1104, 810], [1104, 884]), 'phone'],
  // ── Tablets in the hand ──
  ['iPad mini', device('tablet', [744, 1083], [744, 1133]), 'phone'],
  ['iPad mini sideways', device('tablet', [1133, 694], [1133, 744]), 'phone'],
  ['iPad Air', device('tablet', [820, 1130], [820, 1180]), 'phone'],
  ['iPad Air sideways', device('tablet', [1180, 770], [1180, 820]), 'phone'],
  ['iPad Pro 12.9 sideways', device('tablet', [1366, 974], [1366, 1024]), 'phone'],
  ['Galaxy Tab S9 sideways', device('tablet', [1280, 728], [1280, 800]), 'phone'],
  ['iPad Pro with Magic Keyboard (touch is still the main pointer)', device('tablet', [1366, 974], [1366, 1024], { canHover: true }), 'phone'],
  ['Surface Pro, keyboard off (tablet mode)', device('tablet', [1368, 852], [1368, 912], { canHover: false }), 'phone'],
  // ── Laptops and monitors ──
  ['Laptop 1366×768', device('laptop', [1366, 657], [1366, 768]), 'laptop'],
  ['MacBook Air 13"', device('laptop', [1280, 712], [1280, 800]), 'laptop'],
  ['MacBook Pro 14"', device('laptop', [1512, 865], [1512, 982]), 'laptop'],
  ['Full HD monitor', device('laptop', [1920, 969], [1920, 1080]), 'laptop'],
  ['1440p monitor', device('laptop', [2560, 1329], [2560, 1440]), 'laptop'],
  ['4K monitor at 150%', device('laptop', [2560, 1329], [2560, 1440]), 'laptop'],
  ['4K monitor at 100%', device('laptop', [3840, 2049], [3840, 2160]), 'laptop'],
  ['Ultra-wide monitor', device('laptop', [3440, 1329], [3440, 1440]), 'laptop'],
  ['Touch-screen laptop (touch + trackpad)', device('laptop', [1918, 949], [1920, 1080], { touchPoints: 10, coarsePointer: true }), 'laptop'],
  ['Surface Pro with keyboard', device('laptop', [1368, 852], [1368, 912], { touchPoints: 10, coarsePointer: true }), 'laptop'],
  ['Touch Chromebook', device('laptop', [1366, 657], [1366, 768], { touchPoints: 10, coarsePointer: true }), 'laptop'],
  ['Small laptop exactly 1024×600', device('laptop', [1024, 520], [1024, 600]), 'laptop'],
  // ── Laptop windows with no room for the QR beside the camera ──
  ['Laptop, narrow window', device('laptop', [800, 900], [1920, 1080]), 'phone'],
  ['Laptop, window 1023 wide', device('laptop', [1023, 700], [1920, 1080]), 'phone'],
  ['Laptop, very short window', device('laptop', [1400, 450], [1920, 1080]), 'phone'],
  ['Laptop at 200% browser zoom', device('laptop', [683, 328], [1366, 768]), 'phone'],
  ['Monitor turned upright', device('laptop', [1080, 1809], [1080, 1920]), 'phone'],
];

describe('punch screen layout on real devices', () => {
  it.each(CASES)('%s → %s', (_name, facts, expected) => {
    expect(choosePunchLayout(facts)).toBe(expected);
  });

  it('never gives the laptop layout to any phone, whatever it reports', () => {
    // Every combination a phone browser could report, in every size a phone
    // window can have, upright and sideways, with and without Desktop site.
    const sizes = [320, 360, 375, 390, 412, 430, 480, 540, 600, 768, 980, 1024, 1280, 1440];
    const shortSides = [0, 320, 360, 375, 390, 412, 430, 480, 540];
    for (const w of sizes) for (const h of sizes) for (const side of shortSides)
      for (const canHover of [false, true]) for (const coarsePointer of [false, true]) {
        const f: PunchScreenFacts = {
          viewportWidth: w, viewportHeight: h, screenWidth: side, screenHeight: side ? side * 2.2 : 0,
          touchPoints: 5, canHover, coarsePointer, mainPointerCoarse: true,
        };
        expect([f, choosePunchLayout(f)]).toEqual([f, 'phone']);
      }
  });
});
