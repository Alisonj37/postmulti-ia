import { spawn } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";

export const renderScope = new AsyncLocalStorage();

/** Cada comando pertence ao grupo do job; prazo/cancelamento matam também filhos. */
export function run(cmd, args, { cwd, env, timeoutMs, onOutput, signal = renderScope.getStore() } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd, env: { ...process.env, ...env },
      detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "", stderr = "", matouPorTempo = false;
    let alarm, settled = false;
    const kill = () => {
      try {
        if (process.platform !== "win32" && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") stderr += `\n${error.message}`;
      }
    };
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(alarm);
      signal?.removeEventListener("abort", kill);
      resolve({ code, stdout, stderr, matouPorTempo });
    };
    signal?.addEventListener("abort", kill, { once: true });
    if (signal?.aborted) kill();
    if (timeoutMs) alarm = setTimeout(() => { matouPorTempo = true; kill(); }, timeoutMs);
    child.stdout.on("data", (data) => { const text = data.toString(); stdout = (stdout + text).slice(-1_000_000); onOutput?.(text); });
    child.stderr.on("data", (data) => { const text = data.toString(); stderr = (stderr + text).slice(-1_000_000); onOutput?.(text); });
    child.on("error", (error) => { stderr += `\n${error.message}`; finish(-1); });
    child.on("close", finish);
  });
}
