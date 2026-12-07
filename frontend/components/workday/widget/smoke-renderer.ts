/**
 * Draws a running time as smoke on a transparent canvas.
 *
 * One small WebGL shader, no library and no picture of a clock. Each digit is a
 * thin centre line; a distance map of the current text goes to the graphics
 * card, and the shader turns it into filaments or puffs. So any time can be
 * shown, and only a changed second costs a texture upload. The digits and the
 * smoke around them are separate layers with their own strength.
 *
 * The renderer never keeps time. It is told which text to show; only the smoke
 * moves by itself.
 */
export type SmokeAppearance = 'mist' | 'blue-mist' | 'blue-gold';

type Point = [number, number];

/** Canvas shape, the share of its width the time may fill, and the strength of each layer. */
export const SMOKE_STYLE: Record<SmokeAppearance, { id: number; aspect: number; digitWidth: number; digits: number; haze: number }> = {
  mist: { id: 0, aspect: 3.2, digitWidth: 0.88, digits: 1, haze: 1 },
  'blue-mist': { id: 1, aspect: 3.2, digitWidth: 0.88, digits: 1, haze: 1 },
  'blue-gold': { id: 2, aspect: 2, digitWidth: 0.6, digits: 1, haze: 1 },
};

const TAU = Math.PI * 2;
const DIGIT_W = 0.6; // a digit box is 0.6 wide when it is 1 high
const COLON_W = 0.24;
const GAP = 0.15;
const FRAME_MS = 1000 / 30;

// ── Digit centre lines (x 0..0.6, y 0..1) ────────────────────────────────────
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Point[] =>
  Array.from({ length: 25 }, (_, i) => {
    const a = from + ((to - from) * i) / 24;
    return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  });

const SKELETON: Record<string, Point[][]> = {
  '0': [arc(0.3, 0.5, 0.28, 0.5, 0, TAU)],
  '1': [[[0.14, 0.17], [0.36, 0], [0.36, 1]]],
  '2': [[...arc(0.3, 0.28, 0.27, 0.28, -Math.PI * 0.95, Math.PI * 0.12), [0.36, 0.64], [0.02, 1], [0.6, 1]]],
  '3': [arc(0.28, 0.25, 0.25, 0.25, -Math.PI * 0.85, Math.PI * 0.5), arc(0.28, 0.74, 0.3, 0.26, -Math.PI * 0.5, Math.PI * 0.85)],
  '4': [[[0.45, 1], [0.45, 0], [0, 0.69], [0.6, 0.69]]],
  '5': [[[0.54, 0.01], [0.12, 0.01], [0.07, 0.44], ...arc(0.27, 0.68, 0.31, 0.32, -Math.PI * 0.72, Math.PI * 0.82)]],
  '6': [[[0.46, 0], [0.26, 0.16], [0.1, 0.4], [0.02, 0.69]], arc(0.3, 0.69, 0.28, 0.31, 0, TAU)],
  '7': [[[0.02, 0.01], [0.58, 0.01], [0.36, 0.45], [0.18, 1]]],
  '8': [arc(0.3, 0.25, 0.23, 0.25, 0, TAU), arc(0.3, 0.75, 0.28, 0.25, 0, TAU)],
  '9': [[[0.14, 1], [0.34, 0.84], [0.5, 0.6], [0.58, 0.31]], arc(0.3, 0.31, 0.28, 0.31, 0, TAU)],
  ':': [[[0.12, 0.35], [0.12, 0.35]], [[0.12, 0.67], [0.12, 0.67]]],
};

/**
 * The ribbons around the Blue & Gold time, traced from the approved reference
 * as shares of the canvas, with how wide each opens.
 */
