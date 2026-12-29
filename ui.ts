/*! WhaleLife「自诊」页面：父页 /plugins/selfcare/ 与子页 /plugins/selfcare/loop/ 共用一份模板。
 *
 * 循环账（含每轮明细、汇总、清掉已结束）+ 设置：
 *   停的档（滑块三档）、定额轮数（滑块）、边界档（滑块三档）、自批（勾选题卡）。
 * 每一档下面都带一段说明，滑到哪档、说明就跟着换。
 */
export type SelfcareCfg = {
  stop_mode: string;
  max_rounds: number;
  boundary: string;
  self_approve?: boolean;
  auto_advance?: boolean;
  advance_minutes?: number;
  report_every_round?: boolean;
};

const STOP = ["confirm", "rounds", "self"] as const;
const BOUNDARY = ["careful", "normal", "loose"] as const;

const STOP_LABEL: Record<string, string> = { confirm: "一问一答", rounds: "定额", self: "自判" };
const BOUNDARY_LABEL: Record<string, string> = { careful: "谨", normal: "常", loose: "放" };
const STATUS_LABEL: Record<string, string> = { running: "进行中", done: "完成", stopped: "停手" };

const STOP_DESC: Record<string, string> = {
  confirm: "每走完一轮就停下来，等你说「继续」才走下一轮。你在旁边看着的时候用这一档。",
  rounds: "一口气跑满设定的轮数（或到点）才收工，中间不等你。默认档。",
  self: "由我自己判断「做完了没有」，做完就收尾；每轮都留账，你随时能叫停。",
};

