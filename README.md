# BinixOvO Tab — 轻量新标签页扩展

[![Chrome Web Store](https://img.shields.io/badge/-Chrome%20Web%20Store-blue?style=flat-square&logo=google-chrome)](https://chrome.google.com/webstore/detail/BinixOvO_Tab) [![GitHub](https://img.shields.io/badge/GitHub-开源仓库-black?style=flat-square&logo=github)](https://github.com/CMbin2333/BinixOvO_Tab)

一款轻量级 Chrome 新标签页替换方案：**分类磁贴 + 网站图标缓存 + 自定义壁纸**，支持一键导入浏览器书签、左侧栏收纳管理、自由排版与简洁模式。

## 安装方法

### 从 GitHub Releases 下载（推荐）

1. 前往本仓库的 [Releases](https://github.com/CMbin2333/BinixOvO_Tab/releases) 页面，下载最新版本的 `BinixOvO_Tab_Vx.y.z.zip`。
2. 解压到任意目录。
3. 打开 Chrome，访问 `chrome://extensions`。
4. 开启右上角「开发者模式」。
5. 点击「加载已解压的扩展程序」，选择解压后的文件夹即可安装。

### 从 Chrome Web Store 安装

在 [Chrome Web Store](https://chrome.google.com/webstore/detail/BinixOvO_Tab) 搜索「BinixOvO Tab」一键添加。

## 功能一览

| 功能 | 说明 |
|---|---|
| **分类磁贴** | 按分类展示常用网站磁贴，支持颜色编码、悬停提示、点击跳转 |
| **网站图标缓存** | 自动获取并缓存 favicon，减少重复请求，提升加载速度 |
| **自定义壁纸** | 支持图片/视频背景，可调节遮罩强度，支持深色模式适配 |
| **批量操作** | 多选模式，支持批量删除、移动、归档等操作 |
| **书签导入** | 一键导入浏览器完整书签树，预览确认后落库 |
| **收纳管理** | 左侧栏「临时收纳」，按批次整理链接，拖拽升降级分类 |
| **自由排版** | Ctrl+拖拽调整尺寸，自由定位，缩放不改变自身位置 |
| **简洁模式** | 隐藏多余元素，只保留问候语+搜索框居中显示 |
| **历史视图** | 按日期查看最近浏览记录，400天跨度 |
| **网址直达** | 输入网址直接打开目标站点，无需先搜再点 |
| **自动聚焦** | 新标签页打开后自动聚焦搜索框，免手动点击 |
| **设置面板** | 主题色、壁纸、搜索栏、磁贴、数据管理等设置项 |
| **小组件插件** | 可启用第三方小组件插件增强功能 |
| **个人资料** | 左上角头像区，支持名字与品牌标签定制 |

## 快捷键

| 按键 | 作用 |
|---|---|
| `Ctrl + 单击磁贴` | 在新窗口中打开该链接 |
| `Ctrl + 拖拽磁贴` | 自由排版模式下调整尺寸 |
| `Alt + 拖拽磁贴` | 缩放磁贴大小 |

## 版本说明

当前版本：**V1.3.7**

主要更新内容：
- 新增「打开即聚焦搜索栏」能力，绕过 Chrome 对新标签页焦点限制
- 新增「搜索栏输入网址直接进站」能力，严格 TLD 白名单判定
- 预设包统一实现，按需加载优化首屏性能
- 体积性能优化，zip 体积下降约 20%

## 技术栈

- Chrome Extension Manifest V3
- 纯前端：HTML / CSS / JavaScript
- 数据存储：localStorage + chrome.storage.sync
- 权限说明：需要读取书签、历史记录、下载记录及网站图标的权限以提供对应功能；所有数据仅存储于本地，不会上传至任何服务器。

## 许可证

本项目仅供个人学习使用，禁止用于商业用途。

## 反馈与支持

如有问题或建议，欢迎通过以下方式联系：
- GitHub Issues：提交问题或建议
- 邮箱：cmbin2333@gmail.com
