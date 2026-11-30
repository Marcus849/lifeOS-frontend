import { useEffect, useRef } from "react";
import FogNarration from "./FogNarration";
import "./FogWorldTest.css";

type FogLayer = {
  scale: number;
  speedX: number;
  speedY: number;
  parallax: number;
  opacity: number;
  shade: number;
  seed: number;
};

// Each field has its own scale and drift, giving the fog depth without separate cloud sprites.
const fogLayers: FogLayer[] = [
  { scale: 2.1, speedX: 0.024, speedY: -0.012, parallax: 0.2, opacity: 0.34, shade: 92, seed: 17 },
  { scale: 3.2, speedX: -0.044, speedY: 0.022, parallax: 0.55, opacity: 0.45, shade: 119, seed: 43 },
  { scale: 4.4, speedX: 0.07, speedY: 0.036, parallax: 1, opacity: 0.55, shade: 146, seed: 89 },
];

function hashNoise(x: number, y: number, seed: number) {
  let value = Math.imul(x ^ seed, 0x45d9f3b);
  value = Math.imul(value ^ y, 0x45d9f3b);
  value = (value ^ (value >>> 16)) >>> 0;
  return value / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  // Quintic interpolation removes visible slope changes at the underlying grid cells.
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hashNoise(x0, y0, seed);
  const b = hashNoise(x0 + 1, y0, seed);
  const c = hashNoise(x0, y0 + 1, seed);
  const d = hashNoise(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;
  return top + (bottom - top) * sy;
}

function fbm(x: number, y: number, seed: number) {
  return (
    smoothNoise(x, y, seed) * 0.55 +
    smoothNoise(x * 2.03 + 7.1, y * 2.03 - 3.7, seed + 11) * 0.28 +
    smoothNoise(x * 4.07 - 2.4, y * 4.07 + 9.2, seed + 23) * 0.12 +
    smoothNoise(x * 8.11 + 4.6, y * 8.11 - 6.3, seed + 37) * 0.05
  );
}

function paintFogField(
  ctx: CanvasRenderingContext2D,
  image: ImageData,
  time: number,
  cameraX: number,
  cameraY: number,
) {
  const { width, height, data } = image;
  for (let py = 0; py < height; py++) {
    const v = py / height;
    const proximity = 0.58 + v * 0.42;

    for (let px = 0; px < width; px++) {
      const u = px / width;
      let transmittance = 1;
      let scatteredLight = 0;

      for (const layer of fogLayers) {
        // Keep the field close to isotropic so it forms broad mist instead of directional bands.
        const x = (u * layer.scale * 0.88 + time * layer.speedX + cameraX * 0.0018 * layer.parallax) * 2.1;
        const y = (v * layer.scale + time * layer.speedY + cameraY * 0.0018 * layer.parallax) * 2.1;
        const warpX = (smoothNoise(x * 0.42 + 13.4 + time * 0.009, y * 0.42 - time * 0.005, layer.seed + 31) - 0.5) * 1.2;
        const warpY = (smoothNoise(x * 0.42 - 8.2 - time * 0.007, y * 0.42 + time * 0.008, layer.seed + 67) - 0.5) * 1.2;
        const broad = fbm(x + warpX, y + warpY, layer.seed);
        const detail = fbm(x * 1.55 + warpX, y * 1.55 + warpY, layer.seed + 101);
        const field = broad * 0.68 + detail * 0.32;
        // Isotropic fine noise adds detail without the diagonal streaks caused by a one-axis spray field.
        const fine = fbm(x * 2.6 + time * 0.025, y * 2.6 - time * 0.018, layer.seed + 211);
        // Keep the field continuous: noise gently modulates a steady haze instead of cutting it into patches.
        const cloudDensity = 0.35 + (field - 0.5) * 0.24 + (fine - 0.5) * 0.035;
        const fogAlpha = cloudDensity * layer.opacity;
        const visibleAlpha = fogAlpha * transmittance;
        scatteredLight += visibleAlpha * layer.shade * proximity;
        transmittance *= 1 - fogAlpha;
      }

      const index = (py * width + px) * 4;
      const opacity = 1 - transmittance;
      const shade = opacity > 0 ? scatteredLight / opacity : 0;
      data[index] = shade;
      data[index + 1] = shade * 1.01;
      data[index + 2] = shade * 1.02;
      data[index + 3] = Math.round(opacity * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
}

export default function FogWorldTest({ showNarration = true, onNarrationComplete }: { showNarration?: boolean; onNarrationComplete?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef({ x: 0, y: 0, targetX: 0, targetY: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !ctx) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let fogImage: ImageData | null = null;
    let lastFogUpdate = -Infinity;

    const fogCanvas = document.createElement("canvas");
    const fogCtx = fogCanvas.getContext("2d");
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.6);
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (fogCtx) {
        fogCanvas.width = Math.max(192, Math.min(640, Math.ceil(width / 3.2)));
        fogCanvas.height = Math.max(144, Math.min(400, Math.ceil(height / 3.2)));
        fogImage = fogCtx.createImageData(fogCanvas.width, fogCanvas.height);
        lastFogUpdate = -Infinity;
      }
    };
    const render = (time: number) => {
      const camera = cameraRef.current;
      const seconds = time * 0.001;
      // Slow, smooth noise-driven camera drift recreates the changing parallax of a gentle drag.
      camera.targetX = (fbm(seconds * 0.012, 2.7, 311) - 0.5) * 440;
      camera.targetY = (fbm(seconds * 0.009, 8.4, 719) - 0.5) * 260;
      camera.x += (camera.targetX - camera.x) * 0.035;
      camera.y += (camera.targetY - camera.y) * 0.035;
      ctx.fillStyle = "#050708";
      ctx.fillRect(0, 0, width, height);

      if (fogCtx && fogImage) {
        if (time - lastFogUpdate >= 40) {
          paintFogField(fogCtx, fogImage, time * 0.001, camera.x, camera.y);
          lastFogUpdate = time;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(fogCanvas, 0, 0, width, height);
      }
      frame = requestAnimationFrame(render);
    };

    resize();
    window.addEventListener("resize", resize);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    frame = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      resizeObserver.disconnect();
    };
  }, []);

  return (
    <main className="fog-world-test">
      <canvas ref={canvasRef} aria-hidden="true" />
      {showNarration && onNarrationComplete && <FogNarration onComplete={onNarrationComplete} />}
    </main>
  );
}
