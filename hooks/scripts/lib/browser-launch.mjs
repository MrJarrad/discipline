/* chromiumLaunchOptions(extra) — the one place a script decides whether Chromium runs with its sandbox.
   Playwright adds `--no-sandbox` to every Chromium launch unless `chromiumSandbox: true` is passed
   (its default is false), so a bare `chromium.launch()` runs unsandboxed on a Mac too, and a headed
   Chrome shows "You are using an unsupported command-line flag: --no-sandbox". The sandbox is switched
   off only where Chromium cannot start with it: a Linux container (root, a container marker file, or
   user namespaces blocked). macOS, Windows and an ordinary Linux desktop keep it. */
import { existsSync, readFileSync } from "node:fs";

const read = (p) => { try { return readFileSync(p, "utf8").trim(); } catch { return null; } };

export function inContainer({ platform = process.platform, uid = process.getuid?.(), exists = existsSync, readText = read } = {}) {
  if (platform !== "linux") return false;
  if (uid === 0) return true;
  if (exists("/.dockerenv") || exists("/run/.containerenv")) return true;
  return readText("/proc/sys/kernel/unprivileged_userns_clone") === "0"
    || readText("/proc/sys/user/max_user_namespaces") === "0"
    || readText("/proc/sys/kernel/apparmor_restrict_unprivileged_userns") === "1";
}

export const chromiumLaunchOptions = (extra = {}, env) => ({ chromiumSandbox: !inContainer(env), ...extra });
