# NovaFiles

基于 **Tauri 2 + Rust + React 19 + TypeScript + Tailwind CSS v4** 构建的高性能 Fluent 风格 Windows 桌面文件管理器。

## 核心特性

- **极速本地体验**：Rust 并行目录扫描 + 虚拟滚动列表，Win32 原生 `FindFirstFileExW` 目录空间分析，支持多标签页与双栏分屏对比。
- **高效检索**：支持递归子目录与「此电脑」跨盘实时并发搜索，流式展示扫描进度。
- **Windows 原生交互**：自定义列宽拖拽与持久化、行内慢双击 / `F2` 重命名、批量重命名、快速预览（`Space`）、命令面板（`Ctrl+K`）、右键「打开方式 ▸」（读取注册表关联应用与真实程序图标）。
- **自定义「此电脑」常用文件夹**：支持原生文件夹选择框增删改排序及独立持久化（不与左侧「快速访问」强绑定）。
- **应用内在线更新**：内置签名校验更新器，自动检查 GitHub Releases 最新版本并在应用内下载、校验、安装与重启升级。

## 常用快捷键

- `Ctrl+F`：聚焦搜索框
- `Ctrl+K`：打开命令面板
- `Ctrl+T` / `Ctrl+W`：新建 / 关闭标签页
- `Space`：切换快速预览面板
- `F2`：行内重命名选中项
- `Delete`：移至回收站
- `F5` / `Backspace`：刷新 / 返回上一级

## 本地开发与构建

```powershell
# 安装前端依赖
npm install

# 启动开发模式（或使用 -ExecutionPolicy Bypass 运行 dev.ps1）
powershell -ExecutionPolicy Bypass -File .\dev.ps1

# 打包 Windows 安装程序（NSIS + MSI）
npm run tauri build
```

## 发布新版本与自动更新

1. 同步更新 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 中的版本号。
2. 提交变更并运行本地签名发布脚本（需已配置 `%USERPROFILE%\.tauri\novafiles.key` 与 `gh` 登录）：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\release.ps1 -Notes "新版本说明"
   ```
   或推送 `v*` 标签由 GitHub Actions 自动构建并发布。
