# 自动审查默认权限

在 **设置 → 通用设置 → 权限** 的「选择新会话的默认权限模式」下拉中新增「自动审查」选项，与新建会话页面的权限选择器保持一致。

本插件不修改 DSH 自带包：它以更低的优先级接管自带的「权限」设置行（`settings.general.item` 同一个 `id`、`priority: -1`，最低优先级渲染），并把自己的偏好保存为宿主插件的一个 `volatile` 配置字段。

## 安装

需要可用的 DeepSeek Harness，并已启用 DSH 自带的自动审查集成（`@deepseek-ai/dsh-experimental-auto-review`，当前为实验特性）。已发布到 npm。

### DSH Desktop

1. 在侧栏打开 **插件**，点击 **添加插件**（或从下拉菜单选择 **安装第三方插件**）。
2. 输入包名 `dsh-permission-auto-default`，按需选择安装源（npm 官方源或中国大陆镜像源），点击 **安装**。
3. 安装完成后点击 **立即启用**。如果关闭了对话框，可在 **已安装插件** 中打开该组合包的开关；如界面提示需要重启，请重启 DSH。

也可以在本地目录安装。先克隆仓库并安装依赖：

```powershell
git clone https://github.com/wxp203/dsh-permission-auto-default.git
cd dsh-permission-auto-default
pnpm install
```

然后在 **添加插件** 中填入该目录的绝对路径，点击 **安装** → **立即启用**。以目录方式链接安装不会自动安装依赖，所以必须先执行 `pnpm install`。

> `desktop` profile 由 DSH Desktop 独占管理，CLI 会拒绝 `dsh plugin --profile desktop ...`，请在桌面应用的插件页安装。

### CLI 管理的 profile（例如 `web`）

通过 DSH CLI 从 npm 安装：

```powershell
dsh plugin --profile web add dsh-permission-auto-default
```

也可以从 GitHub 源码安装：

```powershell
dsh plugin --profile web add github:wxp203/dsh-permission-auto-default
```

## 收录声明

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

## 用法

1. 打开 **设置 → 通用设置 → 权限**，选择 **自动审查（EXP）**，勾选风险确认。
2. 之后新建的会话会以「自动审查」权限启动：无沙箱，每次工具调用前由当前模型做一次实验性审查，被拒绝的调用由你批准或拒绝。
3. 选择其他模式后，新会话恢复为该模式；已存在的会话不受影响。

## 实现要点

- 偏好存放在本插件自己的设置命名空间 `permission-auto-default` 的 `enabled` 字段中（唯一字段，`volatile`，随 profile 配置持久化）。
- 宿主半边监听 `agent/created`，只对 `source: 'startup'`（真正的新建）且偏好开启的会话调用权限域的公开写入路径 `permissionPresets.set(session, 'auto')`；恢复的会话保持自己已保存的权限。
- 因此「自动审查」必须可用（`@deepseek-ai/dsh-experimental-auto-review` 处于启用状态）。该集成未加载时，新会话退回 `permission.defaultPreset`，不会报错中断创建。
- 选择其他三种模式时，同时写入 `permission.defaultPreset` 并把本插件的开关关掉，保证卸载本插件后行为不回退到旧值。

## 已知限制

- 自动审查本身仍是实验特性：可能误放行或误拒绝，并且每次工具调用都会额外消耗一次模型请求的 token。
- 子会话（子 agent）也按「新会话」处理，因此同样以自动审查启动。
- 只在 Web/桌面 GUI 中提供该设置行；其他客户端仍可用 `/permission auto` 为当前会话切换。
