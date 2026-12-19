# dsh-permission-defaults

为 DeepSeek Harness 选择新会话的默认权限模式。它直接读取当前运行中的权限目录，因此基础三档、官方实验性「自动审查」、第三方插件提供的「Auto mode」以及以后任何插件新增的权限模式都会自动出现在选择列表里，并可设为新会话默认。

> Forked from [wxp203/dsh-permission-auto-default](https://github.com/wxp203/dsh-permission-auto-default) @ `fee9fab`（MIT）。原项目只处理官方 Auto review 默认值；本 fork 将其改为通用的默认权限选择器，并去掉写入官方默认权限的路径。

## 功能

- 在「设置 → 通用设置 → 权限」接管官方默认权限行（同 id、更低优先级），不修改官方插件文件。
- 选项来自实时权限目录的完整 `options`，而不是写死的预设表或仅配置预设的 `defaultOptions`。
- 选择任意模式（包括官方 `auto` 与第三方 `auto-mode`）只写入本插件自己的 `defaultPreset` 配置，不调用官方权限设置写入，因此不会把当时的权限名单快照进 profile，也不会遮蔽以后新插件声明的模式。
- 「跟随官方默认」清除本插件偏好，回到官方默认。
- 仅影响真正新建的根会话；恢复、压缩、带种子分叉、委派子会话与无人值守任务保持原有权限。
- 已保存的模式如果后来不可用（例如相应插件被停用），新会话自动回退到官方默认，界面显示不可用提示，不中断会话创建。
- 保留风险确认：设置为「完全权限」或官方实验性「自动审查」时沿用确认提示。

## 与官方权限设置的关系

官方权限设置行在保存默认权限时会把当前权限预设表一起写入 profile 的用户层覆盖；这份快照会遮蔽之后由其他插件新增的权限模式。本插件用两件事避免这个问题：

1. 偏好保存在自己的配置项中（不是官方 `permission.defaultPreset`）；
2. 在新建根会话创建时，通过公开的权限服务把该会话切到所选模式。

本插件不修改宿主代码，也不修补官方设置页本身；它接管通用设置中的默认权限行。请不要同时手动编辑 profile 里的 `permission` 预设表。

## 安装与启用

- 由用户在 DSH 插件管理器中选择本地目录/tarball 或已发布 npm 包 `dsh-permission-defaults` 安装并启用。
- 安装或更新后如界面提示需要重启，请完全退出并重新启动 DSH。
- 选择默认权限后，下一个新开会话即按所选模式启动；已有会话不受影响。

## 权限与生命周期说明

- 本插件只写自己的配置，不修改官方 `permission` 覆盖，也不禁用任何权限模式。
- 官方实验性「自动审查（EXP）」仅在官方 auto-review 集成启用时出现在列表中。
- 第三方 `auto-mode` 仅在对应插件（如 `@log.li/dsh-automode`）已启用且其权限包可用时出现。
- 某些插件（如上游 `@log.li/dsh-automode@0.18.3`）自身不支持运行中热切换；启用或停用这类插件后请完全重启 DSH，再继续使用已有会话。本插件不修改它们的行为。

## 兼容性

- 当前主要按 DSH `0.3.0-rc.4` 的公开设置槽 `settings.general.group.display.item` 与权限目录接口适配。
- 宿主未来若调整设置槽或权限目录协议，需要相应验证/更新。

## 卸载/回滚

- 在插件管理器中停用或卸载本插件即可恢复官方默认权限行；本插件不会留下权限预设覆盖。
- 若曾手动修改 profile，请恢复修改前的备份并完全重启 DSH。

## 开发与验证

```text
pnpm install --frozen-lockfile
pnpm run test        # 策略与插件静态检查（node --test）
pnpm run pack:check  # 打包清单、隐私与必需文件检查
pnpm run check       # 以上全部
```

## 发布流程

- 本仓库支持 GitHub Actions 的 npm trusted publishing（OIDC，无需长期 npm token）。
- **首次发布**：npm 的 Trusted Publisher 配置入口要求包已存在，因此需要先在本地用你的 npm 登录账号手动发布一次（例如 `npm publish --registry=https://registry.npmjs.org --access public`，按 npm 提示完成 2FA）。本仓库当前版本为 `0.1.0`；手动发布后不要再为同一版本推 tag（会因版本已存在而失败）。
- **配置 Trusted Publisher**：首次发布后，在 npmjs.com 的 `dsh-permission-defaults` 包设置页 → Trusted Publisher → GitHub Actions，填写：`Organization or user: vandoor7-droid`、`Repository: dsh-permission-defaults`、`Workflow filename: release.yml`、`Environment name` 留空；在 Allowed actions 里允许 `npm publish`（按当前 npm 页面选择，工作流执行的是直接 `npm publish`）。
- **后续自动发布**：把 `package.json` 升到下一个版本（如 `0.1.1`），提交并推送 `v0.1.1` tag；GitHub Actions 会跑 `pnpm run check`、OIDC 预检、发布 npm 并创建 GitHub Release。`workflow_dispatch` 只跑检查，不发布。

## 许可证与归属

- MIT License。原项目 `dsh-permission-auto-default` by wxp203/chliny，fork 基线 commit `fee9fab081a9845b3c5fbb9c3d16b05c14d3b216`。
- 原 `LICENSE` 保留；本 fork 的改动见 `CHANGELOG.md`。
