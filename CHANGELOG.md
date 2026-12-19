# Changelog

## 0.1.0 — 2026-12-19

- Fork `wxp203/dsh-permission-auto-default` at `fee9fab081a9845b3c5fbb9c3d16b05c14d3b216` (MIT).
- 将仅支持官方 Auto review 的布尔开关改为通用 `defaultPreset` 字符串偏好。
- 客户端改为读取完整 `catalog.options`（含官方 `auto`、第三方 `auto-mode` 与未来插件预设），并接管 DSH 0.3.0-rc.4 的 `settings.general.group.display.item` 槽。
- 删除写入官方 `permission.defaultPreset` 的路径，避免权限预设表被快照写入用户层 profile。
- Host 仅在新建根会话（`startup`/`clear`、未 seeded、非委派子会话）应用所选预设；不可用或写入异常时只告警并沿官方默认。
- 新增「跟随官方默认」选项、缺失模式降级提示、中英文通用文案、单元测试与打包检查。
- 新增 npm trusted publishing（OIDC）自动发布 workflow 与 GitHub Release。
