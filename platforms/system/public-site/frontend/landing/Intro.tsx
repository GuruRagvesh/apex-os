import { CheckCircle2 } from 'lucide-react';
import { INTRO } from './content';
import { GlowButton } from './GlowButton';
import { IntroWheel } from './IntroWheel';
import { Tilt3D, Float } from './Tilt3D';
import { C, WRAP } from './theme';
import s from './landing.module.css';

export function Intro() {
  return (
    <section id="intro" className="relative overflow-hidden scroll-mt-16">
      <div className={`${WRAP} relative pb-16 pt-8 ${s.heroBox}`}>
        <div className={s.hero}>
        <div className="text-center lg:text-left">
          <h1 className={`${s.heroTitle} font-black tracking-tight`} style={{ color: C.ink }}>
            {INTRO.title[0]}
            <br />
            <span style={{ backgroundImage: `linear-gradient(90deg, ${C.brand}, ${C.brandMid} 45%, ${C.accent})`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              {INTRO.title[1]}
            </span>
          </h1>
          <p className={`mx-auto mt-4 leading-relaxed lg:mx-0 ${s.heroSub}`} style={{ color: C.inkSoft }}>{INTRO.sub}</p>
          <div className="mt-8 flex justify-center lg:ml-6 lg:justify-start">
            <GlowButton href="#contact">{INTRO.primary}</GlowButton>
          </div>
          <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 lg:justify-start">
            {INTRO.proof.map((p) => (
              <li key={p} className="flex items-center gap-2 text-sm" style={{ color: C.ink }}>
                <CheckCircle2 size={15} style={{ color: C.brand }} aria-hidden /> {p}
              </li>
            ))}
          </ul>
        </div>
        <Tilt3D max={7} glare={false} className={`relative mx-auto ${s.heroWheel}`}>
          <Float z={30}>
            <IntroWheel />
          </Float>
        </Tilt3D>
        </div>
      </div>
    </section>
  );
}