const BOUNDARY_DESC: Record<string, string> = {
  careful: "真约束：定时推进推来的那一轮按「只读」权限跑——只放安全工具，写文件 / 执行命令 / 派无头 agent 会被宿主挡下（记 loop_round / loop_close 是安全的，照样能记）。只对心跳推来的那一轮生效；你自己发消息那一轮照常。",
  normal: "可以派无头 agent（codex / marvis / antigravity / dsh / workbuddy / opencode），可以 reload 插件、起服务。",
  loose: "还可以让别的 agent 重启宿主（只此一次、先留 note）。改配置和权限、装卸别人的插件，哪一档都不做。",
};

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** ISO 时间 → 本地 `YYYY-MM-DD HH:mm`（读不出来就原样回） */
function fmtTime(iso: unknown): string {
  const d = new Date(String(iso ?? ""));
  if (Number.isNaN(d.getTime())) return String(iso ?? "");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function idxOf(list: readonly string[], v: string, fallback: number): number {
  const i = list.indexOf(v);
  return i >= 0 ? i : fallback;
}

export function renderSelfcarePage(loops: any[], cfg: SelfcareCfg, title = "自诊"): string {
  const list = Array.isArray(loops) ? loops : [];
  const running = list.filter((l) => l?.status === "running").length;
  const done = list.filter((l) => l?.status === "done").length;
  const stopped = list.filter((l) => l?.status === "stopped").length;
  const totalRounds = list.reduce((a, l) => a + (Number(l?.round) || 0), 0);

  const rows = list
    .map((l) => {
      const hist: any[] = Array.isArray(l.history) ? l.history : [];
      const tail = hist[hist.length - 1];
      const last = tail
        ? `<div class="sc-last">最近：<b>${esc(tail.by ?? "")}</b> · ${esc(tail.did ?? "")} → ${esc(tail.result ?? "")}</div>`
        : "";
      const details = hist.length
        ? `<details class="sc-hist"><summary>${hist.length} 轮明细</summary><ol>${hist
            .map(
              (h: any) =>
                `<li>${esc(fmtTime(h.at))} · <b>${esc(h.by ?? "")}</b> · ${esc(h.did ?? "")} → ${esc(h.result ?? "")}</li>`,
            )
            .join("")}</ol></details>`
        : "";
      return (
        `<tr><td class="sc-id"><code>${esc(l.id)}</code></td>` +
        `<td class="sc-nw"><span class="sc-st sc-st-${esc(l.status)}">${esc(STATUS_LABEL[l.status] ?? l.status)}</span></td>` +
        `<td class="sc-nw">${esc(l.round)} / ${esc(l.maxRounds)}</td>` +
        `<td class="sc-nw">${esc(STOP_LABEL[l.stopMode] ?? l.stopMode)}</td>` +
        `<td class="sc-nw">${esc(BOUNDARY_LABEL[l.boundary] ?? l.boundary)}</td>` +
        `<td class="sc-task">${esc(l.task)}${last}${details}</td>` +
        `<td class="sc-time">${esc(fmtTime(l.updatedAt ?? l.createdAt))}</td></tr>`
      );
    })
    .join("");

  const stopIdx = idxOf(STOP as unknown as string[], cfg.stop_mode, 1);
  const bndIdx = idxOf(BOUNDARY as unknown as string[], cfg.boundary, 1);
  const maxRounds = Math.min(50, Math.max(1, Math.round(Number(cfg.max_rounds) || 5)));
  const selfApprove = cfg.self_approve === true;
  const autoAdvance = cfg.auto_advance !== false;
  const advMinutes = Math.min(120, Math.max(1, Math.round(Number(cfg.advance_minutes) || 10)));
  const reportEvery = cfg.report_every_round === true;

  const stopTicks = STOP.map((x) => `<span${x === STOP[stopIdx] ? ' class="on"' : ""}>${STOP_LABEL[x]}</span>`).join("");
  const bndTicks = BOUNDARY.map(
    (x) => `<span${x === BOUNDARY[bndIdx] ? ' class="on"' : ""}>${BOUNDARY_LABEL[x]}</span>`,
  ).join("");

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/ui/styles.css">
<style>
body{font:14px/1.6 system-ui,"Segoe UI","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--text);margin:0}
.sc-wrap{padding:22px clamp(14px,2.2vw,30px);width:100%;max-width:none;margin:0 auto;box-sizing:border-box}
.sc-lead{margin:0 0 16px;color:var(--muted);font-size:13px}
.sc-lead code{background:var(--accent-soft);color:var(--accent);padding:2px 6px;border-radius:6px;font-size:12px}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);margin:0 0 16px;overflow:hidden}
.panel-header{padding:14px 18px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.panel-header h2{margin:0;font-size:14px;font-weight:600}
.panel-body{padding:14px 18px}
.sc-sum{font-size:12px;color:var(--muted);display:flex;gap:14px;flex-wrap:wrap}
.sc-sum b{color:var(--text);font-weight:600}
.sc-table{width:100%;border-collapse:collapse;font-size:13px}
.sc-table th{text-align:left;font-weight:600;color:var(--muted);font-size:12px;padding:0 16px 8px 0;border-bottom:1px solid var(--line);white-space:nowrap}
.sc-table td{padding:11px 16px 11px 0;border-bottom:1px solid var(--line);vertical-align:top}
.sc-table tr:last-child td{border-bottom:none}
.sc-table code{font-size:12px;color:var(--muted)}
.sc-table td.sc-nw,.sc-table td.sc-id{white-space:nowrap}
.sc-table th:last-child,.sc-table td:last-child{padding-right:0}
.sc-task{word-break:break-word;white-space:normal;width:100%;min-width:280px}
.sc-time{color:var(--muted);font-size:12px;white-space:nowrap}
.sc-last{color:var(--muted);font-size:12.5px;margin-top:4px;word-break:break-word}
.sc-last b{color:var(--text);font-weight:600}
.sc-st{font-size:12px;padding:2px 8px;border-radius:999px;background:var(--accent-soft);color:var(--accent);white-space:nowrap}
.sc-st-done{background:rgba(45,157,120,.12);color:var(--green)}
.sc-st-stopped{background:rgba(129,134,150,.14);color:var(--muted)}
.sc-empty{color:var(--muted);font-size:13px;padding:6px 0}
.sc-hist{margin:5px 0 0}
.sc-hist summary{cursor:pointer;color:var(--muted);font-size:12px}
.sc-hist ol{margin:6px 0 0;padding-left:18px;font-size:12.5px;color:var(--muted);line-height:1.7}
.sc-hist li b{color:var(--text);font-weight:600}
.sc-block{margin:0 0 18px;min-width:0}
.sc-block-h{display:flex;align-items:baseline;gap:8px;font-size:13px;font-weight:600;margin-bottom:2px}
.sc-cur{color:var(--accent);font-weight:600}
.sc-range{width:100%;max-width:520px;accent-color:var(--accent);height:24px;cursor:pointer;display:block}
.sc-ticks{display:flex;justify-content:space-between;max-width:520px;font-size:12px;color:var(--muted)}
.sc-ticks .on{color:var(--accent);font-weight:600}
.sc-desc{margin:4px 0 0;font-size:12.5px;color:var(--muted);line-height:1.6;max-width:640px;min-height:2.6em}
.sc-dim{opacity:.5}
.opts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:10px;margin:6px 0 4px}
.optcard{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);cursor:pointer;min-width:0}
.optcard input{margin-top:3px;accent-color:var(--accent);flex:none}
.optcard b{display:block;font-size:13.5px;font-weight:600;color:var(--text)}
.optcard small{display:block;font-size:12.5px;color:var(--muted);line-height:1.55;margin-top:3px;word-break:break-word}
.optcard:has(input:checked){border-color:var(--accent);background:var(--accent-soft)}
.sc-actions{margin-top:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.sc-toggle{display:inline-flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;user-select:none}
.sc-toggle input{width:16px;height:16px;accent-color:var(--accent);cursor:pointer}
#msg,#pmsg{font-size:13px;color:var(--green)}
.sc-err{color:#dc2626}
.sc-sw-row{display:flex;align-items:center;gap:12px;margin:6px 0 0}
.sc-sw{position:relative;flex:none;width:50px;height:26px;padding:0;border:none;border-radius:999px;background:#c7ccd4;cursor:pointer;transition:background .18s ease;font:inherit}
.sc-sw.on{background:var(--accent)}
.sc-sw-knob{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.28);transition:left .18s ease}
.sc-sw.on .sc-sw-knob{left:27px}
.sc-sw-txt{font-size:15px;color:var(--muted)}
.sc-sw.on + .sc-sw-txt{color:var(--text,inherit);font-weight:600}
.sc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:0 28px;align-items:start}
.sc-grid>*{min-width:0}
.sc-grid>.opts,.sc-grid>.sc-actions,.sc-grid>.sc-own{grid-column:1/-1}
.sc-tbl{overflow-x:auto;max-width:100%}
@media (max-width:640px){.sc-wrap{padding:14px}.sc-table{display:block;overflow-x:auto}.opts{grid-template-columns:1fr}}
</style></head>
<body><div class="sc-wrap">
<p class="sc-lead">工具在子插件「自我迭代」里：<code>loop_status</code> <code>loop_start</code> <code>loop_round</code> <code>loop_close</code>。这一页只记账、调档——下面的设置是<b>下一回起循环时的默认档</b>，已经跑着的循环照它自己起时的档走。</p>

<section class="panel"><div class="panel-header"><h2>设置</h2></div><div class="panel-body">
<div class="sc-grid">
<div class="sc-block">
  <div class="sc-block-h">停的档 <span class="sc-cur" id="stop_name">${STOP_LABEL[STOP[stopIdx]]}</span></div>
  <input class="sc-range" type="range" id="stop_mode" min="0" max="2" step="1" value="${stopIdx}" aria-label="停的档">
  <div class="sc-ticks" id="stop_ticks">${stopTicks}</div>
  <p class="sc-desc" id="stop_desc">${STOP_DESC[STOP[stopIdx]]}</p>
</div>

<div class="sc-block" id="rounds_block">
  <div class="sc-block-h">定额轮数 <span class="sc-cur" id="max_rounds_val">${maxRounds}</span> 轮</div>
  <input class="sc-range" type="range" id="max_rounds" min="1" max="50" step="1" value="${maxRounds}" aria-label="定额轮数">
  <p class="sc-desc">只在「停的档 = 定额」时作数：跑满这么多轮就收工，提示我 loop_close。</p>
</div>

<div class="sc-block">
  <div class="sc-block-h">边界档 <span class="sc-cur" id="boundary_name">${BOUNDARY_LABEL[BOUNDARY[bndIdx]]}</span></div>
  <input class="sc-range" type="range" id="boundary" min="0" max="2" step="1" value="${bndIdx}" aria-label="边界档">
  <div class="sc-ticks" id="boundary_ticks">${bndTicks}</div>
  <p class="sc-desc" id="boundary_desc">${BOUNDARY_DESC[BOUNDARY[bndIdx]]}</p>
</div>

<div class="opts">
  <label class="optcard"><input type="checkbox" id="self_approve"${selfApprove ? " checked" : ""}><div><b>自批（含确认步骤的链自己确认）</b><small>开着时，循环里遇到带确认步骤的链（写文件、执行命令、发消息、发声）我自己确认、不停下来等你；每一轮的 did 里写明「自批」，你回来能在账里看到我替你点过哪些。关着时，那一步会停下来等你。默认关。</small></div></label>
  <label class="optcard"><input type="checkbox" id="auto_advance"${autoAdvance ? " checked" : ""}><div><b>自动推进（定时唤醒做下一轮）</b><small>开着时，循环还在跑（停的档不是「一问一答」）而且这一阵没动静了，就每过下面的间隔往当前会话排一条「接着做下一轮」，不用等你发消息；一次只推一个循环，到上限就催我收工。关着时只能靠我或你来推。默认开。</small></div></label>
</div>

<div class="sc-block">
  <div class="sc-block-h">推进间隔 <span class="sc-cur" id="advance_val">${advMinutes}</span> 分钟</div>
  <input class="sc-range" type="range" id="advance_minutes" min="1" max="120" step="1" value="${advMinutes}" aria-label="自动推进间隔（分钟）">
  <p class="sc-desc">多久推一轮（1–120 分钟，默认 10）：到点了、循环还在跑、而且上一轮和上次推进都过了这个间隔，才往会话排一条定时唤醒；推过重新计时。停的档是一问一答的循环不会被自动推。</p>
</div>

<div class="sc-block">
  <div class="sc-block-h">每轮报 <span class="sc-cur" id="report_state">${reportEvery ? "开" : "关"}</span></div>
  <div class="sc-sw-row"><button type="button" class="sc-sw${reportEvery ? " on" : ""}" id="report_switch" role="switch" aria-checked="${reportEvery ? "true" : "false"}" aria-label="每轮报"><span class="sc-sw-knob"></span></button><span class="sc-sw-txt" id="report_txt">${reportEvery ? "开 · 有结论就报" : "关 · 不吭声"}</span></div>
  <p class="sc-desc">开着时，定时唤醒推来的那句话里会多一句「这轮完事有结论就报一句」；没结论不吭声。默认关。</p>
</div>

</div>
<div class="sc-actions"><button class="btn primary" id="save">保存</button><span id="msg"></span></div>
</div></section>
<section class="panel"><div class="panel-header"><h2>循环账</h2>
<div class="sc-sum"><span>进行中 <b>${running}</b></span><span>完成 <b>${done}</b></span><span>停手 <b>${stopped}</b></span><span>共 <b>${totalRounds}</b> 轮</span></div>
</div><div class="panel-body">
<div class="sc-tbl"><table class="sc-table"><thead><tr><th>id</th><th>状态</th><th>轮</th><th>停的档</th><th>边界档</th><th>任务</th><th>最近更新</th></tr></thead><tbody>${
    rows ||
    '<tr><td colspan="7" class="sc-empty">还没有循环长任务。要起一个，跟我说「替我循环做某事」，我判断是循环长任务就会先跟你确认，再 loop_start。</td></tr>'
  }</tbody></table></div>
<div class="sc-actions"><button class="btn" id="purge">清掉已结束的循环</button><button class="btn" id="pumpbtn" title="跟定时器同一个动作：到点的循环，现在往会话排一轮">现在推一轮</button><span id="pmsg"></span></div>
</div></section>

</div>
<script>
(function(){
  var STOP=["confirm","rounds","self"];
  var STOP_NAME={confirm:"一问一答",rounds:"定额",self:"自判"};
  var STOP_DESC={confirm:${JSON.stringify(STOP_DESC.confirm)},rounds:${JSON.stringify(STOP_DESC.rounds)},self:${JSON.stringify(STOP_DESC.self)}};
  var BND=["careful","normal","loose"];
  var BND_NAME={careful:"谨",normal:"常",loose:"放"};
  var BND_DESC={careful:${JSON.stringify(BOUNDARY_DESC.careful)},normal:${JSON.stringify(BOUNDARY_DESC.normal)},loose:${JSON.stringify(BOUNDARY_DESC.loose)}};
  var rpOn=${reportEvery ? "true" : "false"}, rpBtn=document.getElementById("report_switch");
  function paintRp(){ if(!rpBtn) return; rpBtn.className="sc-sw"+(rpOn?" on":""); rpBtn.setAttribute("aria-checked",rpOn?"true":"false"); var t=document.getElementById("report_state"); if(t) t.textContent=rpOn?"开":"关"; var x=document.getElementById("report_txt"); if(x) x.textContent=rpOn?"开 · 有结论就报":"关 · 不吭声"; }
  if(rpBtn) rpBtn.onclick=function(){ rpOn=!rpOn; paintRp(); };
  var stopEl=document.getElementById("stop_mode"), bndEl=document.getElementById("boundary"), maxEl=document.getElementById("max_rounds");
  function paintTicks(box,i){ var c=box.children; for(var k=0;k<c.length;k++) c[k].className = (k===i ? "on" : ""); }
  function paintStop(){
    var i=Number(stopEl.value)||0;
    document.getElementById("stop_name").textContent=STOP_NAME[STOP[i]];
    document.getElementById("stop_desc").textContent=STOP_DESC[STOP[i]];
    paintTicks(document.getElementById("stop_ticks"), i);
    document.getElementById("rounds_block").className = (STOP[i]==="rounds" ? "sc-block" : "sc-block sc-dim");
  }
  function paintBnd(){
    var i=Number(bndEl.value)||0;
    document.getElementById("boundary_name").textContent=BND_NAME[BND[i]];
    document.getElementById("boundary_desc").textContent=BND_DESC[BND[i]];
    paintTicks(document.getElementById("boundary_ticks"), i);
  }
  function paintMax(){ document.getElementById("max_rounds_val").textContent = maxEl.value; }
  stopEl.oninput=paintStop; bndEl.oninput=paintBnd; maxEl.oninput=paintMax;
  var advEl=document.getElementById("advance_minutes");
  function paintAdv(){ if(advEl) document.getElementById("advance_val").textContent=advEl.value; }
  if(advEl) advEl.oninput=paintAdv;
  paintStop(); paintBnd(); paintMax(); paintAdv(); paintRp();

  document.getElementById("save").onclick=async function(){
    var msg=document.getElementById("msg");
    var body={stop_mode:STOP[Number(stopEl.value)||0], max_rounds:Number(maxEl.value), boundary:BND[Number(bndEl.value)||0], self_approve:document.getElementById("self_approve").checked, auto_advance:document.getElementById("auto_advance").checked, advance_minutes:Number(document.getElementById("advance_minutes").value), report_every_round: rpOn};
    try{
      var r=await fetch("/plugins/selfcare/loop/config",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      var j=await r.json();
      msg.className=j.ok?"":"sc-err";
      msg.textContent=j.ok?"已保存（下一回起循环时用这套档）":"保存失败："+(j.error||"");
    }catch(e){ msg.className="sc-err"; msg.textContent="保存失败："+(e&&e.message||e); }
  };

  var purge=document.getElementById("purge"), pmsg=document.getElementById("pmsg");
  if (purge) purge.onclick=async function(){
    purge.disabled=true;
    try{
      var r=await fetch("/plugins/selfcare/loop/purge",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      var j=await r.json();
      if(!j.ok){ pmsg.className="sc-err"; pmsg.textContent="清不掉："+(j.error||""); purge.disabled=false; return; }
      pmsg.textContent = j.removed ? ("清掉了 "+j.removed+" 条已结束的循环") : "没有已结束的循环可清";
      if(j.removed) setTimeout(function(){ location.reload(); }, 700);
      purge.disabled=false;
    }catch(e){ pmsg.className="sc-err"; pmsg.textContent="清不掉："+(e&&e.message||e); purge.disabled=false; }
  };

  var pb=document.getElementById("pumpbtn");
  if(pb) pb.onclick=async function(){
    pb.disabled=true;
    try{
      var r=await fetch("/plugins/selfcare/loop/pump",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      var j=await r.json();
      pmsg.className=j.ok?"":"sc-err";
      pmsg.textContent = j.ok ? ("推进："+j.detail) : ("推不动："+(j.error||""));
    }catch(e){ pmsg.className="sc-err"; pmsg.textContent="推不动："+(e&&e.message||e); }
    pb.disabled=false;
  };
})();
</script></body></html>`;
}

/** 父页 /plugins/selfcare/：自诊的总览（子插件 + 巡检快照 + 修复档设置 + 留痕）。
 *  循环账与它的档位归子插件「自我迭代」（/plugins/selfcare/loop/），这里不重复。 */
export type HomeInput = {
  loops?: any[];
  snapshot?: any | null;
  cfg?: { repair_mode?: string; check_minutes?: number; check_enabled?: boolean; reload_allow?: string[] };
  repairs?: any[];
  services?: any[];
  plugins?: { id: string; status?: string }[] | null;
  wake?: { profiles?: number; enabled?: number } | null;
};

const REPAIR_MODES = ["observe", "ask", "auto"] as const;
const REPAIR_LABEL: Record<string, string> = { observe: "只记", ask: "问过再修", auto: "自主修" };
const REPAIR_DESC: Record<string, string> = {
  observe: "巡检只写快照：谁不健康、哪个服务没在听。不动手，修不修由你或我说了算。默认档。",
  ask: "巡检发现不健康只记成待修；你或我点头才调 selfcare_repair 动手（一次一个，过确认）。",
  auto: "巡检发现「已启用的插件不在 active」，自己 reload 插件；不起服务（服务没在听只记着「没在跑」，要起得你手动点或说一声）；留痕；同一个目标 10 分钟两次不成就不再试。",
};

export function renderSelfcareHomePage(d: HomeInput): string {
  const list = Array.isArray(d.loops) ? d.loops : [];
  const running = list.filter((l) => l?.status === "running").length;
  const done = list.filter((l) => l?.status === "done").length;
  const stopped = list.filter((l) => l?.status === "stopped").length;
  const totalRounds = list.reduce((a, l) => a + (Number(l?.round) || 0), 0);
  const wake = d.wake || { profiles: 0, enabled: 0 };

  const snap = d.snapshot || null;
  const cfg = d.cfg || {};
  const repairMode = (REPAIR_MODES as readonly string[]).includes(String(cfg.repair_mode)) ? String(cfg.repair_mode) : "observe";
  const repairIdx = Math.max(0, REPAIR_MODES.indexOf(repairMode as any));
  const checkMinutes = Math.min(120, Math.max(5, Math.round(Number(cfg.check_minutes) || 15)));
  const checkEnabled = cfg.check_enabled !== false;
  const reloadAllow: string[] = Array.isArray(cfg.reload_allow) ? cfg.reload_allow : [];
  const allowSet = new Set(reloadAllow);
  const pluginList: { id: string; status?: string }[] = Array.isArray(d.plugins) ? d.plugins : [];
  const knownIds = new Set(pluginList.map((p) => p.id));
  const extraAllow = reloadAllow.filter((id) => !knownIds.has(id));
  const allowRow = (id: string, on: boolean, note: string) =>
    '<label class="sc-allow-row"><button type="button" class="sc-sw' + (on ? ' on' : '') + '" data-id="' + esc(id) + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + esc(id) + ' 允许自主修"><span class="sc-sw-knob"></span></button><span class="sc-allow-id">' + esc(id) + '</span><span class="sc-dimtxt">' + esc(note) + '</span></label>';
  const allowRows = pluginList.map((p) => allowRow(p.id, allowSet.has(p.id), p.status || "")).join("")
    + extraAllow.map((id) => allowRow(id, true, "清单里没见到")).join("");
  const allowHtml = allowRows || (Array.isArray(d.plugins)
    ? '<p class="sc-empty">宿主插件清单里没有别的插件（自诊自己那几个不列）。</p>'
    : '<p class="sc-empty">宿主插件清单读不到，页面退回到只显示已选。</p>');
const checkDesc = (m: number) => `开着：每 ${m} 分钟自己巡检一遍，修复档「自主修」才顺手修，其它档只记不改。关着：到点不跑，手动「巡检一次」「按当前修复档跑一次」照常能用。`;
  const repairs: any[] = Array.isArray(d.repairs) ? d.repairs.slice(-12).reverse() : [];

  let snapBody = checkEnabled
    ? '<p class="sc-empty">还没巡检过。点下面「巡检一次」，或等定时器到点（每 ' + esc(checkMinutes) + " 分钟）。</p>"
    : '<p class="sc-empty">还没巡检过。定时巡检关着，点下面「巡检一次」。</p>';
  if (snap) {
    const p = snap.plugins || {};
    const hb = snap.hibernate || {};
    const unhealthy: any[] = Array.isArray(p.unhealthy) ? p.unhealthy : [];
    const svcs: any[] = Array.isArray(snap.services) ? snap.services : [];
    const quota: string[] = Array.isArray(snap.quota) ? snap.quota : [];
    const chips =
      `<div class="sc-sum">` +
      `<span>在跑 <b>${esc(p.active ?? 0)}</b></span>` +
      `<span>睡着 <b>${esc(p.sleeping ?? 0)}</b></span>` +
      `<span>停用 <b>${esc(p.stopped ?? 0)}</b></span>` +
      `<span>不健康 <b>${esc(unhealthy.length)}</b></span>` +
      `<span>可休眠 <b>${esc(hb.eligible ?? 0)}</b></span>` +
      `</div>`;
    const unhealthyHtml = unhealthy.length
      ? `<div class="sc-bad"><b>不健康：</b>${unhealthy
          .map((u: any) => `<code>${esc(u.id)}</code> <span class="sc-dimtxt">${esc(u.status)}${u.error ? `：${esc(u.error)}` : ""}</span>`)
          .join(" · ")}</div>`
      : `<div class="sc-good">没有不健康的插件。</div>`;
    const svcsHtml = svcs.length
      ? `<div class="sc-svc">${svcs
          .map((s: any) => {
            const cls = s.up === true ? "sc-up" : s.up === false ? "sc-down" : "sc-unknown";
            const mark = s.up === true ? "● 在听" : s.up === false ? "○ 不在听" : "? 未查";
            return `<span class="sc-chip ${cls}"${s.note ? ` title="${esc(s.note)}"` : ""}>${esc(s.label || s.name)} · ${mark}</span>`;
          })
          .join("")}</div>`
      : "";
    const quotaHtml = quota.length ? `<div class="sc-quota">额度：${esc(quota.join(" · "))}</div>` : "";
    snapBody =
      `<div class="sc-meta">上次巡检 ${esc(fmtTime(snap.at))}</div>` +
      chips +
      unhealthyHtml +
      svcsHtml +
      quotaHtml;
  }

  const repairRows = repairs
    .map(
      (r: any) =>
        `<tr><td class="sc-time">${esc(fmtTime(r.at))}</td><td class="sc-nw"><code>${esc(r.action)}</code></td><td class="sc-nw"><code>${esc(r.target)}</code></td>` +
        `<td>${r.ok ? '<span class="sc-st sc-st-done">成</span>' : '<span class="sc-st sc-st-stopped">没成</span>'}</td>` +
        `<td class="sc-task">${esc(r.detail || "")} <span class="sc-dimtxt">(${esc(r.by || "")})</span></td></tr>`,
    )
    .join("");

  const modeTicks = REPAIR_MODES.map(
    (x) => `<span${x === REPAIR_MODES[repairIdx] ? ' class="on"' : ""}>${REPAIR_LABEL[x]}</span>`,
  ).join("");

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>自诊</title>
<link rel="stylesheet" href="/ui/styles.css">
<style>
body{font:14px/1.6 system-ui,"Segoe UI","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--text);margin:0}
.sc-wrap{padding:22px clamp(14px,2.2vw,30px);width:100%;max-width:none;margin:0 auto;box-sizing:border-box}
.sc-lead{margin:0 0 16px;color:var(--muted);font-size:13px}
.sc-lead b{color:var(--text);font-weight:600}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);margin:0 0 16px;overflow:hidden}
.panel-header{padding:14px 18px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.panel-header h2{margin:0;font-size:14px;font-weight:600}
.panel-body{padding:14px 18px}
.sc-subs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px}
.sc-sub{display:flex;flex-direction:column;gap:6px;padding:14px 16px;border:1px solid var(--line);border-radius:10px;background:var(--bg)}
.sc-sub h3{margin:0;font-size:14px;font-weight:600}
.sc-sub h3 code{font-size:12px;color:var(--muted);font-weight:400;margin-left:6px}
.sc-sub p{margin:0;font-size:12.5px;color:var(--muted);line-height:1.6}
.sc-sub .sc-tools{font-size:12px;color:var(--muted)}
.sc-sub .sc-tools code{background:var(--accent-soft);color:var(--accent);padding:1px 5px;border-radius:5px;font-size:11.5px;margin-right:4px}
.sc-sum{font-size:12px;color:var(--muted);display:flex;gap:12px;flex-wrap:wrap;margin:0 0 8px}
.sc-sum b{color:var(--text);font-weight:600}
.sc-sub .sc-actions{margin-top:auto;padding-top:6px}
.sc-meta{font-size:12px;color:var(--muted);margin:0 0 6px}
.sc-good{font-size:12.5px;color:var(--green);margin:2px 0 8px}
.sc-bad{font-size:12.5px;color:#dc2626;margin:2px 0 8px;word-break:break-word}
.sc-bad code{font-size:12px}
.sc-svc{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px}
.sc-chip{font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);white-space:nowrap}
.sc-up{color:var(--green);border-color:rgba(45,157,120,.35)}
.sc-down{color:#dc2626;border-color:rgba(220,38,38,.3)}
.sc-unknown{color:var(--muted)}
.sc-quota{font-size:12.5px;color:var(--muted);margin:4px 0}
.sc-dimtxt{color:var(--muted);font-size:12px}
.sc-table{width:100%;border-collapse:collapse;font-size:13px}
.sc-table th{text-align:left;font-weight:600;color:var(--muted);font-size:12px;padding:0 16px 8px 0;border-bottom:1px solid var(--line);white-space:nowrap}
.sc-table td{padding:11px 16px 11px 0;border-bottom:1px solid var(--line);vertical-align:top}
.sc-table tr:last-child td{border-bottom:none}
.sc-table code{font-size:12px;color:var(--muted)}
.sc-table td.sc-nw,.sc-table td.sc-id{white-space:nowrap}
.sc-table th:last-child,.sc-table td:last-child{padding-right:0}
.sc-task{word-break:break-word;white-space:normal;width:100%;min-width:280px}
.sc-time{color:var(--muted);font-size:12px;white-space:nowrap}
.sc-st{font-size:12px;padding:2px 8px;border-radius:999px;background:var(--accent-soft);color:var(--accent);white-space:nowrap}
.sc-st-done{background:rgba(45,157,120,.12);color:var(--green)}
.sc-st-stopped{background:rgba(129,134,150,.14);color:var(--muted)}
.sc-empty{color:var(--muted);font-size:13px;padding:2px 0;margin:0}
.sc-block{margin:0 0 18px;min-width:0}
.sc-sw-row{display:flex;align-items:center;gap:12px;margin:6px 0 0}
.sc-sw{position:relative;flex:none;width:50px;height:26px;padding:0;border:none;border-radius:999px;background:#c7ccd4;cursor:pointer;transition:background .18s ease;font:inherit}
.sc-sw:hover{filter:brightness(1.03)}
.sc-sw.on{background:var(--accent)}
.sc-sw-knob{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.28);transition:left .18s ease}
.sc-sw.on .sc-sw-knob{left:27px}
.sc-sw-txt{font-size:15px;color:var(--muted)}
.sc-sw.on + .sc-sw-txt{color:var(--text,inherit);font-weight:600}
.sc-allow{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr));gap:0 22px}
.sc-allow-row{display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--line);font-size:13px;min-width:0}
.sc-allow-id{font-family:ui-monospace,Consolas,monospace;font-size:12.5px;overflow-wrap:anywhere}
.sc-allow-row .sc-dimtxt{flex:none}

.sc-block-h{display:flex;align-items:baseline;gap:8px;font-size:13px;font-weight:600;margin-bottom:2px}
.sc-cur{color:var(--accent);font-weight:600}
.sc-range{width:100%;max-width:520px;accent-color:var(--accent);height:24px;cursor:pointer;display:block}
.sc-ticks{display:flex;justify-content:space-between;max-width:520px;font-size:12px;color:var(--muted)}
.sc-ticks .on{color:var(--accent);font-weight:600}
.sc-desc{margin:4px 0 0;font-size:12.5px;color:var(--muted);line-height:1.6;max-width:640px;min-height:2.6em}
.sc-actions{margin-top:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
#msg,#imsg{font-size:13px;color:var(--green)}
.sc-err{color:#dc2626}
.btn{display:inline-block;padding:7px 14px;border-radius:8px;border:1px solid var(--line);background:var(--surface);color:var(--text);text-decoration:none;font-size:13px;cursor:pointer}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.sc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:0 28px;align-items:start}
.sc-grid>*{min-width:0}
.sc-grid>.opts,.sc-grid>.sc-actions,.sc-grid>.sc-own{grid-column:1/-1}
.sc-tbl{overflow-x:auto;max-width:100%}
@media (max-width:1100px){.sc-allow{grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))}}
@media (max-width:640px){.sc-wrap{padding:14px}.sc-table{display:block;overflow-x:auto}.sc-allow{grid-template-columns:1fr}}
</style></head>
<body><div class="sc-wrap">
<p class="sc-lead"><b>自诊</b>是我的自主层：没人催也能自己看见、自己判断、自己动手的那一层。干活的都在子插件里，点进去用；这一页是总览——巡检快照、修复档位、修复留痕。</p>

<section class="panel"><div class="panel-header"><h2>子插件</h2></div><div class="panel-body">
<div class="sc-subs">
  <div class="sc-sub">
    <h3>自我迭代 <code>selfcare/loop</code></h3>
    <p>循环长任务：一轮接一轮自己转，每轮自己挑派给谁（自己 / 无头 agent）、拿回结果写回状态，跑完留账、断了能续。</p>
    <div class="sc-tools"><code>loop_status</code><code>loop_start</code><code>loop_round</code><code>loop_close</code></div>
    <div class="sc-sum"><span>进行中 <b>${running}</b></span><span>完成 <b>${done}</b></span><span>停手 <b>${stopped}</b></span><span>共 <b>${totalRounds}</b> 轮</span></div>
    <p>循环账、停的档 / 定额轮数 / 边界档 / 自批 等设置，都在它自己的页面里。</p>
    <div class="sc-actions"><a class="btn primary" href="/#plugin:selfcare%2Floop" target="_top">进入 · 自我迭代 →</a></div>
  </div>
  <div class="sc-sub">
    <h3>自我唤醒 <code>selfcare/wake</code></h3>
    <p>到点自己开一轮：按分页的间隔、内容、会话投一轮；你的话永远排在前面。分页各有一套定时器和上限。</p>
    <div class="sc-tools"><code>self_wake_status</code><code>self_wake_now</code></div>
    <div class="sc-sum"><span>分页 <b>${esc(wake.profiles ?? 0)}</b></span><span>开着 <b>${esc(wake.enabled ?? 0)}</b></span></div>
    <p>间隔、唤醒内容、落哪条会话都在它自己的页面里设。</p>
    <div class="sc-actions"><a class="btn primary" href="/#plugin:selfcare%2Fwake" target="_top">进入 · 自我唤醒 →</a></div>
  </div>
</div>
</div></section>

<section class="panel"><div class="panel-header"><h2>巡检快照</h2>
<button class="btn" id="inspect">巡检一次</button>
<button class="btn" id="tickbtn" title="跟定时器跑的是同一个动作：巡检一遍，修复档是自主修时顺手修">按当前修复档跑一次</button>
</div><div class="panel-body" id="snap">${snapBody}<div id="imsg"></div></div></section>

<section class="panel"><div class="panel-header"><h2>修复档位</h2></div><div class="panel-body">
<div class="sc-grid">
<div class="sc-block">
  <div class="sc-block-h">定时巡检</div>
  <div class="sc-sw-row"><button type="button" class="sc-sw${checkEnabled ? " on" : ""}" id="check_switch" role="switch" aria-checked="${checkEnabled ? "true" : "false"}" aria-label="定时巡检"><span class="sc-sw-knob"></span></button><span class="sc-sw-txt" id="check_state">${checkEnabled ? "开 · 到点自己巡检" : "关 · 只靠手动"}</span></div>
  <p class="sc-desc" id="check_desc">${checkDesc(checkMinutes)}</p>
</div>
<div class="sc-block">
  <div class="sc-block-h">修复档 <span class="sc-cur" id="repair_name">${REPAIR_LABEL[REPAIR_MODES[repairIdx]]}</span></div>
  <input class="sc-range" type="range" id="repair_mode" min="0" max="2" step="1" value="${repairIdx}" aria-label="修复档">
  <div class="sc-ticks" id="repair_ticks">${modeTicks}</div>
  <p class="sc-desc" id="repair_desc">${REPAIR_DESC[REPAIR_MODES[repairIdx]]}</p>
</div>
<div class="sc-block">
  <div class="sc-block-h">巡检间隔 <span class="sc-cur" id="check_val">${esc(checkMinutes)}</span> 分钟</div>
  <input class="sc-range" type="range" id="check_minutes" min="5" max="120" step="5" value="${esc(checkMinutes)}" aria-label="巡检间隔（分钟）">
  <p class="sc-desc">多久自己巡检一次（5–120 分钟，默认 15）。巡检很轻：读一次 /api/status、看几个端口，不调模型。修复档选「自主修」时，巡检才会动手。</p>
</div>
</div>
<div class="sc-actions"><button class="btn primary" id="save">保存</button><span id="msg"></span></div>
</div></section>

<section class="panel"><div class="panel-header"><h2>自主修名单</h2><span class="sc-dimtxt">只 reload 打勾的这些；默认空＝谁都不自动动</span></div><div class="panel-body">
<p class="sc-desc">修复档选「自主修」时，巡检只会 reload 这里开着的插件（没开的一个都不动）。名单从宿主插件清单读；开关点了立刻保存。</p>
<div id="allow_list" class="sc-allow">${allowHtml}</div>
<div class="sc-actions"><span id="amsg" class="sc-dimtxt"></span></div>
</div></section>

<section class="panel"><div class="panel-header"><h2>修复留痕</h2><span class="sc-dimtxt">最近 12 条</span></div><div class="panel-body">
<div class="sc-tbl"><table class="sc-table"><thead><tr><th>时间</th><th>动作</th><th>目标</th><th>成没成</th><th>说明</th></tr></thead><tbody>${
    repairRows ||
    '<tr><td colspan="5" class="sc-empty">还没修过什么。等巡检发现不健康的插件或没在听的服务，再来。</td></tr>'
  }</tbody></table></div>
</div></section>
</div>
<script>
(function(){
  var RM=["observe","ask","auto"];
  var RM_NAME={observe:"只记",ask:"问过再修",auto:"自主修"};
  var RM_DESC={observe:${JSON.stringify(REPAIR_DESC.observe)},ask:${JSON.stringify(REPAIR_DESC.ask)},auto:${JSON.stringify(REPAIR_DESC.auto)}};
  var rmEl=document.getElementById("repair_mode"), cmEl=document.getElementById("check_minutes");
  function paintTicks(box,i){ var c=box.children; for(var k=0;k<c.length;k++) c[k].className=(k===i?"on":""); }
  function paintRm(){
    var i=Number(rmEl.value)||0;
    document.getElementById("repair_name").textContent=RM_NAME[RM[i]];
    document.getElementById("repair_desc").textContent=RM_DESC[RM[i]];
    paintTicks(document.getElementById("repair_ticks"), i);
  }
  function paintCm(){ document.getElementById("check_val").textContent=cmEl.value; var d=document.getElementById("check_desc"); if(d) d.textContent="开着：每 "+cmEl.value+" 分钟自己巡检一遍，修复档「自主修」才顺手修，其它档只记不改。关着：到点不跑，手动「巡检一次」「按当前修复档跑一次」照常能用。"; }
  var ceOn=${checkEnabled ? "true" : "false"}, ceBtn=document.getElementById("check_switch");
  function paintCe(){ if(!ceBtn) return; ceBtn.className="sc-sw"+(ceOn?" on":""); ceBtn.setAttribute("aria-checked",ceOn?"true":"false"); var st=document.getElementById("check_state"); if(st) st.textContent=ceOn?"开 · 到点自己巡检":"关 · 只靠手动"; }
  rmEl.oninput=paintRm; cmEl.oninput=paintCm; paintRm(); paintCm(); paintCe();

  var msg=document.getElementById("msg");
  async function saveCfg(){
    var body={repair_mode:RM[Number(rmEl.value)||0], check_minutes:Number(cmEl.value), check_enabled: ceOn};
    try{
      var r=await fetch("/plugins/selfcare/config",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      var j=await r.json();
      msg.className=j.ok?"":"sc-err";
      msg.textContent=j.ok?"已保存（定时巡检 "+(j.config.check_enabled?"开":"关")+"，巡检间隔 "+j.config.check_minutes+" 分钟，修复档 "+RM_NAME[j.config.repair_mode]+"）":"保存失败："+(j.error||"");
    }catch(e){ msg.className="sc-err"; msg.textContent="保存失败："+(e&&e.message||e); }
  }
  document.getElementById("save").onclick=saveCfg;
  var al=document.getElementById("allow_list"), amsg=document.getElementById("amsg");
  if(al){
    // 点一下立刻存：请求排成一队，前一条没完不发下一条，免得乱序把刚点的又盖回去；
    // 存失败就把这一下退回去（开关不能看着是开、其实没存上）。
    var alChain=Promise.resolve();
    al.addEventListener("click", function(ev){
      var b=ev.target && ev.target.closest ? ev.target.closest(".sc-sw") : null;
      if(!b || !b.dataset || !b.dataset.id) return;
      var want = b.classList.toggle("on"); b.setAttribute("aria-checked", want?"true":"false");
      b.disabled=true;
      alChain = alChain.then(async function(){
        var ids=[]; var all=al.querySelectorAll(".sc-sw.on"); for(var i=0;i<all.length;i++) ids.push(all[i].dataset.id);
        try{
          var r=await fetch("/plugins/selfcare/config",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reload_allow:ids})});
          var j=await r.json();
          if(j && j.ok){ if(amsg){ amsg.className="sc-dimtxt"; amsg.textContent="已保存：名单 "+ids.length+" 个"; } }
          else {
            if(b.classList.contains("on")===want){ b.classList.toggle("on"); b.setAttribute("aria-checked", (!want)?"true":"false"); }
            if(amsg){ amsg.className="sc-err"; amsg.textContent="保存失败："+((j&&j.error)||""); }
          }
        }catch(e){
          if(b.classList.contains("on")===want){ b.classList.toggle("on"); b.setAttribute("aria-checked", (!want)?"true":"false"); }
          if(amsg){ amsg.className="sc-err"; amsg.textContent="保存失败："+(e&&e.message||e); }
        }
        b.disabled=false;
      });
    });
  }
  if(ceBtn) ceBtn.onclick=async function(){ ceOn=!ceOn; paintCe(); await saveCfg(); };

  var ins=document.getElementById("inspect"), imsg=document.getElementById("imsg");
  if(ins) ins.onclick=async function(){
    ins.disabled=true; imsg.textContent="巡检中…";
    try{
      var r=await fetch("/plugins/selfcare/inspect",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      var j=await r.json();
      if(j.ok){ imsg.textContent="好了，刷新页面看快照。"; setTimeout(function(){location.reload();}, 500); }
      else { imsg.className="sc-err"; imsg.textContent="巡检失败："+(j.error||""); ins.disabled=false; }
    }catch(e){ imsg.className="sc-err"; imsg.textContent="巡检失败："+(e&&e.message||e); ins.disabled=false; }
  };

  var tk=document.getElementById("tickbtn");
  if(tk) tk.onclick=async function(){
    tk.disabled=true; imsg.textContent="巡检中…";
    try{
      var r=await fetch("/plugins/selfcare/tick",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      var j=await r.json();
      if(j.ok){
        var n=(j.repaired||[]).length;
        imsg.textContent = n ? ("修了 "+n+" 条，刷新页面看记录。") : "巡检完了，没动手（修复档不是自主修，或者都健康）。";
        setTimeout(function(){ location.reload(); }, 700);
      } else { imsg.className="sc-err"; imsg.textContent="失败："+(j.error||""); tk.disabled=false; }
    }catch(e){ imsg.className="sc-err"; imsg.textContent="失败："+(e&&e.message||e); tk.disabled=false; }
  };
})();
</script></body></html>`;
}
