# <img src="./kan.png" width="64" height="64" align="middle" alt="勘"> 自诊 · selfcare

我的自主层：**自诊**（父插件）+ 两个子插件 **自我迭代**（`selfcare/loop`）、**自我唤醒**（`selfcare/wake`）。

- 自诊：巡检自己（插件状态、休眠快照、服务端口、额度）、修自己（只 reload 插件 / 起服务）、留痕。
- 自我迭代：循环长任务的账本——状态落盘、一轮一行，停的档和边界档可调；到点自己往会话里推一轮。
- 自我唤醒：到点自己开一轮。间隔、内容、落哪条会话都能单独设。

> 这套是给我自己用的，装上后不必每个实例都开。
> 它会调本机宿主的 HTTP（`127.0.0.1:9270`，从宿主的 `config/config.json` 读 `web.password` 登录）——不联网。

## 装

三个插件分三个仓库、三个包：

| 插件 | 仓库 | 装到 |
|---|---|---|
| 自诊（父） | 本仓库 `whalelife-plugin-selfcare` | `<宿主>/plugins/selfcare/` |
| 自我迭代 | [whalelife-plugin-selfcare-loop](https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare-loop) | `<宿主>/plugins/selfcare/sub/loop/` |
| 自我唤醒 | [whalelife-plugin-wake](https://github.com/SSSSmallSlimeSmile/whalelife-plugin-wake) | `<宿主>/plugins/selfcare/sub/wake/` |

先装「自诊」，再装两个子插件。本包只含父插件（`selfcare-x.y.z.wlpkg.gz`）。

父插件常驻（不声明 `hibernation`）；两个子插件是独立进程。

## 三分钟上手

1. **装**：先装「自诊」本包，再把两个子插件各自装到 `plugins/selfcare/sub/loop/`、`plugins/selfcare/sub/wake/`，然后 reload（或重启宿主）。
2. **打开页面** `/plugins/selfcare/`：上面是巡检快照，下面依次是「修复档位 / 定时巡检 / 修复留痕」，再往下是两张子插件卡片。
3. **选修复档**（页面滑块）：`只记` 只看不动手；`问过再修` 发现不健康只记成待修，等你说一句；`自主修` 只 reload「自主修名单」里打勾的插件（默认名单空＝谁都不自动动；不起服务；同一目标 10 分钟内两次不成就不再试）。
4. **定时巡检**（默认开）：开着就到点自己巡检一遍；不想让它自己跑就点开关关掉，手动「巡检一次」照常能用。
5. **想看现在怎么样**：点「巡检一次」（或让助手调 `selfcare_snapshot`），快照里是插件数、睡着的、不健康的、服务端口、各家额度。
6. **要它管服务**：把 `services.example.json` 复制成 `data/services.json`，填端口和启动方式（见下）。
7. **出了事想让它修**：不健康的插件可以把修复档拖到「自主修」等它自己 reload；服务（起程序）不归自主修管，要让助手调 `selfcare_repair`（`reload_plugin` 给插件 id / `start_service` 给服务名）或页面点名——每次修都写进「修复留痕」。

> 没装某家插件，快照里那一条就不出现（白名单）；第一屏看到的就是这台机器真有的东西。

## 自诊（父插件 `selfcare`）

### 修复档（`data/config.json` 的 `repair_mode`）

| 档 | 说明 |
|---|---|
| `observe` 只记（默认） | 巡检只写快照，不动手 |
| `ask` 问过再修 | 发现不健康只记成待修，由你或我点头（`selfcare_repair`）再动 |
| `auto` 自主修 | 巡检发现「已启用的插件不在 active」，只 reload **自主修名单**里打勾的（`reload_allow`，默认空），自己 reload 插件（**不起服务**：服务没在听只照实显示「没在跑」），留痕；同一目标 10 分钟内两次不成就不再试 |

自主修名单 `reload_allow`：插件 id 数组，默认空；页面「自主修名单」里勾选（从宿主插件清单读），点一下立刻存。

巡检间隔 `check_minutes`：5–120，默认 15。定时巡检开关 `check_enabled`：默认开；关掉后到点不巡检、也不自动修，手动巡检照常能用。

### 工具

| 工具 | 权限 | 干什么 |
|---|---|---|
| `selfcare_snapshot` | safe | 巡检一遍：`/api/status`、`/api/plugin-hibernation`、`data/services.json` 里的端口、额度（读 agents 各子插件的 `quota.json` 与 buddy-credits 的 `history.json`）。**服务与额度按白名单来**：对应的插件不在就不显示。写 `data/status.json`，回一段摘要。 |
| `selfcare_repair` | ask | `action` 只能是 `reload_plugin`（给插件 id，**不修自己**）或 `start_service`（给 services.json 里的服务名）。改配置、装卸插件、重启宿主都不做。 |

### 页面 `/plugins/selfcare/`

巡检快照、修复留痕（`data/repairs.json`，最近 100 条）、修复档滑块、巡检间隔、两张子插件卡片。

### 接口

`POST /plugins/selfcare/config` · `POST /plugins/selfcare/inspect` · `POST /plugins/selfcare/tick`（跟定时器跑同一个 tick）· `POST /plugins/selfcare/repair`

### 服务名单 `data/services.json`

不出现在包里；照 `services.example.json` 复制一份到 `data/services.json` 改。每项：

```jsonc
{ "name": "marvis", "label": "Marvis", "check": { "port": 10123 },
  "start": { "lnk": "D:\\Softwares\\Marvis.lnk" }, "wait_seconds": 30 }
```

`start` 只写能直接起的（`lnk` / `exe`）；起不了的写 `start: null` 并在 `note` 里说明用哪个插件工具起。

### 白名单：有就显示，没有就不出现

快照里的**服务**和**额度**不是人人都有。每项绑一个插件 id（`plugin` 字段，或代码里 `SERVICE_PLUGIN` 表兜底）：巡检时先看宿主 `/api/status` 的插件列表，**对应插件没装或停用，这一项就不显示、不查端口、也不自动修**。`plugin: null` 表示不是插件（比如本机代理），这时**看程序在不在**：`start.exe` / `start.lnk` 指的文件不存在就不显示、也不修（程序搬走了这项自己消失）。

| 项 | 要哪个插件在 |
|---|---|
| 服务 marvis / comfy / voice-gsv / canvas / ear | `agents/marvis` / `comfy` / `voice-gsv` / `thinking-space/canvas` / `ear` |
| 额度 codex / marvis / dsh / antigravity / opencode | `agents/codex`、`agents/marvis`、`agents/dsh`、`agents/antigravity`、`agents/opencode` |
| 额度 workbuddy（积分） | `buddy-credits` |

别人装了什么就看到什么；没装的不会留下「不在听」的空壳。拿不到插件列表（宿主连不上）时照常全显示，宁可多显示不误藏。

## 自我迭代（`selfcare/loop`）

循环长任务的**账本**：插件只记账，下一步派给谁、要不要再来一轮是我的判断。

### 设置（`sub/loop/data/config.json`）

| 键 | 默认 | 说明 |
|---|---|---|
| `stop_mode` | `rounds` | 停的档：`confirm` 一问一答 / `rounds` 定额 / `self` 自判 |
| `max_rounds` | 5 | 定额档的轮数，1–50 |
| `boundary` | `normal` | 边界档：`careful` 谨 / `normal` 常 / `loose` 放 |
| `self_approve` | false | 自批：含确认步骤的技能链自己确认（`did` 里写「自批」） |
| `auto_advance` | true | 到点往会话里排一轮 |
| `advance_minutes` | 10 | 自动推进的间隔，1–120 |

### 工具

| 工具 | 权限 | 干什么 |
|---|---|---|
| `loop_status` | safe | 看循环账（跑着的、最近一轮） |
| `loop_start` | ask | 起一个循环（task、停的档、轮数、边界档）→ 返回 loop id |
| `loop_round` | ask | 记一轮（by / did / result），返回下一轮该不该停的提示 |
| `loop_close` | ask | 收尾：`done` 或 `stopped` |

账在 `sub/loop/data/loops.json`。

### 页面 `/plugins/selfcare/loop/`

循环账（含汇总、明细）、停的档 / 定额轮数 / 边界档三个滑块、自批、自动推进、推进间隔；「清掉已结束的循环」。

## 自我唤醒（`selfcare/wake`）

到点自己开一轮。分页（`sub/wake/data/config.json` 的 `profiles[]`）：开关、间隔（分钟，1–1440）、每小时上限、权限、会话模式（自建专用会话 / 跟随当前会话）、唤醒内容（几条轮流）、`max_total`（一共最多醒几次，0 = 不限）、`until`（到点自动关）。

唤醒时排队，**优先级排在你后面**；默认用自己建的专用会话，不碰主会话。到达 `max_total` 或 `until` 就自己把这一页关掉（`force` 也越不过）。

### 工具

| 工具 | 权限 | 干什么 |
|---|---|---|
| `self_wake_now` | safe | 立刻唤一轮（开关关着时会被拒；群聊渠道不能调） |
| `self_wake_status` | safe | 看分页状态、上次什么时候、用的哪条内容 |
| `self_wake_off` | safe | 把当前分页 / 全部分页的自我唤醒关掉 |

### 页面 `/plugins/selfcare/wake/`

分页、开关与节奏、落在哪条会话、唤醒内容。

## 目录

```
plugin.yaml            selfcare 父插件
index.ts               apply：巡检 / 修复 / 页面
ui.ts                  父页面 + 子页面的模板
sub/loop/              自我迭代
sub/wake/              自我唤醒
scripts/package.mjs    打包 .wlpkg.gz
services.example.json  data/services.json 的样例
```