const GOLD: Array<{ open: number; line: Point[] }> = [
  { open: 0.035, line: [[0.25, 0.44], [0.13, 0.455], [0.05, 0.42], [0.03, 0.32], [0.09, 0.22], [0.2, 0.19]] },
  { open: 0.05, line: [[0.14, 0.44], [0.2, 0.33], [0.27, 0.3], [0.34, 0.35], [0.44, 0.355]] },
  { open: 0.07, line: [[0.43, 0.335], [0.52, 0.325], [0.59, 0.26], [0.575, 0.16], [0.62, 0.08], [0.7, 0.085], [0.745, 0.16], [0.73, 0.25], [0.68, 0.3]] },
  { open: 0.05, line: [[0.68, 0.33], [0.75, 0.375], [0.82, 0.32], [0.89, 0.285], [0.905, 0.21], [0.86, 0.15]] },
  { open: 0.035, line: [[0.81, 0.67], [0.82, 0.57], [0.9, 0.52], [0.955, 0.46], [0.94, 0.37]] },
  { open: 0.06, line: [[0.36, 0.7], [0.44, 0.71], [0.43, 0.67], [0.37, 0.75], [0.29, 0.69], [0.23, 0.65], [0.205, 0.74], [0.25, 0.85], [0.34, 0.87], [0.43, 0.94], [0.54, 0.92]] },
  { open: 0.085, line: [[0.8, 0.74], [0.71, 0.67], [0.62, 0.67], [0.52, 0.74], [0.49, 0.8], [0.5, 0.86], [0.55, 0.9]] },
];
const PALE: Array<{ open: number; line: Point[] }> = [
  { open: 0.04, line: [[0.12, 0.79], [0.12, 0.68], [0.17, 0.6], [0.24, 0.56]] },
  { open: 0.05, line: [[0.35, 0.36], [0.39, 0.29], [0.435, 0.33], [0.4, 0.42]] },
  { open: 0.05, line: [[0.6, 0.37], [0.64, 0.3], [0.7, 0.22], [0.77, 0.23]] },
  { open: 0.05, line: [[0.72, 0.67], [0.82, 0.74], [0.9, 0.68], [0.93, 0.58]] },
  { open: 0.05, line: [[0.25, 0.1], [0.26, 0.2], [0.33, 0.25], [0.41, 0.2], [0.48, 0.15]] },
];

/** A smooth line through the points. */
function curve(pts: Point[]): Point[] {
  const at = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  const n = (pts.length - 1) * 14;
  return Array.from({ length: n + 1 }, (_, k) => {
    const i = Math.min(pts.length - 2, Math.floor(k / 14));
    const f = k / 14 - i;
    const c = (d: 0 | 1) => {
      const [a, b, e, q] = [at(i - 1)[d], at(i)[d], at(i + 1)[d], at(i + 2)[d]];
      return 0.5 * (2 * b + (e - a) * f + (2 * a - 5 * b + 4 * e - q) * f * f + (3 * b - a - 3 * e + q) * f * f * f);
    };
    return [c(0), c(1)];
  });
}

/** Distance from a point to the nearest of the lines. */
function distance(lines: Point[][], x: number, y: number): number {
  let best = 9;
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) {
      const [ax, ay] = line[i - 1];
      const dx = line[i][0] - ax;
      const dy = line[i][1] - ay;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, (x - ax - dx * f) ** 2 + (y - ay - dy * f) ** 2);
    }
  }
  return Math.sqrt(best);
}

/** Width of the text when a digit is 1 high. */
export function textUnits(text: string): number {
  return [...text].reduce((w, c) => w + (c === ':' ? COLON_W : DIGIT_W) + GAP, -GAP);
}

// ── Distance map of the text ─────────────────────────────────────────────────
const CELL = 72; // map pixels per digit height
const REACH = 0.4; // how far from a line the map still knows the distance
const PAD = Math.round(REACH * CELL);
const tiles = new Map<string, { w: number; h: number; data: Uint8Array }>();

function tile(char: string) {
  let t = tiles.get(char);
  if (!t) {
    const w = Math.round((char === ':' ? COLON_W : DIGIT_W) * CELL) + PAD * 2;
    const h = CELL + PAD * 2;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const d = distance(SKELETON[char], (x + 0.5 - PAD) / CELL, (y + 0.5 - PAD) / CELL);
        data[y * w + x] = Math.min(255, (d / REACH) * 255);
      }
    }
    t = { w, h, data };
    tiles.set(char, t);
  }
  return t;
}

export function textMap(text: string) {
  const width = Math.round(textUnits(text) * CELL) + PAD * 2;
  const height = CELL + PAD * 2;
  // Two values a pixel: distance to the digits, and to the colon dots, which stay round.
  const data = new Uint8Array(width * height * 2).fill(255);
  let left = 0;
  for (const char of text) {
    if (!SKELETON[char]) continue;
    const t = tile(char);
    const x0 = Math.round(left * CELL);
    for (let y = 0; y < t.h; y += 1) {
      for (let x = 0; x < t.w && x0 + x < width; x += 1) {
        const i = (y * width + x0 + x) * 2 + (char === ':' ? 1 : 0);
        if (t.data[y * t.w + x] < data[i]) data[i] = t.data[y * t.w + x];
      }
    }
    left += (char === ':' ? COLON_W : DIGIT_W) + GAP;
  }
  return { width, height, data };
}

