import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, animate, useAnimationFrame } from "framer-motion";

/* ───────────── 설정: 여기만 고치면 됩니다 ───────────── */
const LANTERN_SRC = "/images/lantern.png"; // 내 연등 이미지 경로
const MAX_LENGTH = 50;        // 소원 최대 글자 수
const RIVER_SIZE_MIN = 0.04;  // 강 위 연등 반지름 = 화면 너비 × 이 값 (가장 작은 연등)
const RIVER_SIZE_MAX = 0.058; // (가장 큰 연등)
const MAX_ZOOM = 6;           // 최대 확대 배율
const TEXT_ZOOM = 2.5;        // 이 배율 이상 확대하면 소원 문구가 보임
const BOUNCE = 0.6;           // 부딪혔을 때 튕기는 정도 (0 ~ 1)
const SEND_MS = 1500;         // 연등을 날려 보내는 연출 시간(ms)
/* ──────────────────────────────────────────────────── */

const TEXT_RES = 6; // 강 위 문구를 선명하게 그리기 위한 내부 배율
const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const loop = (duration) => ({
  duration,
  repeat: Infinity,
  repeatType: "mirror",
  ease: "easeInOut",
});

// 요소의 크기를 재는 훅
function useElementSize() {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/* ───────────── 연등 이미지 (실패 시 CSS 대체 구체) ───────────── */
function LanternVisual({ imgOk, shadow }) {
  const filter = shadow
    ? "drop-shadow(0 0 16px rgba(255,140,30,0.45))"
    : undefined;
  return imgOk ? (
    <img
      src={LANTERN_SRC}
      alt=""
      draggable={false}
      className="absolute inset-0 w-full h-full object-contain select-none pointer-events-none"
      style={{ filter }}
    />
  ) : (
    <div
      className="absolute inset-0 rounded-full"
      style={{
        filter,
        background:
          "radial-gradient(closest-side, #FFF54A 0%, #FFD93B 20%, #FFB52E 48%, #FFA228 80%, rgba(255,162,40,0.8) 90%, rgba(255,162,40,0) 100%)",
      }}
    />
  );
}

/* ───────────── 소원 문구 (가로쓰기 고딕) ───────────── */
function WishText({ text, size, animated }) {
  const chars = Array.from(text).slice(0, MAX_LENGTH);
  const len = chars.length;
  const fontSize = size * (len <= 10 ? 0.125 : len <= 20 ? 0.1 : len <= 35 ? 0.08 : 0.068);
  return (
    <span
      style={{
        display: "block",
        maxWidth: size * 0.68,
        textAlign: "center",
        fontSize,
        fontWeight: 600,
        lineHeight: 1.35,
        letterSpacing: "-0.01em",
        wordBreak: "break-all",
        fontFamily: "'Spoqa Han Sans Neo', sans-serif",
        color: "#5A2A00",
        textShadow:
          "0 0 0.18em rgba(255,255,225,0.95), 0 0 0.45em rgba(255,240,170,0.9)",
      }}
    >
      {animated
        ? chars.map((ch, i) => (
            // 한 글자씩 번지듯 써지는 연출
            <motion.span
              key={i}
              className="inline-block"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
            >
              {ch === " " ? "\u00A0" : ch}
            </motion.span>
          ))
        : chars.join("")}
    </span>
  );
}
/* ───────────── 강 위의 작은 연등 1개 ───────────── */
const RiverLantern = React.memo(function RiverLantern({ l, d, imgOk, register }) {
  const box = d * TEXT_RES;
  return (
    <div
      ref={(el) => register(l.id, el)}
      className="absolute left-0 top-0"
      style={{ width: d, height: d }}
    >
