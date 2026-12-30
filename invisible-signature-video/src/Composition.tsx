import { Audio } from "@remotion/media";
import React, { useLayoutEffect, useRef, useState } from "react";
import {
  AbsoluteFill, Composition, Easing, Interactive, Sequence, Still, continueRender, delayRender,
  interpolate, staticFile, useCurrentFrame, useVideoConfig,
} from "remotion";
import { GOLD, H, ICE, RED, W, paint, paintCover } from "./art";

const FONT = "VazirmatnVideo";
const useFont = () => {
  const [handle] = useState(() => delayRender("Loading Persian font"));
  React.useEffect(() => {
    Promise.all(
      [500, 900].map((w) =>
        new FontFace(FONT, `url(${staticFile(`fonts/vazirmatn-arabic-${w}-normal.woff2`)})`, { weight: String(w) })
          .load()
          .then((f) => document.fonts.add(f)),
      ),
    ).then(() => continueRender(handle));
  }, [handle]);
};

const Art: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  useLayoutEffect(() => {
    const c = ref.current?.getContext("2d");
    if (c) paint(c, frame / fps);
  }, [frame, fps]);
  return <canvas ref={ref} width={W} height={H} style={{ width: "100%", height: "100%" }} />;
};

type LineProps = {
  readonly from: number; // seconds
  readonly to: number;
  readonly top: number;
  readonly size?: number;
  readonly weight?: 500 | 900;
  readonly color?: string;
  readonly instant?: boolean;
  readonly right?: number;
  readonly children: React.ReactNode;
};
const Words: React.FC<Omit<LineProps, "from" | "to"> & { readonly dur: number }> = ({
  dur, top, size = 62, weight = 500, color = "#fff", instant, right, children,
}) => {
  const f = useCurrentFrame();
  return (
    <Interactive.Div
      name="Text"
      style={{
        position: "absolute", top, left: 80, right: right ?? 80, direction: "rtl",
        textAlign: right === undefined ? "center" : "right",
        fontFamily: `${FONT}, sans-serif`, fontSize: size, fontWeight: weight, lineHeight: 1.35, color,
        textShadow: "0 2px 26px rgba(4,5,12,0.95), 0 0 8px rgba(4,5,12,0.8)",
        opacity: interpolate(f, [0, 9, dur - 8, dur], [instant ? 1 : 0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        translate: interpolate(f, [0, 16], [instant ? "0px 0px" : "0px 26px", "0px 0px"], {
          extrapolateRight: "clamp", easing: Easing.bezier(0.16, 1, 0.3, 1),
        }),
      }}
    >
      {children}
    </Interactive.Div>
  );
};
const Line: React.FC<LineProps> = ({ from, to, ...rest }) => {
  const { fps } = useVideoConfig();
  const dur = Math.round((to - from) * fps);
  return (
    <Sequence from={Math.round(from * fps)} durationInFrames={dur} layout="none">
      <Words {...rest} dur={dur} />
    </Sequence>
  );
};

const CAP = 1520;
const Cursor: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <div style={{
      position: "absolute", top: 1050, left: W / 2 - 4, width: 8, height: 110, borderRadius: 4, background: "#fff",
      opacity: f % 30 < 16 && f < 84 ? 1 : 0,
    }} />
  );
};

