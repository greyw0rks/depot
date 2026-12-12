"use client";

import { useEffect, useRef } from "react";

const vertexShader = `
  varying vec2 point;
  void main() {
    point = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = `
  uniform float seconds;
  uniform float aspect;
  uniform vec2 cursor;
  varying vec2 point;

  void main() {
    vec2 p = point - vec2(.51, .52);
    p.x *= aspect;
    p -= cursor * .045;

    float bend = p.y + .10 * sin(p.x * 3.1 - seconds * .53)
      + .095 * sin(p.x * 1.8 + seconds * .32);
    float fold = .10 * sin(p.x * 3.4 + seconds * .22);
    float ribbon = exp(-9.0 * abs(bend - fold));
    float highlight = exp(-105.0 * abs(bend - fold + .021));
    float second = exp(-12.0 * abs(bend + .155 + .045 * sin(p.x * 4.0 + seconds * .32)));
    float fade = smoothstep(.0, .24, point.x) * (1.0 - smoothstep(.74, 1.0, point.x));
    fade *= smoothstep(.0, .24, point.y) * (1.0 - smoothstep(.71, 1.0, point.y));
    vec3 mint = vec3(.70, 1.0, .86);
    vec3 lilac = vec3(.80, .74, 1.0);
    vec3 color = mix(mint, lilac, smoothstep(.22, .83, point.x));
    color = mix(color, vec3(1.0), highlight * .70);
    gl_FragColor = vec4(color, fade * min(.77, ribbon * .39 + second * .29 + highlight * .47));
  }
`;

export function AmbientScene({ className = "" }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let dispose: (() => void) | undefined;
    let generation = 0;

    const syncMotion = async () => {
      const request = ++generation;
      dispose?.();
      dispose = undefined;
      if (motion.matches) return;

      try {
        const context = element.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "low-power" });
        if (!context) return;
        const { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer } = await import("three");
        if (request !== generation || motion.matches) return;

        const renderer = new WebGLRenderer({ canvas: element, context, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        renderer.setClearColor(0, 0);
        const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2);
        camera.position.z = 1;
        const scene = new Scene();
        const geometry = new PlaneGeometry(2, 2);
        const uniforms = { seconds: { value: 0 }, aspect: { value: 1 }, cursor: { value: new Vector2() } };
        const material = new ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false });
        const surface = new Mesh(geometry, material);
        scene.add(surface);

        let frame = 0;
        let last = 0;
        let visible = false;
        let lost = false;
        const target = new Vector2();
        const start = performance.now();
        const host = element.parentElement ?? element;

        function draw(time: number) {
          frame = 0;
          if (!visible || document.hidden || lost) return;
          if (time - last >= 1000 / 30) {
            last = time;
            uniforms.seconds.value = (time - start) / 1000;
            uniforms.cursor.value.lerp(target, .075);
            renderer.render(scene, camera);
          }
          frame = requestAnimationFrame(draw);
        }

        function updatePlayback() {
          if (visible && !document.hidden && !lost) {
            if (!frame) frame = requestAnimationFrame(draw);
          } else {
            cancelAnimationFrame(frame);
            frame = 0;
          }
        }

        const size = new ResizeObserver(([entry]) => {
          const { width, height } = entry.contentRect;
          if (!width || !height) return;
          uniforms.aspect.value = width / height;
          renderer.setSize(width, height, false);
        });
        const intersection = new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          updatePlayback();
        });
        const pointer = (event: PointerEvent) => {
          if (event.pointerType !== "mouse") return;
          const rect = host.getBoundingClientRect();
          target.set((event.clientX - rect.left) / rect.width - .5, .5 - (event.clientY - rect.top) / rect.height);
        };
        const reset = () => target.set(0, 0);
        const contextLost = (event: Event) => {
          event.preventDefault();
          lost = true;
          updatePlayback();
        };
        const contextRestored = () => { lost = false; updatePlayback(); };

        size.observe(element);
        intersection.observe(element);
        host.addEventListener("pointermove", pointer);
        host.addEventListener("pointerleave", reset);
        element.addEventListener("webglcontextlost", contextLost);
        element.addEventListener("webglcontextrestored", contextRestored);
        document.addEventListener("visibilitychange", updatePlayback);
        dispose = () => {
          cancelAnimationFrame(frame);
          size.disconnect();
          intersection.disconnect();
          host.removeEventListener("pointermove", pointer);
          host.removeEventListener("pointerleave", reset);
          element.removeEventListener("webglcontextlost", contextLost);
          element.removeEventListener("webglcontextrestored", contextRestored);
          document.removeEventListener("visibilitychange", updatePlayback);
          geometry.dispose();
          material.dispose();
          renderer.clear();
          renderer.dispose();
        };
      } catch {
        // The CSS gradient remains visible when WebGL is unavailable.
      }
    };

    void syncMotion();
    motion.addEventListener("change", syncMotion);
    return () => {
      generation++;
      motion.removeEventListener("change", syncMotion);
      dispose?.();
    };
  }, []);

  return <canvas aria-hidden="true" className={"ambient-scene " + className} ref={canvas} />;
}
