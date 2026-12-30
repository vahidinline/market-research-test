import { Audio } from "@remotion/media";
import React, { useLayoutEffect, useRef, useState } from "react";
import { AbsoluteFill, Composition, Easing, Interactive, Sequence, Still, continueRender, delayRender, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Film, H, MOMENT, ORDER, W, tileRect } from "./engine";
import { START } from "./kit";

const FONT = "VazirmatnV2";
const useFont = () => {
  const [handle] = useState(() => delayRender("Loading Persian font"));
  React.useEffect(() => {
    Promise.all([500, 900].map((w) => new FontFace(FONT, `url(${staticFile(`fonts/vazirmatn-arabic-${w}-normal.woff2`)})`, { weight: String(w) }).load().then((f) => document.fonts.add(f)))).then(() => continueRender(handle));
  }, [handle]);
};
const Stage: React.FC<{ readonly draw: (film: Film, frame: number, t: number) => void }> = ({ draw }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const film = useRef<Film | null>(null);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  useLayoutEffect(() => {
    if (!ref.current) return;
    film.current ??= new Film(ref.current);
    draw(film.current, frame, frame / fps);
  }, [draw, frame, fps]);
  return <canvas ref={ref} width={W} height={H} style={{ width: "100%", height: "100%" }} />;
};
const playFilm = (film: Film, frame: number, t: number) => film.draw(t, frame);

