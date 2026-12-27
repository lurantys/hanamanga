/// <reference types="@webgpu/types" />
import type { Anime4KPipeline } from "anime4k-webgpu";
import { BENCHMARK, type Plan, type UpscaleTier } from "@/lib/anime/upscale";

/**
 * Anime4K on the viewer's own graphics chip through WebGPU. Every video frame
 * is copied to the GPU, sharpened, enlarged and drawn on a canvas above the
 * video. Nothing is uploaded, and the server does no work.
 */
type Models = typeof import("anime4k-webgpu");

export const canUpscale = () =>
  typeof navigator !== "undefined" && "gpu" in navigator && "requestVideoFrameCallback" in HTMLVideoElement.prototype;

export class NoGraphicsChip extends Error {}

async function openDevice() {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  // The fallback adapter is the processor pretending to be a graphics chip.
  if (!adapter || adapter.info?.isFallbackAdapter) throw new NoGraphicsChip();
  return adapter.requestDevice();
}

const frameTexture = (device: GPUDevice, width: number, height: number) => device.createTexture({
  size: [width, height], format: "rgba16float",
  usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
});

function chain(models: Models, device: GPUDevice, input: GPUTexture, tier: UpscaleTier, passes: number): Anime4KPipeline[] {
  const list: Anime4KPipeline[] = [];
  const add = (Model: new (o: { device: GPUDevice; inputTexture: GPUTexture }) => Anime4KPipeline) => {
    list.push(new Model({ device, inputTexture: list.at(-1)?.getOutputTexture() ?? input }));
  };
  const { CNNM, CNNVL, CNNUL, CNNx2M, CNNx2VL, CNNx2UL } = models;
  // Restore (undo compression blur), then double the size.
  const steps = { light: [CNNx2M], balanced: [CNNM, CNNx2M], high: [CNNVL, CNNx2VL], ultra: [CNNUL, CNNx2UL] }[tier];
  steps.forEach(add);
  if (passes > 1) add(CNNx2M);
  return list;
}

/**
 * The library compiles its shaders in a way that freezes the page, for seconds
 * with the big models. Hand it stand-ins, compile in the background, and swap
 * the real ones in when drawing.
 */