/**
 * The ribbons, drawn once as bundles of hair-fine strands. Each bundle is a
 * sheet that twists, so it narrows to a bright line and opens again, and it
 * tapers to nothing at both ends. The shader then keeps it drifting.
 */
let ribbons: HTMLCanvasElement | null = null;
function ribbonPicture(): HTMLCanvasElement {
  if (ribbons) return ribbons;
  const h = 512;
  ribbons = document.createElement('canvas');
  ribbons.width = h * 2;
  ribbons.height = h;
  const g = ribbons.getContext('2d');
  if (!g) return ribbons;
  const draw = ({ open, line }: { open: number; line: Point[] }, seed: number, colors: string[], alpha: number) => {
    const path = curve(line).map(([x, y]): Point => [x * h * 2, y * h]);
    const last = path.length - 1;
    const STRANDS = 170;
    g.globalCompositeOperation = 'lighter'; // crossing strands glow
    for (let k = 0; k < STRANDS; k += 1) {
      const phase = (((k * 0.618 + seed * 0.37) % 1) ** 1.4) * Math.PI * 0.95;
      const stray = Math.sin(seed * 3.1 + k * 12.9) * 0.5;
      let from: Point | null = null;
      for (let i = 0; i <= last; i += 1) {
        const u = i / last;
        const [ax, ay] = path[Math.max(0, i - 9)];
        const [bx, by] = path[Math.min(last, i + 9)];
        const length = Math.hypot(bx - ax, by - ay) || 1;
        const taper = Math.sin(Math.PI * u) ** 0.7;
        const off = open * h * taper * (Math.cos(phase + u * 4.6 + seed) * 0.62 + stray * 0.4 * Math.sin(u * 5 + k));
        const to: Point = [path[i][0] - ((by - ay) / length) * off, path[i][1] + ((bx - ax) / length) * off];
        if (from) {
          g.strokeStyle = `rgba(${colors[k % colors.length]},${alpha * taper * (0.55 + 0.45 * Math.sin(u * 9 + k * 0.7 + seed))})`;
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(...from);
          g.lineTo(...to);
          g.stroke();
        }
        from = to;
      }
    }
  };
  PALE.forEach((ribbon, i) => draw(ribbon, i + 20, ['150,196,255', '110,165,255'], 0.06));
  GOLD.forEach((ribbon, i) => draw(ribbon, i + 1, ['255,176,60', '255,196,90', '255,236,180'], 0.085));
  // The same strands blurred underneath: the veil between them, and a little warm haze.
  g.globalCompositeOperation = 'destination-over';
  for (const blur of [4, 12]) {
    g.filter = `blur(${blur}px) opacity(.45)`;
    g.drawImage(ribbons, 0, 0);
  }
  return ribbons;
}