const SHADOW = "0 3px 30px rgba(2,3,10,0.85), 0 0 10px rgba(2,3,10,0.7)";
const base: React.CSSProperties = { position: "absolute", left: 80, right: 80, direction: "rtl", textAlign: "center", fontFamily: `${FONT}, sans-serif`, color: "#fff", lineHeight: 1.3, textShadow: SHADOW };
const EASE = Easing.bezier(0.16, 1, 0.3, 1);
const fade = (f: number, dur: number, instant = false) => interpolate(f, [0, 7, dur - 8, dur], [instant ? 1 : 0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

type LineProps = { readonly from: number; readonly to: number; readonly top: number; readonly size?: number; readonly weight?: 500 | 900; readonly color?: string; readonly instant?: boolean; readonly text: string; readonly accent?: string };
/** Words arrive one after another, following the narrator. */
const Words: React.FC<Omit<LineProps, "from" | "to"> & { readonly dur: number }> = ({ dur, top, size = 64, weight = 900, color = "#fff", instant, text, accent }) => {
  const f = useCurrentFrame();
  let n = 0;
  return (
    <Interactive.Div name={text} style={{ ...base, top, fontSize: size, fontWeight: weight, color, opacity: fade(f, dur, instant) }}>
      {text.split("\n").map((row, r) => (
        <div key={r}>
          {row.split(" ").map((w, i) => {
            const at = instant ? -99 : n++ * 4;
            const hot = accent && w.replace(/[،.؟:]/g, "") === accent;
            return (
              <span key={i} style={{ display: "inline-block", margin: "0 0.13em", color: hot ? "#ffd27a" : undefined, opacity: interpolate(f, [at, at + 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }), translate: `0 ${interpolate(f, [at, at + 14], [38, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE })}px`, filter: `blur(${interpolate(f, [at, at + 8], [8, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}px)` }}>
                {w}
              </span>
            );
          })}
        </div>
      ))}
    </Interactive.Div>
  );
};
const Line: React.FC<LineProps> = ({ from, to, ...rest }) => {
  const { fps } = useVideoConfig();
  const dur = Math.round((to - from) * fps);
  return <Sequence from={Math.round(from * fps)} durationInFrames={dur} layout="none"><Words {...rest} dur={dur} /></Sequence>;
};

type TitleProps = { readonly index: number; readonly name: string; readonly years: string; readonly role: string; readonly color: string };
const TitleCard: React.FC<TitleProps & { readonly dur: number }> = ({ index, name, years, role, color, dur }) => {
  const f = useCurrentFrame();
  const k = interpolate(f, [3, 26], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE });
  return (
    <div style={{ opacity: fade(f, dur) }}>
      <div style={{ position: "absolute", top: 150, left: 0, right: 0, display: "flex", direction: "rtl", justifyContent: "center", gap: 14 }}>
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} style={{ width: i === index ? 62 : 14, height: 14, borderRadius: 7, background: i <= index ? color : "rgba(255,255,255,0.32)", boxShadow: "0 1px 10px rgba(0,0,0,0.6)" }} />)}
      </div>
      <div style={{ ...base, top: 180, fontSize: 138, fontWeight: 900, color, scale: String(1.25 - 0.25 * k), filter: `blur(${(1 - k) * 14}px)` }}>{name}</div>
      <div style={{ ...base, top: 370, fontSize: 44, fontWeight: 500, opacity: interpolate(f, [16, 28], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
        <span style={{ fontWeight: 900 }}>{role}</span><span style={{ margin: "0 20px", opacity: 0.6 }}>|</span>{years}
      </div>
    </div>
  );
};
const Title: React.FC<TitleProps & { readonly from: number; readonly to: number }> = ({ from, to, ...p }) => {
  const { fps } = useVideoConfig();
  const dur = Math.round((to - from) * fps);
  return <Sequence from={Math.round(from * fps)} durationInFrames={dur} layout="none"><TitleCard {...p} dur={dur} /></Sequence>;
};
export const COMPOSERS: Omit<TitleProps, "index">[] = [
  { name: "ویوالدی", years: "۱۶۷۸ تا ۱۷۴۱", role: "نقاش", color: "#fff2a8" },
  { name: "باخ", years: "۱۶۸۵ تا ۱۷۵۰", role: "معمار", color: "#ffd27a" },
  { name: "بتهوون", years: "۱۷۷۰ تا ۱۸۲۷", role: "طوفان", color: "#ff9c88" },
  { name: "شوپن", years: "۱۸۱۰ تا ۱۸۴۹", role: "شاعر", color: "#cfdcff" },
  { name: "موریکونه", years: "۱۹۲۸ تا ۲۰۲۰", role: "قصه‌گو", color: "#ffe0a0" },
  { name: "هانس زیمر", years: "متولد ۱۹۵۷", role: "فضانورد", color: "#bfe0ff" },
];
const TileNames: React.FC = () => {
  const f = useCurrentFrame() / 30;
  return (
    <>
      {COMPOSERS.map((c, i) => {
        const r = tileRect(i);
        const at = 0.15 + i * 0.05;
        return <div key={c.name} style={{ ...base, left: r.x, right: W - r.x - r.w, top: r.y + r.h - 88, fontSize: 50, fontWeight: 900, color: c.color, opacity: interpolate(f, [at + 0.05, at + 0.3, 6.9, 7.2], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>{c.name}</div>;
      })}
    </>
  );
};

const CAP = 1500;
export const SixSignatures: React.FC = () => {
  useFont();
  const { fps } = useVideoConfig();
  const S = START;
  return (
    <AbsoluteFill style={{ backgroundColor: "#04050b" }}>
      <Stage draw={playFilm} />
      <Audio src={staticFile("music-v2.wav")} />
      <Line from={0} to={3.8} top={330} size={124} instant text={"این آهنگ رو\nکی ساخته؟"} />
      <Line from={4.1} to={6.5} top={1370} size={72} text={"چند تا نُت کافیه\nکه بفهمی کار کیه"} />
      <Line from={6.7} to={9.8} top={1370} size={72} text={"آهنگسازها هم امضا دارن\nولی با صدا"} accent="امضا" />
      <Line from={10.2} to={14.6} top={330} size={112} text="یه ملودی ساده" />
      <Line from={11.8} to={14.6} top={1370} size={76} text="بدیمش دست شیش نفر" accent="شیش" />

      <Title index={0} from={S.viv + 0.25} to={S.bach - 0.2} {...COMPOSERS[0]} />
      <Line from={18.6} to={21.9} top={CAP} text={"با ویولن\nباد و بهار می‌کشه"} accent="ویولن" />
      <Line from={22.1} to={25.7} top={CAP} text={"تند، روشن\nپر از پرنده"} accent="پرنده" />

      <Title index={1} from={S.bach + 0.25} to={S.beet - 0.2} {...COMPOSERS[1]} />
      <Line from={28.6} to={32.2} top={CAP} text={"چند ملودی رو\nروی هم می‌چینه"} accent="ملودی" />
      <Line from={32.4} to={36.6} top={CAP} text={"و همه‌چیز\nدقیق جفت می‌شه"} accent="دقیق" />

      <Title index={2} from={S.beet + 0.25} to={S.cho - 0.2} {...COMPOSERS[2]} />
      <Line from={40.6} to={43.1} top={CAP} text={"یه ایده‌ی کوچیک رو\nبرمی‌داره"} accent="کوچیک" />
      <Line from={44} to={47.6} top={CAP} text={"می‌کوبه و\nباهاش می‌جنگه"} accent="می‌جنگه" />

      <Title index={3} from={S.cho + 0.25} to={S.mor - 0.2} {...COMPOSERS[3]} />
      <Line from={51} to={54.6} top={CAP} text={"پیانو براش\nآواز می‌خونه"} accent="آواز" />
      <Line from={55} to={59} top={CAP} text={"آروم، مثل نور ماه\nروی آب"} accent="ماه" />

      <Title index={4} from={S.mor + 0.25} to={S.zim - 0.2} {...COMPOSERS[4]} />
      <Line from={64.6} to={67.2} top={CAP} text="با یه سوت" accent="سوت" />
      <Line from={67.4} to={70.6} top={CAP} text={"می‌برتت\nوسط بیابون"} accent="بیابون" />

      <Title index={5} from={S.zim + 0.25} to={81.6} {...COMPOSERS[5]} />
      <Line from={73.6} to={76.6} top={CAP} text={"یه الگوی ساده رو\nتکرار می‌کنه"} accent="تکرار" />
      <Line from={76.7} to={79.1} top={CAP} text={"لایه به لایه\nبزرگش می‌کنه"} accent="بزرگش" />
      <Line from={79.15} to={81.6} top={CAP} text={"تا توی سینه‌ت\nحسش کنی"} accent="حسش" />

      <Line from={83.3} to={86.5} top={210} size={96} text="نُت‌ها همون بودن" />
      <Line from={86.6} to={90.2} top={210} size={96} text="امضاها فرق داشت" accent="امضاها" />
      <Sequence from={Math.round(83.1 * fps)} durationInFrames={Math.round(7.3 * fps)} layout="none"><TileNames /></Sequence>

      <Line from={91} to={95.8} top={520} size={128} text="امضای تو چیه؟" accent="تو" />
      <Line from={93.2} to={95.8} top={1220} size={60} weight={500} text={"کار کی رو\nتوی چند ثانیه می‌شناسی؟"} />
    </AbsoluteFill>
  );
};

const paintCover = (film: Film) => film.still(() => film.tiles((i) => (i === 0 ? 16.5 : MOMENT[ORDER[i]]), () => 1, () => 0.75));
// Everything that matters stays inside y 240-1680, the 3:4 area shown in the profile grid.
export const CoverV2: React.FC = () => {
  useFont();
  return (
    <AbsoluteFill style={{ backgroundColor: "#04050b" }}>
      <AbsoluteFill style={{ scale: "0.93", translate: "0 85px", maskImage: "linear-gradient(transparent 4%, #000 16%, #000 86%, transparent 97%), linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent)", maskComposite: "intersect" }}><Stage draw={paintCover} /></AbsoluteFill>
      <div style={{ ...base, left: 40, right: 40, top: 296, fontSize: 126, fontWeight: 900, whiteSpace: "nowrap" }}>۱ ملودی، <span style={{ color: "#ffd27a" }}>۶ امضا</span></div>
    </AbsoluteFill>
  );
};
export const SixSignaturesCompositions = () => (
  <>
    <Composition id="SixSignatures" component={SixSignatures} durationInFrames={2880} fps={30} width={W} height={H} />
    <Still id="CoverV2" component={CoverV2} width={W} height={H} />
  </>
);
