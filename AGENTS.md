# 项目规则

## 发布状态与授权

- 源码完成、版本号修改、测试通过、打包检查通过都不等于已发布；未产生远端 tag 前不要表述为“已发布”或暗示 npm 已可见。
- 用户已长期授权本仓库自动发布：当本次实现/修复完成、版本号与 CHANGELOG 已更新、测试与打包检查全部通过时，可直接提交、推送 `main`、创建并推送匹配的版本 tag、等待 npm 发布并完成发布后验收，无需再次向用户请求人工批准。
- 自动发布仍以门禁为前提：测试或打包失败、版本已存在、远端分叉、凭据/权限/Trusted Publisher 异常时必须停下并如实报告，不得绕过检查、强推、复用旧版本或假称发布成功。
- 交接时必须分开报告四个状态：工作区是否干净/已提交、`main` 是否已推送、`v<version>` tag 是否已推送、npm 官方源与镜像站是否已可见。未执行的步骤直接写“未执行”，不以本地测试结果代替。

## 本仓库的自动发布触发条件

- [release.yml](.github/workflows/release.yml) 只有 `push` 的 `v*` tag 才执行发布；`workflow_dispatch` 只彩排检查和 OIDC 预检，不发布。仅修改 [package.json](package.json) 的版本、提交 `main` 或推送 `main` 都不会触发发布。
- 发布版本必须满足 tag 名等于 `v` 加 package.json 的 version（例如 `0.2.0` 对应 `v0.2.0`）。tag 推送前先确认官方 npm 尚不存在该版本；若版本已存在，提升版本号，不复用旧 tag。
- 首次发布或手动 `npm publish` 后，同一版本不可再靠 tag 重发；下一次自动发布必须先提升版本。自动发布依赖 npm Trusted Publisher 的仓库、工作流名 `release.yml` 与 `id-token: write` 权限匹配。

## 发布前检查

1. 确认 `git status` 只包含本次应发布内容，测试和打包检查通过，CHANGELOG 与版本号一致。
2. 检查官方源是否已有目标版本：`npm view dsh-permission-defaults@<version> version --registry=https://registry.npmjs.org/`。
3. 确认远端已有对应提交后，再推送匹配的 tag：`git tag v<version>`、`git push origin v<version>`。tag 必须指向包含该版本改动的提交，不能指向旧提交。

## 发布后验收

- GitHub Actions：查到由该 tag 触发的 `Release` 运行；`publish` 成功后再看 `release` 是否成功，不能只看工作流存在或本地检查通过。
- npm 官方源（发布是否成功的判据）：核对 `https://registry.npmjs.org/dsh-permission-defaults` 的 `dist-tags.latest`、目标版本端点和发布时间。
- npm 镜像站：核对 `https://registry.npmmirror.com/dsh-permission-defaults`。官方源也没有新版本时是未发布，不是镜像延迟；官方已有而镜像暂无时才按镜像同步处理。
- GitHub Release：确认对应 tag 的 Release 存在且不是草稿/预发布。任一项未完成，只报告为部分完成并列出缺口。