// ── Shader ───────────────────────────────────────────────────────────────────
const VERTEX = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x+1.,1.-a.y)*.5;gl_Position=vec4(a,0.,1.);}';
const FRAGMENT = `
precision highp float;
varying vec2 v;
uniform sampler2D digits, ribbon;
uniform vec2 size;      // canvas, in digit heights
uniform vec2 map;       // text map, in digit heights
uniform float t, kind, digitPower, hazePower, px;

float hash(vec2 p){ p=mod(p,289.); vec3 k=fract(vec3(p.xyx)*.1031); k+=dot(k,k.yzx+33.33); return fract((k.x+k.y)*k.z); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }
vec2 drift(vec2 p){ return vec2(noise(p),noise(p+31.4))-.5; }

float lineDistance(vec2 q){ return texture2D(digits,(q+map*.5)/map).r*${REACH.toFixed(2)}; }
float dotDistance(vec2 q){ return texture2D(digits,(q+map*.5)/map).a*${REACH.toFixed(2)}; }

// Layers are premultiplied; "over" puts b on top of a.
vec4 over(vec4 a, vec4 b){ return b+a*(1.-b.a); }
vec4 ink(vec3 c, float a){ a=clamp(a,0.,1.); return vec4(c*a,a); }

// Fine lines that follow the digits, each pushed about by its own noise.
float filaments(vec2 q, float fray, float width, float seed){
  float s=0.;
  for(int i=0;i<9;i++){
    float n=float(i), k=n+seed;
    vec2 w=drift(q*(2.4+n*.3)+k*7.3+vec2(t*.10,-t*.16))*fray*(.5+.14*n)+drift(q*8.+k*3.1-t*.2)*fray*.3;
    float d=lineDistance(q+w);
    float along=.35+.9*noise(q*3.2+k*5.7+t*.12);
    s+=along*(exp(-d*d/(width*width))+.22*exp(-d/(width*3.2)));
  }
  return s;
}

vec4 mist(vec2 q){
  float d=lineDistance(q+drift(q*3.+t*.1)*.06);
  float f=filaments(q,.17,max(.0095,px*.7),0.);
  float loose=filaments(q,.32,max(.010,px*.7),20.)*smoothstep(.3,.8,noise(q*2.6+t*.08));
  float tone=smoothstep(.42,.85,noise(q*4.4+vec2(0.,t*.07)));
  vec3 c=mix(vec3(1.,.95,.87),vec3(.80,.90,1.),tone);
  vec4 o=ink(vec3(.27,.36,.50),(.92*exp(-d*d/.0046)+.18*exp(-d/.07))*hazePower);
  o=over(o,ink(vec3(.80,.86,.93),.16*exp(-d/.05)*hazePower));
  o=over(o,ink(c,loose*.12*hazePower));
  float e=dotDistance(q+drift(q*9.+t*.2)*.012);
  o=over(o,ink(vec3(.27,.36,.50),.5*exp(-e*e/.006)*hazePower));
  o=over(o,ink(vec3(1.,.96,.89),smoothstep(.075,.015,e)*digitPower));
  return over(o,ink(mix(c,vec3(1.),.2),(1.-exp(-f*.62))*(.72+.28*noise(q*9.+t*.2))*digitPower));
}

// Round puffs: 1 at the middle of a puff, 0 in the folds between them.
float puffs(vec2 p){
  vec2 i=floor(p), f=fract(p); float near=1.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(float(x),float(y));
    vec2 o=.5+.38*sin(t*.35+6.283*vec2(hash(i+g),hash(i+g+57.)));
    vec2 r=g+o-f; near=min(near,dot(r,r));
  }
  return 1.-near;
}
// How deep inside the cloud digit a point is: 1 on the centre line, 0 at the rim.
float depth(vec2 q, float lumps){
  vec2 w=drift(q*3.+vec2(t*.05,-t*.07))*.07+drift(q*11.+t*.08)*.022;
  return 1.-lineDistance(q+w)/(.068+.085*lumps);
}
vec4 blueMist(vec2 q){
  vec2 p=q+drift(q*6.+t*.06)*.05;
  float big=puffs(p*6.2), small=puffs(p*13.+9.);
  float lumps=big*.75+small*.25;
  float b=depth(q,lumps);
  float body=smoothstep(-.22,.30,b);
  float grain=fbm(q*9.+drift(q*5.+t*.06)*1.8);
  float light=smoothstep(.45,1.45,lumps*.42+grain*.75+b*.42);
  vec3 c=mix(vec3(.47,.57,.65),vec3(.72,.80,.85),smoothstep(.0,.55,light));
  c=mix(c,vec3(.94,.96,.97),smoothstep(.45,1.,light)*.8);
  c=mix(c,vec3(1.,.90,.80),smoothstep(.50,.95,noise(q*6.+9.+t*.05))*smoothstep(.15,.9,b)*.85);
  float curl=filaments(q,.26,.016,12.)*smoothstep(.45,.8,noise(q*2.6+t*.05));
  vec4 o=ink(vec3(.64,.73,.81),(.10*smoothstep(-1.4,0.,b)+curl*.06)*hazePower);
  float e=dotDistance(q+drift(q*9.+t*.2)*.01);
  vec3 ball=mix(vec3(1.,.93,.85),vec3(.58,.67,.74),smoothstep(.01,.07,e));
  o=over(o,ink(ball,smoothstep(.088,.06,e)*.94*digitPower));
  return over(o,ink(c,body*(.86+.12*grain)*digitPower));
}

vec4 blueGold(vec2 q, vec2 u){
  vec2 s=(u-.5)*vec2(2.,1.);
  // The cloud: wisps folded over themselves, deep blue behind the time and thin at the rim.
  vec2 w=vec2(fbm(s*2.6+t*.03),fbm(s*2.6+8.3-t*.025))-.5;
  vec2 w2=vec2(fbm(s*3.4+w*3.2+1.7+t*.02),fbm(s*3.4+w*3.2+9.2))-.5;
  float smoke=fbm(s*3.2+w2*4.2);
  float r=length((s+w*.42)/vec2(.90,.37));
  float cloud=smoothstep(1.08,.62,r+(smoke-.5)*.95);
  float core=smoothstep(1.15,.2,length(s/vec2(.76,.27))+(smoke-.5)*.4);
  float folds=smoothstep(.02,.34,length(w2));
  vec3 c=mix(vec3(.20,.45,.90),vec3(.50,.74,1.),folds*(.45+.75*smoke));
  c=mix(c,vec3(.07,.22,.58),core*(.45+.5*(1.-smoke)));
  c+=vec3(.20,.22,.16)*pow(smoothstep(.45,.8,smoke),2.)*(1.-core*.7);
  vec4 o=ink(c,cloud*mix(.35+.95*smoke,.96,core)*hazePower);
  // Ribbons drift slowly, the picture of them never moves as one piece.
  vec2 sway=drift(s*2.2+t*.07)*.075+drift(s*5.-t*.06)*.03;
  o=over(o,texture2D(ribbon,u+sway*vec2(.5,1.))*hazePower);
  // The time.
  float d=lineDistance(q+drift(q*3.+t*.1)*.03);
  float f=filaments(q,.10,max(.013,px*.8),60.);
  o=over(o,ink(vec3(.06,.20,.52),.45*exp(-d*d/.02)));
  o=over(o,ink(vec3(.42,.66,1.),.34*exp(-d/.05)));
  float dt=dotDistance(q);
  o=over(o,ink(vec3(.42,.66,1.),.5*exp(-dt*dt/.008)));
  o=over(o,ink(vec3(.72,.87,1.),smoothstep(.075,.03,dt)*digitPower));
  return over(o,ink(mix(vec3(.50,.74,1.),vec3(.88,.95,1.),clamp(f*.12,0.,1.)),(1.-exp(-f*.34))*digitPower));
}

void main(){
  vec2 q=(v-.5)*size;
  vec4 o=kind<.5?mist(q):kind<1.5?blueMist(q):blueGold(q,v);
  // Nothing may be cut off at the canvas edge.
  vec2 m=min(v,1.-v)*size;
  gl_FragColor=o*smoothstep(0.,kind>1.5?.3:.07,min(m.x,m.y));
}`;

