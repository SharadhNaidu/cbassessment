import { createEngine, type Engine, type Manifest, type Summary } from "../../engine/client.ts";
import wasmUrl from "../../engine/target/wasm32-unknown-unknown/release/engine.wasm?url";

export type SiteManifest = Manifest & Record<"core" | "details", { file: string }>;
export type FirstView = { manifest: SiteManifest; summary: Summary };

export function readFirstView(): FirstView {
  return JSON.parse(document.getElementById("first-view")!.textContent!) as FirstView;
}

async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.arrayBuffer();
}

export async function loadEngine(manifest: SiteManifest): Promise<Engine> {
  const [wasm, core] = await Promise.all([download(wasmUrl), download(`/data/${manifest.core.file}`)]);
  return createEngine(wasm, manifest, new Uint8Array(core));
}

export async function loadDetails(engine: Engine, manifest: SiteManifest): Promise<void> {
  engine.loadDetails(new Uint8Array(await download(`/data/${manifest.details.file}`)));
}

const aiTimeLimit = 22_000;

const patience = [600, 2_000, 6_000, 15_000];
const worthWaiting = ["too_many", "ai_unavailable", "unreachable"];
const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time));
let session: string | undefined;

async function callAi<Reply>(url: string, options: RequestInit = {}): Promise<Reply> {
  session ??= Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  for (let attempt = 0; ; attempt++) {
    let problem: string;
    try {
      const response = await fetch(url, { ...options, headers: { ...options.headers, "X-Session": session }, signal: AbortSignal.timeout(aiTimeLimit) });
      const reply = (await response.json()) as Reply & { error?: string };
      if (response.ok) return reply;
      problem = reply.error ?? "unreachable";
    } catch {
      problem = "unreachable";
    }
    const tries = problem === "too_many" ? patience.length : 1;
    if (!worthWaiting.includes(problem) || attempt >= tries) throw new Error(problem);
    await pause(patience[attempt]!);
  }
}

type Insights = { ids: string[] };

export const fetchInsights = (filter: string) => callAi<Insights>(`/api/explain?${new URLSearchParams({ filter })}`);
export const askAi = (body: unknown) => callAi<Record<string, unknown>>("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
