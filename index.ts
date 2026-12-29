/*! WhaleLife「自诊」：我的自主层，父插件（selfcare）。
 *
 * 管什么：巡检（看自己）、修复（修自己：只 reload 插件；起服务只在手动点名时做）、留痕；子插件「自我迭代」「自我唤醒」。
 * 不管什么：改配置改权限、装卸别人的插件、重启宿主（那是第三档，派别的 agent 做）。
 *
 * 修复档位（repair_mode，存 data/config.json）
 *   observe  只记   巡检只写快照，不动手（默认）
 *   ask      问过再修  巡检发现不健康只记成待修，由你或我点头（selfcare_repair）再动
 *   auto     自主修  巡检发现「已启用的插件不在 active」或「服务的端口不在听」，
 *                    自己 reload 不健康的插件（不起服务）；留痕；同一目标 10 分钟两次不成就不再试。
 *
 * 巡检数据来源：宿主自己的 HTTP（127.0.0.1:9270，登录 cookie 从 config/config.json 的 web.password 取）：
 *   GET /api/status、GET /api/plugin-hibernation；服务看 data/services.json 里的端口；
 *   额度读 agents 各子插件的 quota.json 与 buddy-credits 的 history.json（都只读本地文件）。
 *   服务和额度都有白名单：对应插件不在（没装/停用）就不显示、不查、不修（见 SERVICE_PLUGIN 与 quotaLines）。
 */
import type { Context } from "../../core/context.ts";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "node:net";
import { spawn } from "node:child_process";
import { renderSelfcareHomePage } from "./ui.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = join(HERE, "data");
const CONFIG_FILE = join(DATA, "config.json");
const STATUS_FILE = join(DATA, "status.json");
const REPAIRS_FILE = join(DATA, "repairs.json");
const SERVICES_FILE = join(DATA, "services.json");
const HOST_ROOT = resolve(HERE, "..", "..");

const REPAIR_MODES = ["observe", "ask", "auto"] as const;
type RepairMode = (typeof REPAIR_MODES)[number];
type Cfg = { repair_mode: RepairMode; check_minutes: number; check_enabled: boolean; reload_allow: string[] };
const CFG_DEFAULTS: Cfg = { repair_mode: "observe", check_minutes: 15, check_enabled: true, reload_allow: [] };
const SELF_IDS = new Set(["selfcare", "selfcare/loop", "selfcare/wake"]);

type ServiceDef = {
  name: string;
  label?: string;
  /** 这项对应的插件 id：没装（或停用）就不显示、不查、不修。写 null 表示不是插件（照服务名单照常显示）。 */
  plugin?: string | null;
  check?: { port?: number; host?: string };
  start?: { lnk?: string; exe?: string; args?: string[] } | null;
  wait_seconds?: number;
  note?: string;
};

type Snapshot = {
  at: string;
  plugins: {
    total: number;
    active: number;
    sleeping: number;
    stopped: number;
    unhealthy: { id: string; status: string; error?: string }[];
  };
  hibernate: { enabled: boolean; idleMinutes: number; eligible: number; sleeping: number };
  services: { name: string; label: string; up: boolean | null; note?: string }[];
  quota: string[];
};

type RepairRecord = { at: string; by: string; action: string; target: string; ok: boolean; detail: string };