export interface SmokeRenderer {
  setText(text: string): void;
  setStill(still: boolean): void;
  resize(width: number, height: number): void;
  destroy(): void;
}

/** Returns null when the browser cannot draw it; the caller then shows plain text. */
export function createSmokeRenderer(canvas: HTMLCanvasElement, appearance: SmokeAppearance): SmokeRenderer | null {
  let context: WebGLRenderingContext | null = null;
  try { context = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false }); } catch { /* no graphics */ }
  if (!context) return null;
  const gl = context;
  const style = SMOKE_STYLE[appearance];
  // The canvas may live in the floating window; its own frames keep running while the Apex tab is hidden.
  const view = canvas.ownerDocument.defaultView ?? window;

  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = { size: at('size'), map: at('map'), t: at('t'), px: at('px') };
  gl.uniform1f(at('kind'), style.id);
  gl.uniform1f(at('digitPower'), style.digits);
  gl.uniform1f(at('hazePower'), style.haze);
  gl.uniform1i(at('ribbon'), 1);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  const upload = (unit: number, format: number, image: { width: number; height: number; data: Uint8Array }) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, image.width, image.height, 0, format, gl.UNSIGNED_BYTE, image.data);
  };
  for (const unit of [0, 1]) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  }
  if (appearance === 'blue-gold') {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ribbonPicture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  let text = '';
  let width = 0;
  let height = 0;
  let still = false;
  let frame = 0;
  let last = 0;

  const draw = (now: number) => {
    if (!text || !width) return;
    gl.uniform1f(uniforms.t, still ? 8 : (now / 1000) % 3600);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // requestAnimationFrame stops by itself in a hidden tab.
  const loop = (now: number) => {
    frame = view.requestAnimationFrame(loop);
    if (now - last < FRAME_MS - 4) return;
    last = now;
    draw(now);
  };
  const restart = () => {
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(still ? draw : loop);
  };
  const layout = () => {
    if (!text || !width) return;
    const digit = Math.min((width * style.digitWidth) / textUnits(text), height * 0.66);
    gl.uniform2f(uniforms.size, width / digit, height / digit);
    gl.uniform1f(uniforms.px, 1 / digit);
  };

  return {
    setText(next) {
      if (next === text) return;
      const resized = next.length !== text.length;
      text = next;
      const image = textMap(text);
      upload(0, gl.LUMINANCE_ALPHA, image);
      gl.uniform2f(uniforms.map, image.width / CELL, image.height / CELL);
      if (resized) layout();
      if (still) restart();
    },
    setStill(next) { still = next; restart(); },
    resize(w, h) {
      const ratio = Math.min(view.devicePixelRatio || 1, 2);
      width = w;
      height = h;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      layout();
      restart();
    },
    destroy() {
      view.cancelAnimationFrame(frame);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
