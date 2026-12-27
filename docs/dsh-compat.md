# DSH 兼容性矩阵

本文件只记录 `dsh-permission-defaults` 在 DSH 各版本上的**实测**结论与所依赖的公开接缝。未列出的版本没有逐版本验证，不作推断。

## 结论矩阵（measuredAt 2026-12-24）

| DSH 版本 | 渠道 / 场景 | 结论 | 证据（仓库相对路径） |
|---|---|---|---|
| `0.2.2-rc.5` | 旧版宿主：只声明并渲染 `settings.general.item` | 通过 | `.dsh/lab-evidence/v0.2.3/rc5-report.json`（26 项断言） |
| `0.3.0-rc.4` | npm `latest`；桌面安装态 | 通过 | `.dsh/lab-evidence/v0.2.3/rc4-report.json`（26 项断言） |
| `0.3.0-rc.5` | npm `next` | 通过 | `.dsh/lab-evidence/compat-20261224/rc5-report.json`（32 项断言） |
| `0.4.0-alpha.1` | npm `alpha`（未发布渠道） | 通过（前瞻，不承诺后续 alpha） | `.dsh/lab-evidence/compat-20261224/alpha-report.json`（29 项断言） |

四个平面都在隔离 `DSH_HOME` 中运行：模型端点只指向本地 route-probe 假 key（**virtual / 零真实额度消耗**），由无头 Edge 通过 CDP 做真实鼠标点击。每个平面都断言：设置页恰为 2 个 `.dsh-pd-row`、权限说明只出现一套、真实点选只把值写进本插件配置、新建根会话日志拿到 `permission/preset` 与 `team/mode{enabled:true}`，并核验 route-probe 请求数 0、Host stderr 为空、浏览器运行时异常 0。

## 本插件依赖的公开接缝

客户端：

- 设置槽位 `settings.general.group.display.item`（现代）与 `settings.general.item`（旧版回退），以及 `ctx.slots.inject` / `ctx.slots.register` 的 `{name,id,order,priority,locale,inject}` 选项与「同 id 取最低 priority」的遮蔽语义。
- `ctx.configForms.get(namespace)` 的 `getSnapshot()`（`status` / `value` / `writable`）与 `set(field, value)`。
- `ctx.remote.permissionPresets.catalog()` 与 `ctx.remote.$on("permission-presets/catalog-changed")`。
- `ctx.locale.register(namespace, {zh, en})`。
- 可选 `ctx.inject(["sessions"])` 的 `sessions.list.getSnapshot()/subscribe()`、`projectionsBySession[id].values`、`sessions.refresh()`。
- 客户端 primitives 导出：`Menu`、`RiskConfirmation`、`IconChevronDownOutlineRegular`。

Host：

- `ctx.permissionPresets` 的 `names` / `current(session)` / `set(session, preset)`。
- 可选 `ctx.agentTeams` 的 `isEnabled(agent)` / `setEnabled(agent, enabled, signal)`。
- `agent/created` 事件的 `{ agent, source, signal }` 与会话头 `isSeeded` / `origin` / `delegationDepth`。

## 静态审计方法与结果

对 7 个接缝包（`dsh-client-ui-settings-general`、`dsh-client-ui-slots`、`dsh-client-ui-permission-presets`、`dsh-client-ui-settings`、`dsh-client-ui-primitives`、`dsh-permission-presets`、`dsh-agent-team`）与 8 个基础设施包（模块加载器、cordis client runner、locale、remotes、connection、session controller、settings controller、settings-models），按 npm 文件树哈希逐文件比对三个版本。逐包明细见 `.dsh/lab-evidence/compat-20261224/static-audit.json`。

### `0.3.0-rc.4` → `0.3.0-rc.5`

- 7 个接缝包中只有 `dsh-client-ui-settings-general/lib/client.js` 有变化，且唯一差异是硬编码版本号字符串 `0.3.0-rc.4` → `0.3.0-rc.5`。
- 基础设施中只有 `dsh-client-modules/lib/index.js` 有变化，唯一差异是硬编码 commit 号 `63fc956` → `2166715`。
- 其余包仅有 `package.json` 版本字段变化。

即：rc.5 对本插件没有功能面改动，运行实测也一致（32 项断言全过）。

### `0.3.0-rc.5` → `0.4.0-alpha.1`

接缝全部保留：