function readJson<T>(file: string, fallback: T): T {
  try {
    // 宿主写的配置带 BOM，不剥掉 JSON.parse 直接挂
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown) {
  mkdirSync(DATA, { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2), "utf8");
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function normCfg(raw: any): Cfg {
  const input = (raw ?? {}) as any;
  const rm: RepairMode = (REPAIR_MODES as readonly string[]).includes(input.repair_mode)
    ? input.repair_mode
    : CFG_DEFAULTS.repair_mode;
  const n = Number(input.check_minutes);
  const cm = Number.isFinite(n) ? Math.min(120, Math.max(5, Math.round(n))) : CFG_DEFAULTS.check_minutes;
  const allowRaw: string[] = Array.isArray(input.reload_allow)
    ? input.reload_allow.filter((x: any): x is string => typeof x === "string")
    : CFG_DEFAULTS.reload_allow;
  const allow: string[] = allowRaw.map((x: string) => x.trim()).filter((x: string) => !!x).filter((x: string, i: number, arr: string[]) => arr.indexOf(x) === i);
  return { repair_mode: rm, check_minutes: cm, check_enabled: input.check_enabled !== false, reload_allow: allow };
}

/** 宿主自己的 HTTP 地址与登录密码（读宿主 config/config.json）。 */
function hostWeb(): { base: string; password: string } {
  // 读不到 / 没写端口就明说，不猜 9270——猜错会打到别的实例上。
  let c: any;
  try {
    c = JSON.parse(readFileSync(join(HOST_ROOT, "config", "config.json"), "utf8").replace(/^\uFEFF/, ""));
  } catch (error: any) {
    throw new Error(`无法确认本实例地址：读不到宿主 config/config.json（${error?.message ?? error}）`);
  }
  const host = String(c?.web?.host ?? "127.0.0.1");
  const port = Number(c?.web?.port);
  if (!Number.isFinite(port) || port <= 0) throw new Error("无法确认本实例地址：宿主 config.json 里没有 web.port");
  const h = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  return { base: `http://${h}:${port}`, password: String(c?.web?.password ?? "") };
}

function withTimeout(ms: number): { signal: AbortSignal; done: () => void } {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  (t as any).unref?.();
  return { signal: ac.signal, done: () => clearTimeout(t) };
}

/** 带登录 cookie 调一次宿主 HTTP（先 POST /api/login 换 cookie）。 */
async function hostCall(pathname: string, init: { method?: string; body?: unknown } = {}): Promise<{ ok: boolean; status: number; json: any }> {
  const f: any = (globalThis as any).fetch;
  const { base, password } = hostWeb();
  const lg = withTimeout(5000);
  let login: any;
  try {
    login = await f(`${base}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
      signal: lg.signal,
    });
  } finally {
    lg.done();
  }
  if (!login.ok) throw new Error(`宿主登录失败 HTTP ${login.status}`);
  const cookie = String(login.headers.get("set-cookie") ?? "").split(/;\s*/)[0] ?? "";
  const c = withTimeout(15000);
  try {
    const headers: Record<string, string> = { cookie };
    let body: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(init.body);
    }
    const r: any = await f(`${base}${pathname}`, { method: init.method ?? "GET", headers, body, signal: c.signal });
    let json: any = null;
    try {
      json = await r.json();
    } catch {
      /* 非 JSON 回应就当空 */
    }
    return { ok: r.ok, status: r.status, json };
  } finally {
    c.done();
  }
}

function portUp(port: number, host = "127.0.0.1", ms = 700): Promise<boolean> {
  return new Promise((resolveFn) => {
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      try {
        s.destroy();
      } catch {
        /* ignore */
      }
      resolveFn(v);
    };
    const s = connect({ port, host });
    s.setTimeout(ms, () => finish(false));
    s.once("connect", () => finish(true));
    s.once("error", () => finish(false));
  });
}

function loadServices(): ServiceDef[] {
  const v = readJson<any>(SERVICES_FILE, null);
  const list = Array.isArray(v) ? v : Array.isArray(v?.services) ? v.services : [];
  return (list as any[]).filter((s) => s && typeof s.name === "string");
}

function loadRepairs(): RepairRecord[] {
  const v = readJson<any>(REPAIRS_FILE, []);
  return Array.isArray(v) ? (v as RepairRecord[]) : [];
}

function saveRepair(rec: RepairRecord) {
  const list = loadRepairs();
  list.push(rec);
  writeJson(REPAIRS_FILE, list.slice(-100));
}

/** 服务名 → 对应的插件（services.json 里没写 plugin 时按这张表兜底）。不是插件的（plugin: null，比如本机代理）看程序在不在。 */
const SERVICE_PLUGIN: Record<string, string> = {
  marvis: "agents/marvis",
  comfy: "comfy",
  "voice-gsv": "voice-gsv",
  canvas: "thinking-space/canvas",
  ear: "ear",
};

/** 这一项要哪个插件在（null = 不绑插件）。 */
function servicePlugin(s: ServiceDef): string | null {
  if (s.plugin === null) return null;
  if (typeof s.plugin === "string" && s.plugin) return s.plugin;
  return SERVICE_PLUGIN[s.name] ?? null;
}

/** 白名单：绑了插件的项，插件不在（没装 / 已停用）就不显示、不查端口、也不修；
 *  不是插件的（plugin: null，比如本机代理），看程序在不在——start.exe / start.lnk 指的文件不存在就不显示。 */
function serviceAllowed(s: ServiceDef, installed: Set<string> | null): boolean {
  const need = servicePlugin(s);
  if (!installed) return true; // 宿主都连不上就照常全显示，宁可多显示
  if (need) return installed.has(need);
  const prog = s.start?.exe || s.start?.lnk;
  return !prog || existsSync(prog);
}

/** 现在装着的插件 id（启用的才算）；拿不到就返回 null（那就照常全显示，宁可多显示不误藏）。 */
async function installedIds(): Promise<Set<string> | null> {
  try {
    const st = await hostCall("/api/status");
    if (!st.ok || !Array.isArray(st.json?.plugins)) return null;
    const list: any[] = st.json.plugins;
    return new Set(list.filter((p) => p?.enabled !== false).map((p) => String(p?.id ?? "")));
  } catch {
    return null;
  }
}

/** 额度一行字：读各子插件的 quota.json 与 buddy-credits 的 history.json；对应插件不在就不读。 */
function quotaLines(installed: Set<string> | null): string[] {
  const out: string[] = [];
  const has = (id: string) => !installed || installed.has(id);
  const qf = (rel: string) => readJson<any>(join(HOST_ROOT, "plugins", rel), null);
  const wan = (n: number) => (Math.abs(n) >= 1e4 ? `${Math.round((n / 1e4) * 10) / 10}万` : String(Math.round(n * 100) / 100));

  if (has("agents/codex")) {
    const q = qf("agents/sub/codex/data/quota.json");
    if (q?.kind === "rate_limits") {
      const w = (x: any, n: string) => (x && typeof x.usedPercent === "number" ? `${n} 剩 ${Math.max(0, 100 - Math.round(x.usedPercent))}%` : "");
      const parts = [w(q.primary, "5h"), w(q.secondary, "7d")].filter(Boolean);
      if (parts.length) out.push(`codex · ${parts.join(" · ")}${q.plan ? ` · ${q.plan}` : ""}`);
    }
  }
  if (has("agents/marvis")) {
    const q = qf("agents/sub/marvis/data/quota.json");
    if (q?.kind === "wallet" && q.available != null)
      out.push(`marvis · 剩 ${wan(q.available)}${q.total != null ? ` / 共 ${wan(q.total)}` : ""}`);
  }
  if (has("agents/dsh")) {
    const q = qf("agents/sub/dsh/data/quota.json");
    if (q?.kind === "balance" && q.amount != null)
      out.push(`dsh · 余额 ${q.unit === "CNY" ? "¥" : q.unit === "USD" ? "$" : ""}${Math.round(Number(q.amount) * 100) / 100}`);
  }
  if (has("agents/antigravity")) {
    const q = qf("agents/sub/antigravity/data/quota.json");
    if (q?.kind === "buckets" && Array.isArray(q.items)) {
      const parts = q.items.map((b: any) => `${b?.name ?? "剩"}剩 ${Math.round(Number(b?.remainingPercent) || 0)}%`);
      if (parts.length) out.push(`antigravity · ${parts.join(" · ")}${q.note ? ` · ${q.note}` : ""}`);
    }
  }
  if (has("agents/opencode")) {
    const q = qf("agents/sub/opencode/data/quota.json");
    if (q?.kind === "usage" && q.prompts != null)
      out.push(`opencode · ${q.prompts} 次${q.tokens != null ? ` · ${wan(q.tokens)} tokens` : ""}${q.note ? ` · ${q.note}` : ""}`);
  }
  if (has("buddy-credits")) {
    const buddy = qf("buddy-credits/data/history.json");
    if (buddy && typeof buddy === "object") {
      const key = Object.keys(buddy)[0];
      const arr = key ? (buddy as any)[key] : null;
      const last = Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null;
      if (last && typeof last.total === "number") out.push(`workbuddy · 积分 ${last.total}`);
    }
  }
  return out;
}

/** 巡检一次：宿主插件状态 + 休眠快照 + 服务端口 + 额度。 */
async function inspect(): Promise<Snapshot> {
  const snap: Snapshot = {
    at: new Date().toISOString(),
    plugins: { total: 0, active: 0, sleeping: 0, stopped: 0, unhealthy: [] },
    hibernate: { enabled: false, idleMinutes: 0, eligible: 0, sleeping: 0 },
    services: [],
    quota: [],
  };
  let installed: Set<string> | null = null;
  try {
    const st = await hostCall("/api/status");
    if (!st.ok) throw new Error(`宿主 /api/status 回 HTTP ${st.status}`);
    if (!Array.isArray(st.json?.plugins)) throw new Error("宿主 /api/status 没回插件清单");
    const list: any[] = st.json.plugins;
    installed = new Set(list.filter((p) => p?.enabled !== false).map((p) => String(p?.id ?? "")));
    snap.plugins.total = list.length;
    for (const p of list) {
      const state = String(p?.status ?? "");
      if (state === "active") snap.plugins.active++;
      else if (state === "stopped") snap.plugins.stopped++;
      if (p?.enabled !== false && state !== "active") {
        snap.plugins.unhealthy.push({
          id: String(p?.id ?? ""),
          status: state || "unknown",
          ...(p?.error ? { error: String(p.error) } : {}),
        });
      }
    }
  } catch (error: any) {
    snap.plugins.unhealthy.push({ id: "(宿主)", status: "unreachable", error: String(error?.message ?? error) });
  }
  try {
    const hb = await hostCall("/api/plugin-hibernation");
    const list: any[] = Array.isArray(hb.json?.plugins) ? hb.json.plugins : [];
    snap.hibernate.enabled = hb.json?.enabled === true;
    snap.hibernate.idleMinutes = Number(hb.json?.idleMinutes) || 0;
    snap.hibernate.eligible = list.filter((p) => p?.eligible === true).length;
    snap.hibernate.sleeping = list.filter((p) => p?.state === "sleeping").length;
    snap.plugins.sleeping = snap.hibernate.sleeping;
    // /api/status 里睡着的插件也是 active：在跑的数要把它扣掉。
    snap.plugins.active = Math.max(0, snap.plugins.active - snap.hibernate.sleeping);
  } catch {
    /* 休眠快照拿不到就算了，不影响别的 */
  }
  for (const s of loadServices()) {
    if (!serviceAllowed(s, installed)) continue;
    const port = Number(s.check?.port);
    let up: boolean | null = null;
    if (Number.isFinite(port) && port > 0) up = await portUp(port, s.check?.host || "127.0.0.1");
    snap.services.push({ name: s.name, label: s.label || s.name, up, ...(s.note ? { note: s.note } : {}) });
  }
  snap.quota = quotaLines(installed);
  return snap;
}

function summarize(snap: Snapshot): string {
  const p = snap.plugins;
  const lines: string[] = [];
  lines.push(`巡检 ${snap.at}（本机时间 ${new Date(snap.at).toLocaleString("zh-CN")}）`);
  lines.push(`插件 ${p.total} 个：在跑 ${p.active} · 睡着 ${p.sleeping} · 停用 ${p.stopped} · 不健康 ${p.unhealthy.length}`);
  if (p.unhealthy.length)
    lines.push(`不健康：${p.unhealthy.map((u) => `${u.id}（${u.status}${u.error ? `：${u.error}` : ""}）`).join("、")}`);
  else lines.push("不健康：无");
  lines.push(`可休眠 ${snap.hibernate.eligible} 条（总开关 ${snap.hibernate.enabled ? "开" : "关"} · 闲置 ${snap.hibernate.idleMinutes} 分钟）· 此刻睡着 ${snap.hibernate.sleeping}`);
  if (snap.services.length) {
    lines.push(`服务：${snap.services.map((s) => `${s.label}${s.up === true ? " ✓" : s.up === false ? " ✗ 不在听" : " ?"}`).join(" · ")}`);
  }
  if (snap.quota.length) lines.push(`额度：${snap.quota.join(" · ")}`);
  return lines.join("\n");
}

/** 动手修一个：只允许 reload_plugin（插件 id）与 start_service（服务名）。 */
async function doRepair(action: string, target: string, by: string): Promise<RepairRecord> {
  let ok = false;
  let detail = "";
  try {
    if (action === "reload_plugin") {
      if (SELF_IDS.has(target)) {
        detail = "不修自己（自诊 / 它的子插件）";
      } else {
        const r = await hostCall("/api/plugin", { method: "POST", body: { id: target, action: "reload" } });
        ok = r.ok;
        detail = ok ? `已 reload（HTTP ${r.status}）` : `HTTP ${r.status}：${JSON.stringify(r.json ?? {})}`;
      }
    } else if (action === "start_service") {
      const def = loadServices().find((s) => s.name === target);
      const need = def ? servicePlugin(def) : null;
      const ids = need ? await installedIds() : null;
      if (!def) detail = `服务名单里没有 ${target}`;
      else if (need && ids && !ids.has(need)) detail = `${target} 要的插件 ${need} 没装（或已停用），不修`;
      else if (!need && def.start && !existsSync(def.start.exe || def.start.lnk || "")) detail = `${target} 的程序不在（${def.start.exe || def.start.lnk}），不修`;
      else if (!def.start) detail = `${target} 没有起法（${def.note ?? "用插件自己的工具起"}）`;
      else {
        const cmd = def.start.lnk || def.start.exe;
        if (!cmd) detail = "start 里没有 lnk / exe";
        else {
          // 别加 detached：detached + windowsHide 下 Start-Process 起的 .cmd 会起不来（实测 8 秒都没监听），
          // 不带 detached 时 1 秒内就起来了。
          const child = spawn(
            "powershell.exe",
            ["-NoProfile", "-Command", `Start-Process -FilePath '${String(cmd).replace(/'/g, "''")}'`],
            { stdio: "ignore", windowsHide: true },
          );
          let spawnErr = "";
          child.on("error", (e: any) => {
            spawnErr = String(e?.message ?? e);
          });
          child.unref();
          const port = Number(def.check?.port);
          const waitMs = Math.min(90, Math.max(1, Number(def.wait_seconds) || 20)) * 1000;
          const t0 = Date.now();
          if (Number.isFinite(port) && port > 0) {
            while (Date.now() - t0 < waitMs) {
              if (await portUp(port)) break;
              await sleep(1000);
            }
            ok = await portUp(port);
            detail = ok ? `已起，端口 ${port} 在听（${Math.round((Date.now() - t0) / 1000)} 秒）` : `执行了 Start-Process，${port} 端口 ${waitMs / 1000} 秒内没起来`;
          } else {
            await sleep(2000);
            ok = true;
            detail = "已执行 Start-Process（没有端口可验）";
          }
          if (spawnErr) {
            ok = false;
            detail = `起不来（spawn 失败）：${spawnErr}`;
          }
        }
      }
    } else {
      detail = `不认识的修复动作：${action}`;
    }
  } catch (error: any) {
    detail = String(error?.message ?? error);
  }
  const rec: RepairRecord = { at: new Date().toISOString(), by, action, target, ok, detail };
  saveRepair(rec);
  return rec;
}

