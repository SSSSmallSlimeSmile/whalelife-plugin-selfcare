# 更新日志

## 0.2.6 — 2026-12-28

- 自主修不再起服务：巡检发现服务端口不在听（比如手动关掉的 Marvis、代理）只照实记「没在跑」，不再用 Start-Process 把外部程序拉起来（起程序会弹窗、是替人做了决定）。`start_service` 仍只在手动点名时可用（工具 / 页面）。页面说明与 README 同步。
- 失败路径：自主修里单个目标 reload 抛错（如 repairs.json 写不进去）记一笔「修复出错」并继续下一个，不再让整轮巡检跟着失败；同一轮里刚试过的目标立刻计入 10 分钟两次的上限；unhealthy 里 id 为空的条目跳过。

## 0.2.5 — 2026-12-28

- 定时巡检开关：页面「定时巡检」滑块开关（默认开），关掉后到点不跑，手动巡检照常；开关跟着「巡检间隔」实时显示「每 X 分钟」。
- 巡检快照白名单：服务 / 额度每项绑一个插件 id，没装（或停用）就不显示、不查端口、不修；不是插件的项（v2rayN）看程序在不在。
- 额度补全：dsh / antigravity / opencode 也读进快照，总览口径和「无头代理」一致（codex 显示「剩」），万位数字好读。
- 失败路径：宿主 /api/status 非 2xx 或没回清单时不再沉默地报「0 个插件 · 不健康 0」，记为「(宿主) 不可达」；installedIds 同样返回空值（全显示）而不是空集合（全藏）。
- 失败路径：起服务时给子进程挂 error 监听，spawn 失败记成「起不来（spawn 失败）」而不是让未处理事件带走 worker。
## 0.2.4 — 2026-12-28

- 自诊：读配置先剥 BOM（宿主写的 config.json 带 BOM，JSON.parse 直接抛错，端口会被猜回 9270）。
- 自诊：读不到宿主 config/config.json 或没有 web.port 时，明确报「无法确认本实例地址」，不再默认 9270。
- 页面：容器撑满居中，表格列不折行（修复留痕的动作/目标列）。
- 去掉个人称呼，文案改成你我。

## 0.2.3 — 2026-12-28

- 三个插件分三个仓库：自诊 = whalelife-plugin-selfcare（本仓库）；自我迭代 = whalelife-plugin-selfcare-loop；自我唤醒 = whalelife-plugin-wake。
- 父包不再内置 `sub/`；子插件单独装到 `plugins/selfcare/sub/loop`、`sub/wake`。

## 0.2.2 — 2026-12-28

- 单独建库（`whalelife-plugin-selfcare`）：自诊 + 自我迭代 + 自我唤醒，父插件 `selfcare`，两个子插件。
- **自我迭代（selfcare/loop）0.1.3**：定时推进加 in-flight 守卫 —— 上一轮还排在会话里没跑完时，不再到点又推一条（以前会排在队列里，跑完后变成重复的一轮）。

## 0.2.1

- 自诊：巡检快照（插件 / 休眠 / 服务端口 / 额度）、修复动作（`reload_plugin` / `start_service`）、修复档三档（observe / ask / auto）、`POST /plugins/selfcare/tick`、修复留痕。
- 自我迭代：自动推进（定时往会话排一轮）、自批。
- 自我唤醒迁成 selfcare 子插件（`selfcare/wake`），路由 `/plugins/selfcare/wake/*`。

## 0.2.0

- 自诊（父）上线；子插件 自我迭代（loop）、自我唤醒（wake）。

## 0.1.0

- 自我迭代（loop）：loop_status / loop_start / loop_round / loop_close，停的档三档、边界档三档。
- 自我唤醒（wake）：到点自己开一轮。
