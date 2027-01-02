# Changelog

## 0.3.0 — 2027-01-02

- 通用设置新增默认思考强度：主对话选择其他模型时按目标路由公开能力选取最近支持档位，等距取较高；跟随官方默认仍为初始值。
- 原有选择路径仅提交一次，不改共享能力目录、后台或侧边/子代理路由；同模型显式手选保持原样。能力不明时走原生路径。
- 新增三行设置、目录隔离、档位映射和生命周期回归。

## 0.2.7 — 2027-01-02

- 复核 DSH 0.4.1-alpha.2 的 `session/before-append`：官方权限预设切换含多次独立追加，后一步失败不代表前一步已回滚。失败告警不再保证保留官方默认，提示核对当前会话权限、沙箱与审批状态；仍不重试本次失败写入、不私有回滚，权限判定与确认流程不变。
- 增加部分提交后失败的单元回归，确保没有重复写入或错误保证。更新真实宿主测试驱动以覆盖 Alpha.2。

## 0.2.6 — 2026-12-30

- 修复权限目录并发刷新竞态：较早发出的请求无论成功或失败均不再覆盖新的结果，最新请求未完成时仍保持加载状态，插件卸载后不再刷新或更新目录。权限选择校验、风险确认、会话默认值与写入路径不变。
- 增加可控异步响应的确定性客户端回归测试，覆盖过期成功、过期失败、后续等待、卸载和目录变更事件。

## 0.2.5 — 2026-12-29

- 适配 DSH 0.4.1-alpha.1 官方 Auto 权限语义：纠正设置页风险提示，不再宣称每次调用必定由当前对话模型审查，或所有拒绝都会交给用户批准；明确审查范围、路由及拒绝处理依赖宿主设置。旧宿主亦使用准确的通用提示。
- 尊重权限目录的 `requiresConfirmation` 标记。对于没有本设置项专用确认文案的新增风险模式，保持可见但禁用选择，防止绕过确认；普通第三方模式以及 Auto/完全权限现有确认流程不变。确认期间若目标模式从目录撤回，不再写入过时的选择。未改变官方权限配置、风险确认免提示设置或已有会话状态。

## 0.2.4 — 2026-12-27

- 修复新建会话的预设初始化竞争：保留早期写入，若 `permissionPresets.current()` 在宿主 pin 预设前已与偏好表面相同，则在官方初始化后再校验一次。官方默认预设与插件偏好不一致时，以插件明确选择为准；不会重复写入已经匹配的预设，写入失败也不会被自动重试。
- 只有可明确识别的、非 seeded 的新根会话才初始化权限和团队偏好。带 `origin`、`parentSession`、非零或异常 `delegationDepth` 的会话（包括侧对话和回退子会话）不被覆盖；缺失或无效的 `isSeeded` 字段同样跳过。
- 增加 3 项单元回归（59 项），以及真实独立宿主的设置、RPC、会话事件、官方默认冲突和团队开关验收工具，覆盖 DSH 0.4.0-rc.1 并保留旧宿主验证路径；所有模型请求均使用本地隔离探针。历史 0.4.0-alpha.1 的 Cordis alpha.4 依赖漂移可能导致官方 HMR 等待 `timer` 服务，请区分历史锁定依赖与当前重新解析依赖的实际测试结果，不把宿主启动警告视为已修复。
## 0.2.3 — 2026-12-22

- 修复旧版 DSH 设置页完全不显示本插件的问题。根因：DSH `0.2.2-rc.5` 只声明并渲染 `settings.general.item`，而 v0.2.2 只向新版 `settings.general.group.display.item` 注册；旧版对未声明的槽位只等待、不执行回调，因此权限和团队两行都没有机会挂载。
- 客户端采用「现代槽位优先、旧槽位守卫回退」：新版分组槽位仍注册原始 `PermissionRow` / `TeamDefaultRow`（同 `permission` id、`priority: -1`），并在生效时把共享 `groupedSettings` 置为 `true`；旧槽位同时注册同 id、同优先级的包装回退行，只有 `groupedSettings` 为 `false` 时渲染真实行，现代槽位生效时返回 `null`，避免新版同时声明两个槽位时出现两套界面。
- 现代槽位撤销或热重载清理时先把 `groupedSettings` 置回 `false` 再注销现代两行，旧包装随即接管；再次声明现代槽位后旧包装重新隐藏。旧行沿用相同公开注入（`ownForm` / `catalog` / `refreshCatalog`），只额外接收 `groupedSettings`；Host 行为、官方权限/团队配置、第三方包和 desktop profile 均不改动。
- 新增 `tests/client-slots.test.mjs`（8 项）：仅旧槽位时两条注册与真实渲染、旧 `permission` 行按 priority/order 遮蔽官方 priority-0 行、双槽位/旧后新/撤销后重建时互斥切换、现代与旧槽位注入面、卸载清理；同步更新静态契约、版本与打包校验。全量 `npm test` 56/56 通过，`scripts/check-pack.mjs` 通过。
- 隔离 lab 实测（全程无头 Edge + 本地 route-probe 假 key，**virtual / 零真实额度消耗**；两版 route-probe 日志均为 0 字节、0 次模型请求），证据在仓库忽略目录 `.dsh/lab-evidence/v0.2.3/`，不进入 npm 包：
  - DSH `0.2.2-rc.5`（旧槽位）：`rc5-report.json` 26/26 断言通过；`rc5-settings-general.png`、`rc5-settings-applied.png`；`rc5-route-probe.jsonl`、`rc5-host.out`、`rc5-host.err`。设置页恰为 2 个 `.dsh-pd-row`，权限说明只出现一套；真实点选「仅可查看」「默认开启」后仅本插件配置落为 `defaultPreset: read-only`、`defaultTeamMode: on`，新根会话日志记录 `permission/preset=read-only`、`team/mode{enabled:true}`。
  - DSH `0.3.0-rc.4`（现代槽位优先）：`rc4-report.json` 26/26 断言通过；`rc4-settings-general.png`、`rc4-settings-applied.png`；`rc4-route-probe.jsonl`、`rc4-host.out`、`rc4-host.err`。仅呈现一组 2 行，无重复；同样完成上述真实写入与新根会话日志验证。两版浏览器运行时异常均为 0、Host stderr 均为空。
