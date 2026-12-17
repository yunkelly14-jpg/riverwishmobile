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
      <div
        className="wish-glow absolute rounded-full pointer-events-none"
        style={{
          inset: "-35%",
          animationDuration: `${l.glowDur}s`,
          background:
            "radial-gradient(closest-side, rgba(255,150,40,0.5) 0%, rgba(255,170,70,0.26) 48%, rgba(255,190,110,0) 100%)",
        }}
      />
      <LanternVisual imgOk={imgOk} />
      {/* 문구: 평소엔 숨김, 일정 배율 이상 확대하면 나타남 */}
      <div
        className="wish-river-text absolute flex items-center justify-center pointer-events-none"
        style={{
          left: "50%",
          top: "50%",
          width: box,
          height: box,
          marginLeft: -box / 2,
          marginTop: -box / 2,
          transform: `scale(${1 / TEXT_RES})`,
        }}
      >
        <WishText text={l.text} size={box} />
      </div>
    </div>
  );
});

// 기존 연등들과 가장 멀리 떨어진 빈 자리 찾기
function pickEmptySpot(bodies, w, h, r) {
  let best = null;
  for (let i = 0; i < 24; i++) {
    const c = { x: rand(r + 10, w - r - 10), y: rand(h * 0.1, h * 0.86) };
    const d = bodies.reduce((min, b) => {
      const bx = b.arriving ? b.tx : b.x;
      const by = b.arriving ? b.ty : b.y;
      return Math.min(min, Math.hypot(bx - c.x, by - c.y));
    }, Infinity);
    if (!best || d > best.d) best = { ...c, d };
  }
  return best;
}