export const InvisibleSignature: React.FC = () => {
  useFont();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: "#07080f" }}>
      <Art />
      <Audio src={staticFile("music.wav")} />

      <Line from={0} to={3.9} top={370} size={112} weight={900} instant>این آهنگ رو<br />کی ساخته؟</Line>
      <Line from={1.9} to={4} top={1190} size={66}>با همین چند تا نت فهمیدی؟</Line>

      <Line from={4.7} to={9.6} top={350} size={88} weight={900}>آهنگسازها هم<br />امضا دارن</Line>
      <Line from={6.7} to={9.6} top={1290} size={66}>ولی با صدا امضا می‌کنن</Line>

      <Line from={10.1} to={14.7} top={400} size={88} weight={900}>یه ملودی ساده</Line>
      <Line from={11.9} to={14.7} top={1250} size={66}>بدیمش دست سه نفر</Line>

      <Line from={15.2} to={26} top={190} size={124} weight={900} color={GOLD}>باخ</Line>
      <Line from={17.6} to={21.3} top={CAP}>چند ملودی رو روی هم می‌چینه</Line>
      <Line from={21.3} to={25.8} top={CAP}>و همه‌چیز دقیق جفت می‌شه: <b style={{ color: GOLD, fontWeight: 900 }}>معمار</b></Line>

      <Line from={26.3} to={36.8} top={190} size={124} weight={900} color={RED}>بتهوون</Line>
      <Line from={29.6} to={32.1} top={CAP}>یه ایده‌ی کوچیک رو برمی‌داره</Line>
      <Line from={32.1} to={34.5} top={CAP}>می‌کوبه و باهاش می‌جنگه</Line>
      <Line from={34.5} to={36.8} top={CAP - 20} size={92} weight={900} color={RED}>طوفان</Line>

      <Line from={37.4} to={47.9} top={190} size={124} weight={900} color={ICE}>هانس زیمر</Line>
      <Line from={37.7} to={39.4} top={CAP - 20} size={92} weight={900} color={ICE}>فضا</Line>
      <Line from={39.4} to={42.6} top={CAP}>یه الگوی ساده رو تکرار می‌کنه</Line>
      <Line from={42.6} to={45.4} top={CAP}>لایه‌لایه بزرگش می‌کنه</Line>
      <Line from={45.4} to={47.9} top={CAP}>تا توی سینه‌ت حسش کنی</Line>

      <Line from={49.1} to={54.6} top={395} size={62} weight={900} color={GOLD} right={150}>باخ</Line>
      <Line from={50.9} to={54.6} top={775} size={62} weight={900} color={RED} right={150}>بتهوون</Line>
      <Line from={52.7} to={54.6} top={1155} size={62} weight={900} color={ICE} right={150}>هانس زیمر</Line>
      <Line from={49.1} to={54.6} top={210} size={76} weight={900}>نت‌ها همون بودن</Line>
      <Line from={51.6} to={54.6} top={CAP} size={76} weight={900}>امضاها فرق داشت</Line>

      <Line from={55.5} to={59.7} top={560} size={112} weight={900}>امضای تو چیه؟</Line>
      <Sequence from={56 * fps} durationInFrames={3.5 * fps} layout="none"><Cursor /></Sequence>
      <Line from={57} to={59.7} top={1250} size={56}>کار کی رو توی چند ثانیه می‌شناسی؟</Line>
    </AbsoluteFill>
  );
};

// Text and art stay inside y 240-1680, the area Instagram keeps in the 3:4 profile grid.
export const Cover: React.FC = () => {
  useFont();
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current?.getContext("2d");
    if (c) paintCover(c);
  }, []);
  const text: React.CSSProperties = {
    position: "absolute", left: 60, right: 60, direction: "rtl", textAlign: "center",
    fontFamily: `${FONT}, sans-serif`, fontWeight: 900, color: "#fff", lineHeight: 1.25,
  };
  return (
    <AbsoluteFill>
      <canvas ref={ref} width={W} height={H} />
      <div style={{ ...text, top: 370, fontSize: 178 }}>۳ آهنگساز<br />۱ ملودی</div>
      <div style={{ ...text, top: 1400, fontSize: 82 }}>می‌تونی تشخیص بدی؟</div>
    </AbsoluteFill>
  );
};

export const MyComposition = () => (
  <>
    <Composition id="InvisibleSignature" component={InvisibleSignature} durationInFrames={1800} fps={30} width={W} height={H} />
    <Still id="Cover" component={Cover} width={W} height={H} />
  </>
);
