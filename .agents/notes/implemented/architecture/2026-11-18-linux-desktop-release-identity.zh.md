# Agent Note: Linux 桌面发布标识

Status: implemented

[English](2026-11-18-linux-desktop-release-identity.md) | 中文

扩展[桌面打包与更新决策](2026-08-25-electron-desktop-packaging-and-updates.zh.md)，补充 Linux 目标的发布与命令安装标识。

## Problem

Linux 桌面支持必须保留 macOS 与 Windows 构建的全部功能：相同的更新通道、发布管线、终端命令与后台行为。Linux 包格式把这一表面积一分为二：AppImage 自带差分更新数据，deb 安装到固定目录，且 Linux 产物没有平台签名。CLI 启动器还必须解析一个仅在 AppImage 运行期间存在的挂载路径内的 CLI 入口。

## Decision

一次 `linux-x64` 发布在同一打包运行中产出 AppImage 与 deb。AppImage 是更新载荷与固定官网安装包：`AppImageUpdater` 从产物内嵌的差分块映射读取差分信息，因此打包不保留也不上传独立的 blockmap 文件；deb 作为不带更新源的带版本下载件共享二进制前缀。更新源命名遵循 electron-updater 的 Linux 约定（`nightly-linux.yml`、`stable-linux.yml`）；产物命名通过 `linux.artifactName` 覆盖固定为 `linux-x64`，因为 electron-builder 会为这些目标把 `${arch}` 展开为 `x86_64` 与 `amd64`。

发布资格为 Linux 记录 `released`：该值表示不携带平台签名的发布模式构建，替代 Windows 的 `signed` 与 macOS 的 `notarized` 证明，并由一个期望资格助手统一接入路由、发布与官网安装包校验。未签名调试构建保留共享的 `unsigned` 资格并保持不可发布。

Linux 终端命令在安装时生成启动器而不是随包附带一个。生成的 `~/.local/share/deepseek-harness/cli/dsh` 内嵌正在运行的安装的可执行文件，并以 `--dsh-cli` 标记把调用交给应用；主进程在任何实例锁或 profile 生命周期开始之前，自行以 node 模式运行打包的 CLI 入口。经由主进程分发还使其不受 AppImage 启动脚本的用户命名空间探测影响：探测失败时（如标准 Ubuntu）AppRun 会在 GUI 启动前前置 `--no-sandbox`，以 node 模式重新执行二进制的启动器会收到该标志而被 node 模式拒绝。`~/.local/bin/dsh` 通过共享的归属记录与备份安装流程链接到生成的启动器，应用移动后通过"修复"重新生成，移除命令时会删除生成文件。由于 AppImage 更新会替换启动器内嵌的带版本文件，每次 AppImage 启动都会在 profile 恢复之前刷新生成的启动器，命令跨更新持续可用，无需手动修复。Linux 桌面快捷键与 macOS、Windows 一样启用作用域拦截，Linux 壳层与 Windows 一样隐藏到托盘并使用相同的后台关闭确认。

## Ownership

- `apps/desktop/scripts/electron-builder-config.mjs` 负责目标选择、产物命名与 desktop entry。
- `apps/desktop-publisher/src/desktop-auto-update-environment.mjs` 负责更新源命名与固定安装包名。
- `apps/desktop-publisher/src/desktop-publish-qualification.mjs` 负责按目标的期望资格。
- `apps/desktop/src/command-launcher.ts` 负责生成启动器的内容与位置；`apps/desktop/src/cli-request.ts` 负责主进程的 CLI 分发。

## Alternatives considered

只产出 AppImage 可以保持单一安装格式，但会失去通过包管理器安装的 deb 用户；一次构建同时产出两种格式没有额外管线成本。像 Windows 一样上传独立 block map 会浪费存储——AppImage 内嵌了相同数据——并且会错误描述更新器契约。把 Linux 发布视为 `unsigned` 资格会把调试构建与可发布构建混为一谈，因此使用专用的 `released` 值命名实际属性。在 AppImage 内附带固定启动器行不通：squashfs 挂载路径仅在 AppImage 运行期间存在，启动器必须位于安装之外并在调用时解析正在运行的安装布局。

## Consequences

Linux 发布不需要签名配置；资格检查在 Linux 主机上验证 AppImage 产物类型而不是凭据。deb 安装报告无更新源而不是假装能自动更新；更新器门要求正在运行的 AppImage。生成的 CLI 启动器依赖应用接受其 `--dsh-cli` 标记；在 AppRun 前置 `--no-sandbox` 的系统上，GUI 以无 Chromium 沙箱运行，而 CLI 子进程由正在运行的二进制直接派生，任何沙箱标志都不会进入它。`linux.artifactName` 覆盖必须保持各管线阶段期望的 `linux-x64` 拼写。
