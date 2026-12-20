# Changelog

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