/* ───────────── 장면 2: 강 구경하기 (물리 + 확대/이동) ───────────── */
function River({ lanterns, active, imgOk, onBack }) {
  const [viewportRef, size] = useElementSize();
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const activeRef = useRef(active);
  activeRef.current = active;

  const worldRef = useRef(null);
  const bodiesRef = useRef([]);        // 물리 계산용 연등 목록
  const elsRef = useRef(new Map());    // 연등 DOM 요소
  const view = useRef({ zoom: 1, x: 0, y: 0 });
  const pointers = useRef(new Map());
  const [textVisible, setTextVisible] = useState(false);

  const register = useCallback((id, el) => {
    if (el) {
      elsRef.current.set(id, el);
      if (!el.style.transform) el.style.transform = "translate(-9999px, -9999px)";
    } else {
      elsRef.current.delete(id);
    }
  }, []);

  /* ── 확대/이동 ── */
  const applyView = useCallback(() => {
    const v = view.current;
    const { w, h } = sizeRef.current;
    v.zoom = clamp(v.zoom, 1, MAX_ZOOM);
    v.x = clamp(v.x, w * (1 - v.zoom), 0);
    v.y = clamp(v.y, h * (1 - v.zoom), 0);
    const el = worldRef.current;
    if (!el) return;
    el.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
    el.style.setProperty(
      "--wish-o",
      String(clamp((v.zoom - (TEXT_ZOOM - 0.5)) / 0.5, 0, 1))
    );
    setTextVisible(v.zoom >= TEXT_ZOOM);
  }, []);

  const zoomTo = useCallback(
    (nextZoom, cx, cy) => {
      const v = view.current;
      const z = clamp(nextZoom, 1, MAX_ZOOM);
      const wx = (cx - v.x) / v.zoom;
      const wy = (cy - v.y) / v.zoom;
      v.zoom = z;
      v.x = cx - wx * z;
      v.y = cy - wy * z;
      applyView();
    },
    [applyView]
  );

  // + / − 버튼: 화면 중앙 기준으로 부드럽게 확대·축소
  const zoomBy = (factor) => {
    const { w, h } = sizeRef.current;
    const from = view.current.zoom;
    const to = clamp(from * factor, 1, MAX_ZOOM);
    animate(from, to, {
      duration: 0.35,
      ease: "easeOut",
      onUpdate: (z) => zoomTo(z, w / 2, h / 2),
    });
  };

  const localPoint = (e) => {
    const rect = viewportRef.current.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, localPoint(e));
  };

  const onPointerMove = (e) => {
    const ps = pointers.current;
    if (!ps.has(e.pointerId)) return;
    const prev = ps.get(e.pointerId);
    const cur = localPoint(e);
    const v = view.current;

    if (ps.size === 1) {
      // 한 손가락(또는 마우스) 드래그: 이동
      v.x += cur.x - prev.x;
      v.y += cur.y - prev.y;
      ps.set(e.pointerId, cur);
      applyView();
    } else if (ps.size === 2) {
      // 두 손가락: 확대/축소 + 이동
      let other = null;
      ps.forEach((p, id) => {
        if (id !== e.pointerId) other = p;
      });
      const prevDist = Math.hypot(prev.x - other.x, prev.y - other.y);
      const curDist = Math.hypot(cur.x - other.x, cur.y - other.y);
      const prevMid = { x: (prev.x + other.x) / 2, y: (prev.y + other.y) / 2 };
      const curMid = { x: (cur.x + other.x) / 2, y: (cur.y + other.y) / 2 };
      ps.set(e.pointerId, cur);
      v.x += curMid.x - prevMid.x;
      v.y += curMid.y - prevMid.y;
      zoomTo(prevDist > 0 ? (v.zoom * curDist) / prevDist : v.zoom, curMid.x, curMid.y);
    }
  };

  const onPointerEnd = (e) => {
    pointers.current.delete(e.pointerId);
  };

  // 마우스 휠 확대/축소
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomTo(
        view.current.zoom * Math.exp(-e.deltaY * 0.0015),
        e.clientX - rect.left,
        e.clientY - rect.top
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewportRef, zoomTo]);

  useEffect(() => {
    applyView();
  }, [size, applyView]);

  /* ── 새 연등: 화면 아래에서 등장해 빈 자리로 올라감 ── */
  useEffect(() => {
    const { w, h } = sizeRef.current;
    if (!w) return;
    const bodies = bodiesRef.current;
    const known = new Set(bodies.map((b) => b.id));
    let added = false;
    lanterns.forEach((l) => {
      if (known.has(l.id)) return;
      const r = l.ratio * w;
      const spot = pickEmptySpot(bodies, w, h, r);
      bodies.push({
        id: l.id,
        ratio: l.ratio,
        r,
        x: w / 2,
        y: h + r * 2,
        vx: 0,
        vy: 0,
        tx: spot.x,
        ty: spot.y,
        arriving: true,
        age: 0,
        heading: rand(0, Math.PI * 2),
        f1: rand(0.9, 1.5),
        f2: rand(1.4, 2.2),
        f3: rand(0.7, 1.2),
        p1: rand(0, 6.28),
        p2: rand(0, 6.28),
        p3: rand(0, 6.28),
      });
      added = true;
    });
    if (added) {
      // 새 연등이 보이도록 전체 보기로 되돌림
      view.current = { zoom: 1, x: 0, y: 0 };
      applyView();
    }
  }, [lanterns, size.w, applyView]);

  /* ── 물리 엔진: 매 프레임 실행 ── */
  useAnimationFrame((t, delta) => {
    if (!activeRef.current) return;
    const { w: W, h: H } = sizeRef.current;
    if (!W) return;
    const dt = Math.min(delta, 34) / 1000;
    const time = t / 1000;
    const bodies = bodiesRef.current;
    const n = bodies.length;
    const drift = W * 0.02;
    const gap = W * 0.012;

    // 1) 힘 적용 + 이동
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      b.r = b.ratio * W;
      if (b.arriving) {
        // 목표 자리까지 천천히 끌려감
        b.vx += ((b.tx - b.x) * 1.0 - b.vx * 2.0) * dt;
        b.vy += ((b.ty - b.y) * 1.0 - b.vy * 2.0) * dt;
        b.age += dt;
        if (Math.hypot(b.tx - b.x, b.ty - b.y) < 6 || b.age > 9) b.arriving = false;
      } else {
        // 물결에 떠밀리듯 느리게 표류
        b.heading += (Math.random() - 0.5) * 2.4 * dt;
        b.vx += Math.cos(b.heading) * drift * dt;
        b.vy += Math.sin(b.heading) * drift * 0.6 * dt;
        const damp = Math.exp(-0.9 * dt);
        b.vx *= damp;
        b.vy *= damp;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }

    // 2) 충돌: 겹치면 밀어내고 서로 튕김
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = bodies[i];
          const b = bodies[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const min = a.r + b.r + gap;
          const d2 = dx * dx + dy * dy;
          if (d2 >= min * min) continue;
          const dist = Math.sqrt(d2);
          let len = dist;
          if (len < 0.001) {
            dx = Math.random() - 0.5;
            dy = Math.random() - 0.5;
            len = Math.hypot(dx, dy) || 1;
          }
          const nx = dx / len;
          const ny = dy / len;
          const ma = a.r * a.r;
          const mb = b.r * b.r;
          const sum = ma + mb;
          const overlap = min - dist;
          a.x -= nx * overlap * (mb / sum);
          a.y -= ny * overlap * (mb / sum);
          b.x += nx * overlap * (ma / sum);
          b.y += ny * overlap * (ma / sum);
          const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (vn < 0) {
            const imp = (-(1 + BOUNCE) * vn) / (1 / ma + 1 / mb);
            a.vx -= (imp / ma) * nx;
            a.vy -= (imp / ma) * ny;
            b.vx += (imp / mb) * nx;
            b.vy += (imp / mb) * ny;
          }
        }
      }
    }

    // 3) 화면 가장자리 + 그리기
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.x < b.r) {
        b.x = b.r;
        if (b.vx < 0) b.vx *= -0.4;
      }
      if (b.x > W - b.r) {
        b.x = W - b.r;
        if (b.vx > 0) b.vx *= -0.4;
      }
      if (b.y < b.r) {
        b.y = b.r;
        if (b.vy < 0) b.vy *= -0.4;
      }
      if (!b.arriving && b.y > H - b.r) {
        b.y = H - b.r;
        if (b.vy > 0) b.vy *= -0.4;
      }

      const el = elsRef.current.get(b.id);
      if (!el) continue;
      // 제자리에서 둥둥 떠 있는 일렁임
      const ox = Math.sin(time * b.f1 + b.p1) * b.r * 0.07;
      const oy = Math.cos(time * b.f2 + b.p2) * b.r * 0.1;
      const rot = Math.sin(time * b.f3 + b.p3) * 5;
      el.style.transform = `translate(${(b.x - b.r + ox).toFixed(2)}px, ${(
        b.y - b.r + oy
      ).toFixed(2)}px) rotate(${rot.toFixed(2)}deg)`;
    }
  });

  const hint =
    lanterns.length === 0
      ? "아직 띄운 연등이 없어요"
      : textVisible
      ? ""
      : "확대하면 소원이 보여요";

  return (
    <div className="absolute inset-0">
      {/* 확대/이동이 되는 강 */}
      <div
        ref={viewportRef}
        className="absolute inset-0 overflow-hidden select-none"
        style={{ touchAction: "none", cursor: "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <div
          ref={worldRef}
          className="absolute left-0 top-0"
          style={{ width: size.w, height: size.h, transformOrigin: "0 0" }}
        >
          {lanterns.map((l) => (
            <RiverLantern
              key={l.id}
              l={l}
              d={l.ratio * size.w * 2}
              imgOk={imgOk}
              register={register}
            />
          ))}
        </div>
      </div>

      {/* 소원 쓰기 화면으로 돌아가기 */}
      <button
        type="button"
        onClick={onBack}
        className="absolute left-4 top-4 rounded-full border border-orange-200 bg-white px-4 py-2 text-sm font-medium text-orange-500 shadow-sm"
      >
        ← 소원 쓰기
      </button>

      {/* 확대 / 축소 버튼 */}
      <div className="absolute right-4 bottom-6 flex flex-col gap-2">
        <button
          type="button"
          aria-label="확대"
          onClick={() => zoomBy(1.6)}
          className="h-11 w-11 rounded-full border border-orange-200 bg-white text-xl text-orange-500 shadow-sm"
        >
          +
        </button>
        <button
          type="button"
          aria-label="축소"
          onClick={() => zoomBy(1 / 1.6)}
          className="h-11 w-11 rounded-full border border-orange-200 bg-white text-xl text-orange-500 shadow-sm"
        >
          −
        </button>
      </div>

      <p className="absolute inset-x-0 bottom-6 text-center text-xs text-gray-300 pointer-events-none">
        {hint}
      </p>
    </div>
  );
}

/* ───────────── 페이지 ───────────── */
export default function WishLanternPage() {
  const [scene, setScene] = useState("write"); // "write" | "river"
  const [wish, setWish] = useState("");
  const [sending, setSending] = useState(false);
  const [lanterns, setLanterns] = useState([]);
  const [imgOk, setImgOk] = useState(false);
  const [stageRef, stage] = useElementSize();
  const inputRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setImgOk(true);
    img.onerror = () => setImgOk(false);
    img.src = LANTERN_SRC;
    return () => clearTimeout(timerRef.current);
  }, []);

  // 페이지를 열 때 다른 사람들이 쓴 소원을 서버에서 불러오기
  useEffect(() => {
    fetch("/api/wishes")
      .then((r) => r.json())
      .then((items) => {
        if (Array.isArray(items)) setLanterns((prev) => [...items, ...prev]);
      })
      .catch(() => {});
  }, []);

  const isWrite = scene === "write";
  const text = Array.from(wish).slice(0, MAX_LENGTH).join("");
  const canLaunch = text.trim().length > 0 && !sending;
  const bigSize = Math.min(stage.w * 0.84, stage.h * 0.8);

  const handleSubmit = (e) => {
    e.preventDefault();
    const finalText = text.trim();
    if (!finalText || sending) return;
    inputRef.current?.blur();
    setSending(true); // 글씨가 사라지고 연등이 작아지며 날아감

    // 서버 저장을 연출과 동시에 시작
    const saving = fetch("/api/wishes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: finalText }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    timerRef.current = setTimeout(async () => {
      const saved = await saving;
      setLanterns((prev) => [
        ...prev,
        saved ?? {
          id: `local-${Date.now()}-${Math.random()}`,
          text: finalText,
          ratio: rand(RIVER_SIZE_MIN, RIVER_SIZE_MAX),
          glowDur: rand(1.8, 3),
        },
      ]);
      setScene("river"); // 장면 전환
      setSending(false);
      setWish("");
    }, SEND_MS);
  };

  // 큰 연등의 상태별 모션: 날려 보내기 / 등장 / 숨김
  const lanternAnim = sending
    ? {
        scale: 0.1,
        y: -(stage.h * 0.5 + 80),
        opacity: 0,
        transition: {
          delay: 0.35,
          duration: 1.1,
          ease: [0.5, 0, 0.9, 0.5],
          opacity: { delay: 1.15, duration: 0.3 },
        },
      }
    : isWrite
    ? {
        scale: 1,
        y: 0,
        opacity: 1,
        transition: { type: "spring", stiffness: 110, damping: 14, delay: 0.5 },
      }
    : { scale: 0.6, y: 30, opacity: 0, transition: { duration: 0 } };

  return (
    <div className="w-full flex justify-center bg-white">
      <style>{`
        @font-face {
          font-family: 'Spoqa Han Sans Neo';
          src: url('/fonts/SpoqaHanSansNeo-Thin.woff2') format('woff2');
          font-weight: 400;
          font-display: swap;
        }
        .wish-screen {
          height: 100vh;
          height: 100dvh;
          width: min(100vw, calc(100vh * 9 / 16));
          width: min(100vw, calc(100dvh * 9 / 16));
        }
        .wish-river-text { opacity: var(--wish-o, 0); }
        .wish-glow { animation: wishGlow 2.4s ease-in-out infinite alternate; }
        @keyframes wishGlow {
          from { opacity: 0.55; transform: scale(0.95); }
          to   { opacity: 1;    transform: scale(1.08); }
        }
      `}</style>

      <div className="wish-screen relative overflow-hidden bg-white">
        {/* ───── 장면 1: 소원 적기 ───── */}
        <motion.div
          className="absolute inset-0 flex flex-col bg-white"
          initial={false}
          animate={{ opacity: isWrite ? 1 : 0 }}
          transition={{ duration: 0.4, delay: isWrite ? 0.4 : 0 }}
          style={{ pointerEvents: isWrite ? "auto" : "none" }}
        >
          <div className="flex justify-end px-4 pt-4">
            <button
              type="button"
              disabled={sending}
              onClick={() => setScene("river")}
              className="rounded-full border border-orange-200 bg-white px-4 py-2 text-sm font-medium text-orange-500 shadow-sm"
            >
              강 구경하기{lanterns.length > 0 ? ` · ${lanterns.length}` : ""} →
            </button>
          </div>

          {/* 큰 연등 + 실시간으로 써지는 소원 */}
          <div
            ref={stageRef}
            className="relative flex-1 min-h-0 flex items-center justify-center"
          >
            <motion.div
              style={{ width: bigSize, height: bigSize }}
              initial={{ scale: 0.6, y: 30, opacity: 0 }}
              animate={lanternAnim}
            >
              <motion.div
                className="relative w-full h-full"
                animate={{ y: [-6, 6], rotate: [-1.5, 1.5] }}
                transition={{ y: loop(3.2), rotate: loop(4.6) }}
              >
                <motion.div
                  className="absolute rounded-full pointer-events-none"
                  style={{
                    inset: "-22%",
                    background:
                      "radial-gradient(closest-side, rgba(255,150,40,0.45) 0%, rgba(255,170,70,0.22) 50%, rgba(255,190,110,0) 100%)",
                  }}
                  animate={{ opacity: [0.55, 1], scale: [0.97, 1.05] }}
                  transition={loop(2.4)}
                />
                <LanternVisual imgOk={imgOk} shadow />
                <motion.div
                  className="absolute inset-0 flex items-center justify-center pointer-events-none"
                  animate={{ opacity: sending ? 0 : 1 }}
                  transition={{ duration: 0.35 }}
                >
                  <WishText text={text} size={bigSize} animated />
                </motion.div>
              </motion.div>
            </motion.div>
          </div>

          {/* 하단 입력 UI */}
          <form
            onSubmit={handleSubmit}
            className="relative z-10 flex items-center gap-2 bg-white px-4 pt-3 pb-5"
          >
            <div className="relative flex-1 min-w-0">
              <input
                ref={inputRef}
                type="text"
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                maxLength={MAX_LENGTH}
                disabled={sending || !isWrite}
                placeholder="소원을 적어 주세요"
                aria-label="소원 입력"
                className="w-full rounded-full border border-orange-200 bg-white py-3 pl-4 pr-14 text-base text-gray-800 placeholder-gray-300 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs text-gray-300 pointer-events-none">
                {Array.from(text).length}/{MAX_LENGTH}
              </span>
            </div>
            <motion.button
              type="submit"
              disabled={!canLaunch}
              whileTap={canLaunch ? { scale: 0.94 } : undefined}
              className={
                "shrink-0 rounded-full px-5 py-3 text-base font-semibold transition-colors " +
                (canLaunch
                  ? "bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-md"
                  : "bg-gray-100 text-gray-300")
              }
            >
              연등 띄우기
            </motion.button>
          </form>
        </motion.div>

        {/* ───── 장면 2: 강 구경하기 ───── */}
        <motion.div
          className="absolute inset-0 bg-white"
          initial={false}
          animate={{ opacity: isWrite ? 0 : 1 }}
          transition={{ duration: 0.4, delay: isWrite ? 0 : 0.4 }}
          style={{ pointerEvents: isWrite ? "none" : "auto" }}
        >
          <River
            lanterns={lanterns}
            active={!isWrite}
            imgOk={imgOk}
            onBack={() => setScene("write")}
          />
        </motion.div>
      </div>
    </div>
  );
}
