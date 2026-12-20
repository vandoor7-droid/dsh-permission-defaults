# dsh-permission-defaults

为 DeepSeek Harness 选择新会话的默认权限模式，并决定新对话是否默认开启「智能体团队协作」。权限直接读取当前运行中的权限目录，因此基础三档、官方实验性「自动审查」、第三方插件提供的「Auto mode」以及以后任何插件新增的权限模式都会自动出现在选择列表里。团队协作默认值通过公开的会话服务初始化，不改官方部署配置。

> Forked from [wxp203/dsh-permission-auto-default](https://github.com/wxp203/dsh-permission-auto-default) @ `fee9fab`（MIT）。原项目只处理官方 Auto review 默认值；本 fork 将其改为通用的默认权限选择器，并去掉写入官方默认权限的路径。

## 功能

- 在「设置 → 通用设置 → 权限」接管官方默认权限行（同 id、更低优先级），不修改官方插件文件。
- 选项来自实时权限目录的完整 `options`，而不是写死的预设表或仅配置预设的 `defaultOptions`。
- 选择任意模式（包括官方 `auto` 与第三方 `auto-mode`）只写入本插件自己的 `defaultPreset` 配置，不调用官方权限设置写入，因此不会把当时的权限名单快照进 profile，也不会遮蔽以后新插件声明的模式。
- 「跟随官方默认」清除本插件偏好，回到官方默认。
- 在「设置 → 通用设置」权限行下方新增独立的「智能体团队协作」行，可选择「跟随官方默认」「默认开启」「默认关闭」，偏好只保存在本插件的 `defaultTeamMode` 配置。
- 两项默认值都只影响真正新建的根会话：`startup` / `clear` 创建、头部可读、未 seeded、非委派子会话。恢复、压缩、带种子分叉、子代理与无人值守任务保持原样。
- 已保存的权限模式如果后来不可用（例如相应插件被停用），新会话自动回退到官方默认，界面显示不可用提示，不中断会话创建。团队偏好若是无法识别的非空值，则只告警一次并回到官方默认行为。
- 保留风险确认：设置为「完全权限」或官方实验性「自动审查」时沿用确认提示。
- 为兼容侧边栏任务管理页，新根会话出现后会通过官方公开的客户端 `sessions.refresh()` 做一次只读列表投影同步；不改变会话的团队状态，详见下文。

## 与官方权限设置的关系

官方权限设置行在保存默认权限时会把当前权限预设表一起写入 profile 的用户层覆盖；这份快照会遮蔽之后由其他插件新增的权限模式。本插件用两件事避免这个问题：

1. 偏好保存在自己的配置项中（不是官方 `permission.defaultPreset`）；
2. 在新建根会话创建时，通过公开的权限服务把该会话切到所选模式。

本插件不修改宿主代码，也不修补官方设置页本身；它接管通用设置中的默认权限行。请不要同时手动编辑 profile 里的 `permission` 预设表。

## 智能体团队协作默认值

官方 `dsh-agent-team` 把每个根会话的选择保存在该会话日志的 `team/mode` 中，标准 bundle 默认关闭；它的部署配置 `defaultEnabled` 只在创建新根会话时初始化尚无选择的会话。本插件不修改这份部署配置，也不直接追加 `team/mode` 事件，而是通过 `agentTeams.isEnabled(agent)` 与 `agentTeams.setEnabled(agent, enabled, signal)` 读取和写入：

| 设置 | 行为 |
| --- | --- |
| 跟随官方默认 | 完全不调用团队写入，保留官方默认；若官方 `defaultEnabled: true`，仍由官方初始化。 |
| 默认开启 | 对符合条件的新根会话在首次模型步骤前启用团队协作；官方原本关闭也会启用。 |
| 默认关闭 | 对符合条件的新根会话确保关闭；若官方已先按 `defaultEnabled: true` 写入开启，本插件随后写入关闭；官方本来关闭时不产生多余记录。 |

团队监听器在官方服务就绪后注册，且排在服务自带的默认值初始化之后，因此显式「默认关闭」能覆盖官方默认开启。初始化只发生一次：创建后你在根会话模型菜单中手动开启或关闭，插件不会在后续步骤或恢复时重写。带种子分叉等不属于本插件口径的会话不会被本插件处理，但官方 `defaultEnabled` 仍可能按它自己的规则作用于这些路径。

团队模式写入失败或刷盘失败时只按原因告警一次，不阻止会话创建；若选择已追加但刷盘未确认，会话可能已表现为目标模式，但持久性尚未确认。若当前 profile 没有提供 `agentTeams` 服务，权限功能继续工作，团队偏好仍可保存但不会作用到新会话。

## 任务管理页的列表投影同步

官方模型菜单里的团队开关读取当前会话的实时 `agentTeam` 投影；第三方侧边栏 `dsh-better-sidebar@0.35.1` 的「任务管理」页则从 `sessions.list` 快照的 `projectionsBySession` 读取团队状态。新会话由默认值写入团队模式时，列表快照可能尚未携带这份投影，表现为官方开关已是「开启」，但任务管理页没有「团队任务板」；手动关闭再开启会产生新的实时事件，页面才恢复。

本插件在浏览器端做只读调和，不改变团队状态：

- 通过可选的公开客户端 `sessions` 服务订阅 `sessions.list`；首次列表就绪只记录历史会话作为基线，不刷新历史。
- 之后只为新出现的根会话（排除 subagent、side 线程与带 `parentId` 的子项）调用公开的 `sessions.refresh()`。同批新增合并处理；若刷新期间又有新根会话，或一次刷新仍没带回 `agentTeam` 投影，则在结束后最多补刷一次；异常静默，插件卸载即停止。
- Host 仍只通过 `agentTeams.setEnabled` 初始化；不额外写 `team/mode`、不延迟首次模型步骤、不修改官方或第三方包。该调和始终启用，因此「跟随官方默认」且官方配置了 `defaultEnabled: true` 时也适用。

官方会话面板的「共享任务」分栏只在已有任务或投影失败时显示；团队已开启但尚无任务时隐藏属于官方既定行为。第三方任务管理页的「团队任务板」在团队存在但零任务时会显示标题、成员和空任务提示。当前版本的修复通过离线客户端夹具验证；真实任务管理页首次打开即显示仍需在安装新版后目检。

## 安装与启用

- 由用户在 DSH 插件管理器中选择本地目录/tarball 或已发布 npm 包 `dsh-permission-defaults` 安装并启用。
- 安装或更新后如界面提示需要重启，请完全退出并重新启动 DSH。
- 选择默认权限或团队协作默认值后，下一个新开会话按所选值启动；已有会话不受影响。

## 权限与生命周期说明

- 本插件只写自己的配置，不修改官方 `permission` 覆盖，也不修改官方 `agent-team` 配置或 profile 的 cordis 补丁。
- 官方实验性「自动审查（EXP）」仅在官方 auto-review 集成启用时出现在权限列表中。
- 第三方 `auto-mode` 仅在对应插件（如 `@log.li/dsh-automode`）已启用且其权限包可用时出现。
- 某些插件（如上游 `@log.li/dsh-automode@0.18.3`）自身不支持运行中热切换；启用或停用这类插件后请完全重启 DSH，再继续使用已有会话。本插件不修改它们的行为。

## 兼容性

- 当前主要按 DSH `0.3.0-rc.4` 的公开设置槽 `settings.general.group.display.item`、权限目录接口、`agentTeams` 服务，以及客户端公开的 `sessions.list` / `sessions.refresh()` 适配。
- 团队默认值依赖官方的 `agent/created` 串行初始化顺序和 `agentTeams.setEnabled` 的刷盘语义；列表调和针对 `dsh-better-sidebar@0.35.1` 读取列表快照的行为，不依赖其私有实现。宿主未来若调整这些协议或权限目录接口，需要相应验证/更新。

## 卸载/回滚

- 在插件管理器中停用或卸载本插件即可恢复官方默认权限行；本插件不会留下权限预设覆盖。
- 已初始化会话的 `team/mode` 是各会话自己的持久选择，卸载本插件不会清除或回滚它们；之后的新会话回到官方默认行为。
- 若曾手动修改 profile，请恢复修改前的备份并完全重启 DSH。

## 开发与验证

```text
pnpm install --frozen-lockfile
pnpm run test        # 策略与插件静态检查（node --test）
pnpm run pack:check  # 打包清单、隐私与必需文件检查
pnpm run check       # 以上全部
```

也可不经 pnpm 直接运行 `node --test "tests/*.test.mjs"` 与 `node scripts/check-pack.mjs`。测试覆盖权限与团队策略、官方初始化先于本插件默认值、失败降级、设置行静态契约，以及客户端新根会话的列表投影调和（历史基线、合并、in-flight 追赶、失败与卸载清理）；真实设置页、任务管理页与新会话菜单由安装后的桌面环境验证。

## 发布流程

- 本仓库支持 GitHub Actions 的 npm trusted publishing（OIDC，无需长期 npm token）。
- **首次发布**：npm 的 Trusted Publisher 配置入口要求包已存在，因此需要先在本地用你的 npm 登录账号手动发布一次（例如 `npm publish --registry=https://registry.npmjs.org --access public`，按 npm 提示完成 2FA）。本仓库当前版本为 `0.2.1`；手动发布后不要再为同一版本推 tag（会因版本已存在而失败）。
- **配置 Trusted Publisher**：首次发布后，在 npmjs.com 的 `dsh-permission-defaults` 包设置页 → Trusted Publisher → GitHub Actions，填写：`Organization or user: vandoor7-droid`、`Repository: dsh-permission-defaults`、`Workflow filename: release.yml`、`Environment name` 留空；在 Allowed actions 里允许 `npm publish`（按当前 npm 页面选择，工作流执行的是直接 `npm publish`）。
- **后续自动发布**：把 `package.json` 升到下一个版本（如 `0.2.2`），提交并推送 `v0.2.2` tag；GitHub Actions 会跑 `pnpm run check`、OIDC 预检、发布 npm 并创建 GitHub Release。`workflow_dispatch` 只跑检查，不发布。

## 许可证与归属

- MIT License。原项目 `dsh-permission-auto-default` by wxp203/chliny，fork 基线 commit `fee9fab081a9845b3c5fbb9c3d16b05c14d3b216`。
- 原 `LICENSE` 保留；本 fork 的改动见 `CHANGELOG.md`。