- 两个设置槽位仍由 `settings-general` 声明并渲染：`general` 组渲染 `settings.general.item`，`display` 组渲染 `settings.general.group.display.item`，均为 `kind: list` / `scope: root`。
- 官方权限行仍注册在分组槽位、`id: permission`、`order: 0`、不设 `priority`，因此本插件 `priority: -1` 依旧遮蔽它。
- 槽位核心 `dsh-client-ui-slots` 的 client 产物逐字节一致；config form 快照契约（`status` / `value` / `writable`）逐字节一致。
- `permission-presets/catalog-changed` 与 `remote.permissionPresets` 仍在；`dsh-permission-presets/lib/index.js` 逐字节一致。
- `agentTeams.isEnabled/setEnabled` 签名不变；`sessions` 的 `projectionsBySession` / `refresh` / `list` 仍在；primitives 仍导出本插件使用的三个组件。
- alpha 新增的 `dsh-auxiliary-model` 只注册 `settings.configure`，与本插件两行**无 id 冲突**。

基础设施改动较大（模块加载器、cordis client runner、locale、remotes、session controller、settings controller），因此 alpha 的结论只由运行实测给出，不以静态比对代替。

## alpha 的环境级注意（与本插件无关）

- alpha 移除了 `@deepseek-ai/dsh-workflow-ptc`、`@deepseek-ai/dsh-tool-workflow`、`@deepseek-ai/dsh-agent-tool-presentation`、`@deepseek-ai/dsh-experimental-ralph-bundle` 四个包；桌面 profile 的 `bundles` 引用了 `experimental-ralph-bundle`，整体升到 alpha 前需要先调整 bundles 列表。
- 本插件在 alpha 上没有代码改动需求（本次断言全绿）；alpha 是移动目标，不承诺后续 alpha 版本。

## 未测范围

- `0.3.0-rc.1`～`rc.3`、`0.2.3-alpha.*`、`0.3.0-alpha.*` 等其他预发布版本未逐版本验证。
- 真实桌面 GUI 上 rc.5 的目检由用户在本机更新后自行完成；隔离 lab 的结论只代表同版本、同接缝条件下的行为。
## 0.2.4 / 2026-12-27 Windows 候选验收（云端独立复验待完成）

- `0.2.2-rc.5`、`0.3.0-rc.4`、`0.3.0-rc.5`：真实设置选择、持久化、创建会话、live/list 投影及持久事件验证均有通过记录；新会话从 read-only + Teams on 切到 workspace-write + Teams off，前一个会话不受影响。
- `0.4.0-rc.1`：真实设置与 RPC 基线验证通过；官方 read-only 默认与插件 workspace-write 偏好冲突已验证修复（持久 preset 依次为 read-only、workspace-write）；实际工作区面板创建并检查团队菜单通过；官方 Auto review 加显式 Teams off 覆盖官方默认 on 也通过。动态设置持久化流程在三次独立冷启动中已通过两次；另一启动设置页面卸载导致超时，未算通过。记录后续稳定性复测及云端独立复验，不声称完整验收。
- `0.4.0-alpha.1`：原始 npm semver 重新解析到 Cordis alpha.4（timer 1.3.2-alpha.4），该 timer 注册 `std:timer` 而 HMR 注入 `timer`。新旧插件都不应修改官方安装。无插件对照也报相同 HMR 等待警告；当前解析依赖下的两次动态设置业务断言成功，但严格 Host stderr 门槛失败。单独历史 alpha.3 依赖锁定的宿主验证了正常 `timer` 注册，并已有真实面板和动态设置通过记录；还有设置菜单卸载/DOM 脱离的未通过冷启动记录（无 runtime 异常），保留失败，不豁免。后续继续独立复验。
- 真实模型用量 0：本轮只用隔离 profile + 本地拒绝式模型探针，未配置任何真实模型或账号。测试工具、固定依赖版本及复现步骤见 [`tests/host/README.md`](../tests/host/README.md)。原始失败和后续复测分别保留在 lab 证据中，禁止用成功重跑覆盖已有失败。

### 同日补充验证

- 修正无插件对照的官方权限行名称：官方标题是 `会话默认权限`，不是插件替换后的 `权限`；此前错误选择器导致对照等待超时，不能据此认定宿主发生卸载。
- 修正后，`0.4.0-rc.1` 和 alpha.1 历史依赖对照各通过一次真实设置、权限 RPC 与持久事件验证，均记录一次官方设置界面关闭后重新打开（无插件、stderr 0、模型请求 0）。因此部分设置视图重开可由官方宿主独立复现，不以此证明插件缺陷；所有早期失败仍保留。
- rc.1 后续三次独立冷启动动态配置全通过（3/3），其中一轮明确记录一次设置视图重开。未发现浏览器运行异常、SlotAssemblyError、Host stderr 或模型/外部浏览器请求。