- 实测兼容范围仅 `0.2.2-rc.5` 与 `0.3.0-rc.4`；其他 RC 未逐版本测量，不作兼容推断。

## 0.2.2 — 2026-12-21

- 新增 Host 侧「再宣告风暴」诊断（`lib/reannounce.js` + `index.js`）：同一未 seeded 根会话在 10 分钟滑窗内第 3 次收到 `agent/created`（`startup`/`clear`）时，按会话告警一次「possible host recomposition detected」并写明会话 id、次数与窗口；同一连续风暴不重复告警，窗口排空后重新布防，最多跟踪 256 个会话，回调与日志异常全部隔离。诊断只观察，不改变默认值判定、不写会话状态。
- 新增 `tests/reannounce.test.mjs`（5 项观察器单元测试 + 5 项经真实 `apply` 的风暴整合测试）：模拟每分钟重组时官方先把预设重置为 `danger-full-access/never`，断言本插件每次把预设重申回配置值、当前已匹配时零写入、默认开启的团队模式只写一次 `true` 且绝不写 `false`、非资格会话不计数、日志抛错不阻断默认值写入。
- 客户端列表对账增强（`client.js`）：首次 `ready` 基线同时记录根会话的 `agentTeam.enabled === true`；此后只有「先前观察到开启、随后列表快照中的 `agentTeam` 变为 `undefined`」的根会话才补拉公开只读 `sessions.refresh()`。显式 `enabled: false`（用户关闭）与从未观察到开启的会话绝不触发；缺失期间沿用单飞与最多一次确认补刷，持续缺失则保持静默，值恢复后重新布防。仍不写 `team/mode`、不调用 `setEnabled`。
- 新增 5 项客户端回归测试（`tests/client-reconcile.test.mjs` 共 13 项）并更新打包校验、版本与静态断言。
- 边界：本版是对外部 `settings.update` 周期性触发宿主重组的插件侧防护与诊断，不阻止重组本身，不改变官方权限服务重启时的行为；若现场「开关变关」实为显式/缺省 `false` 而非缺失，本版不会改写它。真实桌面 GUI 未在本轮验收。

## 0.2.1 — 2026-12-20

- 修复默认开启团队协作后，侧边栏任务管理页（`dsh-better-sidebar`）首次不显示「团队任务板」、手动关闭再开启才恢复的问题。
- 客户端可选注入公开的 `sessions` 服务：首次列表就绪只记录历史基线；之后仅对新出现的根会话调用公开 `sessions.refresh()`，把 Host 已保存的实时 `agentTeam` 投影同步进列表快照。同批新增合并、in-flight 结束后最多补刷一次，失败静默，卸载即停止；不写 `team/mode`、不延迟 Host 初始化、不修改官方或第三方包。
- 新增 `tests/client-reconcile.test.mjs` 的 8 项客户端回归测试，补齐静态契约与兼容性说明；官方会话面板在零任务时隐藏「共享任务」仍属既定行为。

## 0.2.0 — 2026-12-19

- 在「设置 → 通用设置」新增「智能体团队协作」默认值行，可选择跟随官方默认、默认开启或默认关闭，偏好保存在插件自己的 `defaultTeamMode` 配置。
- Host 在可选 `agentTeams` 服务就绪后注册新会话初始化：沿用权限默认值的新根会话口径，只通过公开 `isEnabled` / `setEnabled` 读写会话自己的团队模式，不直接写 `team/mode`，不改官方团队配置或 profile。
- 显式默认关闭会在官方 `defaultEnabled: true` 已先开启的新根会话上写入关闭；选择跟随官方默认时完全不干预，官方初始化保持原样。
- 新增团队策略与顺序/降级测试，补齐中英文界面、配置注释、README 和 0.2.0 打包校验。

## 0.1.0 — 2026-12-19

- Fork `wxp203/dsh-permission-auto-default` at `fee9fab081a9845b3c5fbb9c3d16b05c14d3b216` (MIT).
- 将仅支持官方 Auto review 的布尔开关改为通用 `defaultPreset` 字符串偏好。
- 客户端改为读取完整 `catalog.options`（含官方 `auto`、第三方 `auto-mode` 与未来插件预设），并接管 DSH 0.3.0-rc.4 的 `settings.general.group.display.item` 槽。
- 删除写入官方 `permission.defaultPreset` 的路径，避免权限预设表被快照写入用户层 profile。
- Host 仅在新建根会话（`startup`/`clear`、未 seeded、非委派子会话）应用所选预设；不可用或写入异常时只告警并沿官方默认。
- 新增「跟随官方默认」选项、缺失模式降级提示、中英文通用文案、单元测试与打包检查。
- 新增 npm trusted publishing（OIDC）自动发布 workflow 与 GitHub Release。