async function build(device: GPUDevice, make: (device: GPUDevice) => Anime4KPipeline[]) {
  const real = new Map<object, GPUComputePipeline | GPURenderPipeline>();
  const jobs: Promise<void>[] = [];
  const later = (compile: () => Promise<GPUComputePipeline | GPURenderPipeline>) => {
    const standIn = {};
    jobs.push(compile().then((pipeline) => { real.set(standIn, pipeline); }));
    return standIn;
  };
  const swap = <T extends object>(target: T, replace: Record<string, unknown>): T => new Proxy(target, {
    get(_, key) {
      if (typeof key === "string" && key in replace) return replace[key];
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const models = make(swap(device, {
    createComputePipeline: (d: GPUComputePipelineDescriptor) => later(() => device.createComputePipelineAsync(d)),
    createRenderPipeline: (d: GPURenderPipelineDescriptor) => later(() => device.createRenderPipelineAsync(d)),
  }));
  await Promise.all(jobs);
  const withReal = <P extends GPUComputePassEncoder | GPURenderPassEncoder>(pass: P) => swap(pass, {
    setPipeline: (p: object) => (pass.setPipeline as (p: unknown) => void)(real.get(p) ?? p),
  });
  return {
    output: models.at(-1)!.getOutputTexture(),
    encode(encoder: GPUCommandEncoder) {
      const wrapped = swap(encoder, {
        beginComputePass: (d?: GPUComputePassDescriptor) => withReal(encoder.beginComputePass(d)),
        beginRenderPass: (d: GPURenderPassDescriptor) => withReal(encoder.beginRenderPass(d)),
      });
      models.forEach((model) => model.pass(wrapped));
    },
  };
}

/** Milliseconds this device needs for one BENCHMARK frame. */
export async function benchmark(): Promise<number> {
  const [models, device] = await Promise.all([import("anime4k-webgpu"), openDevice()]);
  try {
    const input = frameTexture(device, BENCHMARK.width, BENCHMARK.height);
    const work = await build(device, (d) => chain(models, d, input, "balanced", 1));
    const run = async (frames: number) => {
      const start = performance.now();
      for (let i = 0; i < frames; i++) {
        const encoder = device.createCommandEncoder();
        work.encode(encoder);
        device.queue.submit([encoder.finish()]);
      }
      await device.queue.onSubmittedWorkDone();
      return (performance.now() - start) / frames;
    };
    // Chips idle at a low speed: warm up first, and stop early on slow ones.
    const first = Math.min(await run(1), await run(2));
    if (first > 60) return first;
    await run(12);
    return Math.min(await run(12), await run(12));
  } finally {
    device.destroy();
  }
}

const DRAW = /* wgsl */ `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var smooth_: sampler;
struct Out { @builtin(position) at: vec4f, @location(0) uv: vec2f };
@vertex fn vertex(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Out(vec4f(p * vec2f(2, -2) + vec2f(-1, 1), 0, 1), p);
}
@fragment fn fragment(in: Out) -> @location(0) vec4f {
  return vec4f(textureSample(picture, smooth_, in.uv).rgb, 1);
}`;

export type UpscalerOptions = {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  tier: UpscaleTier;
  plan: Plan;
  signal: AbortSignal;
  /** The first upscaled frame is on the canvas. */
  onStart: () => void;
  /** The device can't keep up. Called once. */
  onSlow: () => void;
  onError: (error: unknown) => void;
};

/** How many frames to judge smoothness over, and the share that must be drawn. */
const WINDOW = 72;
const SMOOTH = 0.85;

/** Runs until `signal` aborts, which also frees all graphics memory. */
export async function startUpscaler({ video, canvas, tier, plan, signal, onStart, onSlow, onError }: UpscalerOptions): Promise<void> {
  const [models, device] = await Promise.all([import("anime4k-webgpu"), openDevice()]);
  let callback = 0;
  const stop = () => { video.cancelVideoFrameCallback(callback); device.destroy(); };
  if (signal.aborted) return stop();
  signal.addEventListener("abort", stop, { once: true });
  const fail = (error: unknown) => { if (!signal.aborted) onError(error); };
  void device.lost.then((info) => fail(new Error(info.message || "Graphics device lost")));
  device.addEventListener("uncapturederror", (event) => fail(event.error));

  const { videoWidth: width, videoHeight: height } = video;
  const input = frameTexture(device, width, height);
  const work = await build(device, (d) => chain(models, d, input, tier, plan.passes));
  if (signal.aborted) return;

  canvas.width = plan.output.width;
  canvas.height = plan.output.height;
  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("No WebGPU canvas");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });
  const shader = device.createShaderModule({ code: DRAW });
  const draw = await device.createRenderPipelineAsync({
    layout: "auto", vertex: { module: shader, entryPoint: "vertex" }, fragment: { module: shader, entryPoint: "fragment", targets: [{ format }] },
  });
  if (signal.aborted) return;
  const bindings = device.createBindGroup({
    layout: draw.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: work.output.createView() },
      { binding: 1, resource: device.createSampler({ magFilter: "linear", minFilter: "linear" }) },
    ],
  });

  const copy = async () => {
    try {
      device.queue.copyExternalImageToTexture({ source: video }, { texture: input }, [width, height]);
    } catch (error) {
      // Some browsers can't read a <video> directly. A video from a site that forbids reading fails both ways.
      if (error instanceof DOMException && error.name === "SecurityError") throw error;
      const image = await createImageBitmap(video);
      device.queue.copyExternalImageToTexture({ source: image }, { texture: input }, [width, height]);
      image.close();
    }
  };

  let started = false;
  let running = 0;
  const render = async () => {
    // The stream just switched resolution: a restart with the new size follows.
    if (video.videoWidth !== width || video.videoHeight !== height) return;
    running++;
    try {
      await copy();
      if (signal.aborted) return;
      const encoder = device.createCommandEncoder();
      work.encode(encoder);
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store" }] });
      pass.setPipeline(draw);
      pass.setBindGroup(0, bindings);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
      if (!started && !signal.aborted) { started = true; onStart(); }
    } catch (error) {
      fail(error);
    } finally {
      running--;
    }
  };

  // Compares frames drawn with frames the video had. Pauses, seeks and hidden tabs start over.
  let mark: { shown: number; dropped: number; drawn: number; at: number } | null = null;
  let last = 0;
  let drawn = 0;
  let slow = false;
  let settled = 0;
  const judge = (now: number, shown: number) => {
    const dropped = video.getVideoPlaybackQuality?.().droppedVideoFrames ?? 0;
    const steady = now - last < 1000 && !document.hidden && !video.seeking && video.playbackRate <= 1;
    last = now;
    if (!steady) { mark = null; settled = now + 1500; return; }
    if (now < settled) return;
    if (!mark) { mark = { shown, dropped, drawn, at: now }; return; }
    const had = shown - mark.shown + dropped - mark.dropped;
    if (had < WINDOW) return;
    if ((drawn - mark.drawn) / had < SMOOTH && !slow) { slow = true; onSlow(); }
    mark = null;
  };

  const onFrame: VideoFrameRequestCallback = (now, { presentedFrames }) => {
    if (signal.aborted) return;
    callback = video.requestVideoFrameCallback(onFrame);
    // Never queue up frames: skipping one beats falling behind the sound.
    if (running < 2) { drawn++; void render(); }
    judge(now, presentedFrames);
  };
  callback = video.requestVideoFrameCallback(onFrame);
  // A paused video sends no new frame: draw the one on screen.
  if (video.paused && video.readyState >= 2) void render();
}