export async function apply(ctx: Context) {
  let cfg: Cfg = normCfg(readJson<any>(CONFIG_FILE, {}));
  let timer: ReturnType<typeof setInterval> | null = null;
  const log = (m: string) => {
    try {
      ctx.logger?.info?.(`[selfcare] ${m}`);
    } catch {
      /* ignore */
    }
  };

  /** 自主修（档位 auto 时由定时巡检调用）：只 reload 名单里的不健康插件（不起服务），同一目标 10 分钟内最多两次。
   *  名单 reload_allow 为空就谁都不自动动——默认空。 */
  const autoRepair = async (snap: Snapshot): Promise<RepairRecord[]> => {
    const done: RepairRecord[] = [];
    const recent = loadRepairs().filter((r) => Date.now() - Date.parse(r.at) < 10 * 60_000);
    const tried = (target: string) => recent.filter((r) => r.target === target).length;
    const allow = new Set(cfg.reload_allow);
    for (const u of snap.plugins.unhealthy) {
      if (!u.id) continue;
      if (SELF_IDS.has(u.id)) continue;
      if (u.id === "(宿主)") continue;
      if (!allow.has(u.id)) continue;
      if (tried(u.id) >= 2) continue;
      let rec: RepairRecord;
      try {
        rec = await doRepair("reload_plugin", u.id, "auto");
      } catch (error: any) {
        // 记一笔、不拖累后面的目标（比如 repairs.json 写不进去时 doRepair 会抛）
        rec = { at: new Date().toISOString(), by: "auto", action: "reload_plugin", target: u.id, ok: false, detail: `修复出错：${error?.message ?? error}` };
        log(`自主修：reload ${u.id} 出错 → ${rec.detail}`);
        done.push(rec);
        continue;
      }
      recent.push(rec);
      log(`自主修：reload ${u.id} → ${rec.ok ? "成" : rec.detail}`);
      done.push(rec);
    }
    // 服务不起：起外部程序会弹窗、是替人做了决定。自主修只管 reload 插件；
    // 服务没在听就照实留在快照里显示「没在跑」，要起得手动点或对助手说一声。
    return done;
  };

  /** 巡检一遍；修复档是 auto 时顺手修（定时器与「按修复档修一次」都走这里）。 */
  const tick = async (): Promise<{ snap: Snapshot; summary: string; repaired: RepairRecord[] }> => {
    const snap = await inspect();
    writeJson(STATUS_FILE, snap);
    const repaired = cfg.repair_mode === "auto" ? await autoRepair(snap) : [];
    return { snap, summary: summarize(snap), repaired };
  };

  const arm = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (!cfg.check_enabled) {
      log(`定时巡检关着（手动巡检照常能用）· 修复档=${cfg.repair_mode}`);
      return;
    }
    timer = setInterval(
      () => void tick().catch((error: any) => log(`巡检出错：${error?.message ?? String(error)}`)),
      Math.max(1, cfg.check_minutes) * 60_000,
    );
    log(`巡检每 ${cfg.check_minutes} 分钟一次 · 修复档=${cfg.repair_mode}`);
  };
  arm();

  // ── 工具 ────────────────────────────────────────────────
  ctx.tools.register({
    name: "selfcare_snapshot",
    description: "巡检一遍自己：宿主插件状态、休眠快照、服务端口、额度。写进 data/status.json，回一段摘要。",
    danger: "safe",
    schema: { type: "object", properties: {}, required: [] },
    async run() {
      const snap = await inspect();
      writeJson(STATUS_FILE, snap);
      return { ok: true, result: summarize(snap) };
    },
  });

  ctx.tools.register({
    name: "selfcare_repair",
    description:
      "修一个：reload_plugin（给插件 id）或 start_service（给服务名）。只做这两样；改配置、装卸插件、重启宿主都不做。",
    danger: "ask",
    schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["reload_plugin", "start_service"], description: "reload_plugin 或 start_service" },
        target: { type: "string", description: "插件 id 或 services.json 里的服务名" },
      },
      required: ["action", "target"],
    },
    async run(raw: any) {
      const action = String(raw?.action ?? "").trim();
      const target = String(raw?.target ?? "").trim();
      if (!action || !target) throw new Error("action 和 target 都要给");
      const rec = await doRepair(action, target, "tool");
      return { ok: true, result: `${action} ${target} → ${rec.ok ? "成功" : "没成"}：${rec.detail}` };
    },
  });

  // ── 页面 ────────────────────────────────────────────────
  const buildHome = async () => {
    const loops = readJson<any[]>(join(HERE, "sub", "loop", "data", "loops.json"), []);
    const status = readJson<Snapshot | null>(STATUS_FILE, null);
    const repairs = loadRepairs();
    const services = loadServices().map((s) => ({ name: s.name, label: s.label || s.name, note: s.note }));
    const wakeCfg = readJson<any>(join(HERE, "sub", "wake", "data", "config.json"), null);
    const profiles: any[] = Array.isArray(wakeCfg?.profiles) ? wakeCfg.profiles : [];
    // 自主修名单：读宿主插件清单（插件 id + 名字），读不到就只显示已选的那几条
    let plugins: { id: string; status?: string }[] | null = null;
    try {
      const st = await hostCall("/api/status");
      if (st.ok && Array.isArray(st.json?.plugins))
        plugins = st.json.plugins
          .filter((p: any) => p && p.id && !SELF_IDS.has(String(p.id)))
          .map((p: any) => ({ id: String(p.id), status: String(p.status ?? "") }))
          .sort((a: any, b: any) => a.id.localeCompare(b.id));
    } catch {
      /* 拿不到清单：页面会退回只显示已选 */
    }
    return renderSelfcareHomePage({
      loops: Array.isArray(loops) ? loops : [],
      snapshot: status,
      cfg,
      repairs,
      services,
      plugins,
      wake: { profiles: profiles.length, enabled: profiles.filter((p) => p?.enabled === true).length },
    });
  };

  ctx.web.page(
    "/plugins/selfcare/",
    async (_req: any, res: any) => {
      try {
        const html = await buildHome();
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(html);
      } catch (error: any) {
        // 页面拼不出来时别让请求挂着不回：给一段能看懂的错，日志记一句
        log(`页面渲染失败：${error?.message ?? error}`);
        if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(`<h3>自诊页面渲染失败</h3><p>${String(error?.message ?? error).replace(/[&<>]/g, (c: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" } as any)[c] ?? c)}</p>`);
      }
    },
    { title: "自诊", navigation: true },
  );

  const readBody = async (req: any) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    return raw ? JSON.parse(raw) : {};
  };

  ctx.web.api("/plugins/selfcare/config", async (req: any, res: any) => {
    const reply = (code: number, body: any) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      const body = await readBody(req);
      const next = normCfg({ ...cfg, ...body });
      writeJson(CONFIG_FILE, next);
      cfg = next;
      arm();
      reply(200, { ok: true, config: next });
    } catch (error: any) {
      reply(400, { ok: false, error: String(error?.message ?? error) });
    }
  });

  ctx.web.api("/plugins/selfcare/inspect", async (_req: any, res: any) => {
    const reply = (code: number, body: any) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      const snap = await inspect();
      writeJson(STATUS_FILE, snap);
      reply(200, { ok: true, snapshot: snap, summary: summarize(snap) });
    } catch (error: any) {
      reply(400, { ok: false, error: String(error?.message ?? error) });
    }
  });

  // 巡检 + 按当前修复档修一次（跟定时器跑的同一个 tick；页面按钮与测试用）
  ctx.web.api("/plugins/selfcare/tick", async (_req: any, res: any) => {
    const reply = (code: number, body: any) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      const out = await tick();
      reply(200, { ok: true, snapshot: out.snap, summary: out.summary, repaired: out.repaired });
    } catch (error: any) {
      reply(400, { ok: false, error: String(error?.message ?? error) });
    }
  });

  ctx.web.api("/plugins/selfcare/repair", async (req: any, res: any) => {
    const reply = (code: number, body: any) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      const body = await readBody(req);
      const action = String(body?.action ?? "").trim();
      const target = String(body?.target ?? "").trim();
      if (!action || !target) throw new Error("action 和 target 都要给");
      const rec = await doRepair(action, target, "page");
      reply(200, { ok: true, record: rec });
    } catch (error: any) {
      reply(400, { ok: false, error: String(error?.message ?? error) });
    }
  });

  log("自诊 就绪（子插件：自我迭代 · 自我唤醒）");

  return () => {
    if (timer) clearInterval(timer);
  };
}
