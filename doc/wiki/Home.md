# 小马错题本 Wiki

小马错题本（PonyNote）把拍照或文字录入的错题整理成可检索、可练习、可打印的题库，并结合实际作答历史跟踪掌握情况。

本 Wiki 面向 [margrop/wrong-notebook](https://github.com/margrop/wrong-notebook)，基于正式版 [v2026.10.31](https://github.com/margrop/wrong-notebook/releases/tag/v2026.10.31)（[`7ebab6b`](https://github.com/margrop/wrong-notebook/commit/7ebab6b61eeae6e16b4acba4411dba58bd016d30)）核对，更新日期为 2026-10-31。项目 fork 自 [wttwins/wrong-notebook](https://github.com/wttwins/wrong-notebook)，采用 MIT 许可证。English: [Wiki in English](Home-en).

![错题本的题目卡片、知识点和筛选入口](https://raw.githubusercontent.com/margrop/wrong-notebook/70b66950931f6f723083e3726fbc97f2f65d2ea8/doc/screenshots/notebook.png)

## 从这里开始

| 你想做什么 | 对应页面 |
| --- | --- |
| 在本机运行，完成首次登录 | [快速开始](Quick-Start) |
| 用 Docker 或安装包（桌面版、飞牛OS、安卓、npm）部署、启用 HTTPS 或升级 | [部署与升级](Deployment) |
| 配置 MiniMax、智谱 GLM、DeepSeek、Kimi、千问、阶跃星辰、火山引擎、Anthropic、Azure、OpenAI 或 Gemini，以及云端语音 | [AI 模型配置](AI-Configuration) |
| 录入、整理、校对和检索错题 | [错题管理指南](User-Guide) |
| 举一反三、生成试卷、打印和回填结果 | [练习与组卷](Practice-and-Exams) |
| 调整偏好、应用时区和用户权限 | [设置与用户管理](Settings-and-Users) |
| 导出个人数据或备份整站 | [数据备份与恢复](Backup-and-Restore) |
| 从外部 Openclaw agent 批量导题 | [Openclaw 集成](Openclaw-Integration) |
| 外部 agent 通过 MCP 读写错题、录题、复习练习、组卷与 AI 增强 | [MCP 服务](MCP-Server) |
| 了解代码结构、测试和贡献要求 | [开发与贡献](Development) |
| 首次安装后如何登录，排查识别、公式或截图问题 | [常见问题](FAQ) |

## 主要能力

- 图片上传、剪贴板粘贴、文字录入、裁剪和多题框选；可先人工确认再保存。
- AI 识别题干、答案、解析、错因、学科、知识点与 1～5 星难度。
- 按题干相似度判重；重复录入时在原题下记录一次做错。
- Markdown、LaTeX、SVG 配图、带语音讲解的 SVG 动画及可选的 GeoGebra 动态演示。
- 题库文件导入（JSON / Word / Excel / CSV / PDF，可「按原样入库」不调用 AI）与选中错题导出（JSON / Excel / Word）。
- 举一反三与 AI 判题、今日复习、错题组卷、作答历史、掌握概率、学习统计和打印导出。
- 共享真题库：从 [共享题库仓库](https://github.com/margrop/wrong-notebook-question-bank) 下载小学/初中/高中题库包，导入默认不进入错题；题库全站共享、由管理员导入和管理，题目可加入各自的错题本；举一反三可按知识点从题库选题，或基于题库题目生成变式题。
- 多用户隔离、每日 AI 次数限制、管理员设置、个人偏好、Openclaw 批量导入与 MCP 服务。
- 全新安装通过一次性初始化链接（飞牛OS 为安装向导）设置管理员，不预置固定密码；随后由安装向导引导配置 AI、创建错题本。

## 推荐使用流程

1. [部署应用](Deployment)并创建管理员账号：桌面版、安卓单机版自动打开设置页，飞牛OS 在安装向导中填写，Docker、npm 使用启动日志中的一次性初始化链接。
2. [配置并测试 AI](AI-Configuration)，图片识别需要支持图片输入的模型。
3. 创建错题本，选定学段和学科，再[录入与校对题目](User-Guide)。
4. 通过[举一反三和试卷](Practice-and-Exams)复习，并回填作答结果。
5. 定期[导出个人数据并备份整站](Backup-and-Restore)。

## 项目入口

[源码](https://github.com/margrop/wrong-notebook) · [版本发布](https://github.com/margrop/wrong-notebook/releases) · [问题反馈](https://github.com/margrop/wrong-notebook/issues) · [项目介绍](https://www.ponynote.com/)（[备用](https://wrong-notebook.margrop.net/)） · [支持项目](https://github.com/margrop/wrong-notebook#-支持项目)
