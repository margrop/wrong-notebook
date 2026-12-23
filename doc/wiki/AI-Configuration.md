# AI 模型配置

管理员可以在网页设置中修改 AI 配置，保存后后续请求读取新配置，无需重启服务。配置写入 `config/app-config.json`，已保存字段优先于环境变量。

## 配置步骤

1. 以管理员身份登录，打开“设置 → AI 设置”。
2. 选择提供商，填写 API Key、接口地址和模型或部署名称。提供商下方附有官方接入文档链接（有国内站和国际站的两个都列出），「API Key」和「模型名称」旁另有获取说明和模型列表的链接，可核对地址和模型名称。
3. 测试连接；需要时从接口获取模型列表。测试失败时，除错误类型外还会显示服务商的原始报错（如额度用完、模型不存在），便于排查。
4. 保存设置，再用一道真实题目检查图片输入、解析格式和答案质量。

AI 设置、连接测试、模型列表与提示词设置只向管理员开放。「OpenAI / Compatible」（Chat Completions）支持最多 10 个实例，通过当前激活实例决定实际使用的配置。Responses API 使用独立的配置。

## 本机 Codex CLI（可选）

仅适用于 Linux 或 macOS 上可信的单用户源码部署。安装支持 `--ignore-user-config` 的 Codex CLI（已验证 0.177.4），在项目目录另开终端，保持进程运行。

```bash
codex login
node --env-file=.env scripts/codex-bridge.mjs
```

首次启动在 `CONFIG_DIR`（默认 `./config`）中生成权限为 `600` 的 `codex-bridge.key`，重启自动复用。可用 `--key-file /path/to/private.key` 指定文件。未指定参数时，来自管道或重定向的非空口令优先于默认文件。已有口令可预先保存到该文件并执行 `chmod 600`，避免更换口令。请勿将口令提交到版本库。

在 AI 设置中选择 OpenAI / Compatible（Chat Completions），API Key 填口令文件中的值，Base URL 填 `http://127.0.0.1:39301/v1`，手动填写模型 `codex`，测试并保存。仅在更换口令后需要同步更新 API Key。桥接使用 CLI 登录账号的默认模型，忽略个人配置，不提供模型列表。支持文本和内嵌 PNG、JPEG、WebP，单次请求上限 32 MiB。桥接最多同时处理 2 个请求，另可排队 8 个。CLI 返回用量时，桥接将输入、缓存命中和输出 token 数交给错题本统计。

题目和图片会发送给 Codex，消耗登录账号额度。请使用独立低权限系统账号，不要向其他用户开放错题本或转发桥接端口。CLI 只读模式仍可能读取该账号有权限访问的文件。

## 提供商参数

| 提供商 | 必需参数 | 地址与默认模型 |
| --- | --- | --- |
| MiniMax | API Key | 默认 `https://api.minimax.cn/v1`；代码默认 `DeepSeek-Flash` |
| MiniMax Code OAuth | 在设置页网页登录 MiniMax Code 账号 | 固定接口 `https://agent.minimax.cn/mavis/api/v1/llm`；代码默认 `MiniMax-M3.1-Flash` |
| MiniMax Code OAuth（国际站） | 在设置页单独网页登录；需海外网络 | 固定接口 `https://agent.minimax.io/mavis/api/v1/llm`；代码默认 `MiniMax-M3.1-Flash` |
| 硅基流动 SiliconFlow（国内站） | API Key；注册并实名认证后有免费文字模型 | 默认 `https://api.siliconflow.cn/v1`；代码默认免费模型 `THUDM/GLM-Z1-9B-0414`（仅文字输入） |
| 硅基流动（国际站） | API Key；独立账号，新用户有 $1 赠金 | 默认 `https://api.siliconflow.com/v1`；代码默认 `Qwen/Qwen3-VL-8B-Instruct`（支持图片输入） |
| 智谱 GLM | API Key | 默认 `https://open.bigmodel.cn/api/paas/v4`；代码默认 `glm-5.4` |
| DeepSeek | API Key | 默认 `https://api.deepseek.com`；代码默认 `deepseek-flash` |
| Kimi | API Key | 默认 `https://api.moonshot.cn/v1`；代码默认 `kimi-k3.1-pro` |
| 千问 Qwen | API Key（推荐百炼 Token Plan，以 `sk-sp-` 开头） | 默认 Token Plan 地址 `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`，按量付费的 Key 改填 `https://dashscope.aliyuncs.com/compatible-mode/v1`；代码默认 `qwen4-max` |
| 阶跃星辰 StepFun | API Key（推荐 Step Plan 套餐） | 默认 Step Plan 地址 `https://api.stepfun.com/step_plan/v1`，按量付费改填 `https://api.stepfun.com/v1`，国际站 `https://api.stepfun.ai/v1`；代码默认 `step-5` |
| 小米 MiMo | API Key | 默认 `https://api.xiaomimimo.com/v1`（Token Plan 改填控制台页面地址）；代码默认 `mimo-v2.6-pro` |
| 腾讯混元（TokenHub） | API Key | 默认 `https://tokenhub.tencentmaas.com/v1`，国际站 `https://tokenhub-intl.tencentmaas.com/v1`；代码默认 `hy4` |
| 百度千帆（ERNIE） | API Key | 默认 `https://qianfan.baidubce.com/v2`；代码默认 `ernie-5.1` |
| 火山引擎 豆包 | API Key（按量付费；订阅套餐时选择对应的套餐渠道） | 默认 `https://ark.cn-beijing.volces.com/api/v3`，国际站 `https://ark.ap-southeast.bytepluses.com/api/v3`；代码默认 `doubao-seed-evolving` |
| 火山引擎 Agent Plan | Agent Plan 专属 API Key | 默认 `https://ark.cn-beijing.volces.com/api/plan/v3`；代码默认 `doubao-seed-evolving`（也可填 `ark-code-latest`，使用方舟控制台「开通管理」中选择的模型）；套餐含豆包语音合成 |
| 火山引擎 Coding Plan | 火山方舟 API Key | 默认 `https://ark.cn-beijing.volces.com/api/coding/v3`（改成 `/api/v3` 不计入套餐、按量计费）；代码默认 `doubao-seed-evolving`（也可填 `ark-code-latest`，使用方舟控制台「开通管理」中选择的模型）；套餐不含语音合成 |
| 火山引擎（免费试用） | 火山方舟 API Key | 默认 `https://ark.cn-beijing.volces.com/api/v3`；使用新用户的[免费推理额度](https://www.volcengine.com/docs/82379/1399514)，开启「安心体验模式」后用完自动暂停，不产生费用 |
| Ollama（本地） | API Key 填 `ollama`（本地服务要求非空但忽略内容），需支持图片输入的模型 | 默认 `http://localhost:11434/v1`；代码默认 `qwen3-vl:8b`。Docker 部署时填宿主机地址，并让 Ollama 监听局域网 |
| xAI Grok | API Key | 默认 `https://api.x.ai/v1`；代码默认 `grok-4.7` |
| OpenRouter | API Key | 默认 `https://openrouter.ai/api/v1`；代码默认 `openrouter/auto`（按请求自动路由或指定 `provider/model`） |
| Anthropic 或兼容接口 | API Key、模型 | 默认 `https://api.anthropic.com`；代码默认 `claude-sonnet-5-5` |
| Azure OpenAI | API Key、Endpoint、部署名称 | API 版本默认 `2024-02-15-preview`；模型字段用于显示 |
| OpenAI 或兼容接口（Chat Completions） | API Key | 默认 `https://api.openai.com/v1`；代码默认 `gpt-6.2-sol` |
| OpenAI Responses API（通用） | API Key | 默认 `https://api.openai.com/v1`；代码默认 `gpt-6.2-sol` |
| Gemini | API Key、可用模型 | 官方 API；代码默认 `gemini-4-hydrogen` |

默认名称来自当前代码，不代表你的账户已开通这些模型。模型可用性、计费和能力以服务商为准。

OpenAI 兼容服务的 Base URL 应包含其要求的 API 路径；Anthropic 兼容服务的 Base URL 不含 `/v1`，应用会拼接 `/v1/messages`。国产大模型官方渠道通过 OpenAI 兼容接口调用，地址和模型留空时使用官方默认值；使用国际站时改填国际站地址。

接入兼容 Responses 的网关时，选择「OpenAI Responses API（通用）」，填写该网关的 API Key、Base URL（例如 `https://api.example.com/v1`）和模型 ID。应用将 Base URL 与 `/responses` 拼接；网关没有 `/models` 时可以手动填写模型名。需要识图时选择支持图片输入的模型，并用「测试连接」确认。

本地 Ollama 通过 OpenAI 兼容接口接入。先 `ollama pull qwen3-vl:8b` 拉取支持图片输入的模型，再在「设置 → AI 设置」选择 Ollama；Base URL 和模型留空时用默认值。应用在服务端发起调用：Docker 部署时 `localhost` 指向容器，需填宿主机的局域网地址（如 `http://ollama-host.example.com:11434/v1`），并把 Ollama 的 `OLLAMA_HOST` 设为 `0.0.0.0`。识别准确率取决于所选模型的视觉能力。

## 思考等级

推理模型可在「设置 → AI 设置」的模型字段下方选择思考等级；可选项按当前模型实际支持的档位（在 `关闭思考` / `极低` / `低` / `中` / `高` / `极高` / `最大` 中按服务商模型列表或模型规格筛选，例如 Gemini 4 支持 `极高`、GLM-5.4 / Kimi K3.1 支持 `低`/`高`/`最大`、Claude 4.6 及 5+ 支持 `极高`/`最大`）动态显示。刷新模型列表会更新可选项，已保存的等级会保留，「默认（未设置）」沿用服务商默认行为。

各渠道按自己的接口格式发送：OpenAI / Compatible、Azure 与 Responses 使用 `reasoning_effort` / `reasoning.effort`（OpenAI 与 xAI Grok 4+ 自动改用 `max_completion_tokens`；小米 MiMo 与美团 LongCat 官网使用 `thinking: { type: "enabled" | "disabled" }`；腾讯混元 TokenHub 关闭思考时使用 `no_think`），Anthropic 使用 `output_config.effort`（支持自适应思考的 Claude 模型同时附带 `thinking: { type: "adaptive" }`），Gemini 2.5 使用 `thinkingBudget`，Gemini 3 起使用 `thinkingLevel`。连接测试与正常调用使用同一档位；思考耗时与 token 计入服务商额度。

## MiniMax Code OAuth

MiniMax Code OAuth 用 MiniMax Code 账号登录后调用模型，不需要 API Key：

1. 在“设置 → AI 设置”中选择 MiniMax Code OAuth。
2. 点击“网页登录”，在打开的 MiniMax 授权页面登录并确认。浏览器拦截了弹窗时，点击设置页中的“打开授权页面”。
3. 授权完成后，设置页的账号区域显示“已登录”、剩余积分和今日签到情况；保存设置并测试连接。

登录后服务每小时检查一次签到：当天（北京时间）还没有签到时自动领取 MiniMax Code 的签到积分，失败的签到会在下一次检查时重试。账号区域显示今天是否已自动签到、获得的积分和连签天数，也可以点“立即签到”。不需要时关闭“每日自动签到”并保存，或设置环境变量 `MINIMAX_CODE_AUTO_CHECKIN=false`。签到只在服务运行时进行。

登录凭据保存在配置目录的 `minimax-code.json`，Access Token 到期前自动续期；refresh token 失效时账号区域显示“登录已失效”，重新登录即可。凭据不随数据备份导出，迁移服务器时需要重新登录。

该渠道使用 MiniMax Code 桌面客户端的登录方式，不是官方开放接口，MiniMax 可能随时调整或限制，请遵守其服务条款。

## MiniMax Code OAuth（国际站）

国际站与国内站分开登录：账号接口为 `https://account.minimax.io`，模型接口为 `https://agent.minimax.io/mavis/api/v1/llm`，账号、积分和凭据都与国内站（`account.minimax.cn` / `agent.minimax.cn`）分开，不能互换。

- **需海外网络**：从中国大陆访问 `account.minimax.io` 会被重定向到国内站，得到的凭据在国际站接口无效；请通过海外网络或代理使用，并让服务端走同一网络（如 `HTTPS_PROXY`）。
- **登录与签到**：在“设置 → AI 设置”选择「MiniMax Code OAuth（国际站）」后单独网页登录，账号区域同样显示登录状态、剩余积分和今日签到，可独立开关每日自动签到。
- **配置分开**：国际站的模型和自动签到使用 `MINIMAX_CODE_GLOBAL_MODEL`、`MINIMAX_CODE_GLOBAL_AUTO_CHECKIN`；国内站仍用 `MINIMAX_CODE_MODEL`、`MINIMAX_CODE_AUTO_CHECKIN`。两个站的凭据存放在 `minimax-code.json` 的不同区块中。
- **默认模型**：`MiniMax-M3.1-Flash`；也可选 `DeepSeek-Flash`、`MiniMax-M4`、`MiniMax-M3` 等国际站模型，以设置页的模型提示为准。

该渠道同样使用 MiniMax Code 桌面客户端的 OAuth 设备码授权，不是官方开放接口；MiniMax 可能随时调整或限制，请遵守其服务条款。

## 硅基流动

硅基流动分为国内站和国际站两个渠道，账号、API Key、地址和默认模型都分开。

- **国内站**：默认地址 `https://api.siliconflow.cn/v1`，默认免费文字模型 `THUDM/GLM-Z1-9B-0414`。注册并完成实名认证后，还可使用 `THUDM/GLM-4-9B-0414`、`Qwen/Qwen2.5-7B-Instruct`、`Qwen/Qwen3-8B`、`Qwen/Qwen3.5-4B`、`deepseek-ai/DeepSeek-R1-0528-Qwen3-8B`、`XingChenAGI/Xing4.0-29B` 等免费模型。它们都只支持文字输入且有固定速率限制，适合解题、判分、知识点等纯文字任务。
- **国内站图片识别**：免费模型不能看图；拍照识别、配图重绘等任务可改用同一 Key 下的付费视觉模型，或在“渠道分工”中把图片识别交给其他渠道。
- **国际站**：默认地址 `https://api.siliconflow.com/v1`，默认模型 `Qwen/Qwen3-VL-8B-Instruct`（支持图片输入、价格较低）。独立注册，新用户有 $1 体验赠金，之后按量付费；国际站没有长期免费的文字模型。
- **配置项**：国内站 `SILICONFLOW_API_KEY`、`SILICONFLOW_BASE_URL`、`SILICONFLOW_MODEL`；国际站 `SILICONFLOW_GLOBAL_API_KEY`、`SILICONFLOW_GLOBAL_BASE_URL`、`SILICONFLOW_GLOBAL_MODEL`。API Key 分别从[国内站控制台](https://cloud.siliconflow.cn/account/ak)和[国际站控制台](https://cloud.siliconflow.com/account/ak)获取；免费模型、赠金资格和速率限制以账户页面显示为准。

## 云端语音讲解

动画的语音讲解默认由浏览器本地语音（Web Speech）朗读。管理员可在「设置 → AI 设置 → 语音讲解」改用云端语音，由服务端合成后播放，所有设备听到的音色一致：

| 方式 | API Key | 默认模型与音色 | 默认接口 |
| --- | --- | --- | --- |
| MiniMax（建议使用 M Plan） | 与 MiniMax 渠道共用 | `speech-2.8-hd`，音色 `male-qn-jingying`（精英青年） | MiniMax Base URL 加 `/t2a_v2`，即 `https://api.minimax.cn/v1/t2a_v2` |
| 千问（建议使用百炼 Token Plan） | 与千问渠道共用 | `qwen-audio-3.0-tts-plus`，音色 `longanlufeng`（龙安鲁风） | 千问 Base URL 的域名加 `/api/v1/services/audio/tts/SpeechSynthesizer` |
| 阶跃星辰（建议使用 Step Plan） | 与阶跃星辰渠道共用 | `stepaudio-2.5-tts`，音色 `qingniandaxuesheng`（青年大学生），并以指令约束语气 | 阶跃星辰 Base URL 加 `/audio/speech`，即 `https://api.stepfun.com/step_plan/v1/audio/speech` |
| 火山引擎豆包语音（建议购买资源包） | 单独的豆包语音 API Key（在[豆包语音控制台](https://console.volcengine.com/speech)创建，与火山方舟不同） | 资源 ID `seed-tts-2.0`（填在「语音模型」），音色 `zh_male_yangguangqingnian_uranus_bigtts`（阳光青年 2.0） | `https://openspeech.bytedance.com/api/v3/tts/unidirectional` |
| 火山引擎 Agent Plan（计入套餐额度） | 与火山引擎 Agent Plan 渠道共用 | 资源 ID `seed-tts-2.0`，音色 `zh_male_yangguangqingnian_uranus_bigtts` | `https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional` |
| OpenAI | 可单独填写；留空时使用「AI 设置」中当前激活的 OpenAI 配置 | `gpt-4o-mini-tts`，音色 `cedar`，并以指令约束语气（OpenAI 计划于 2027-01-06 下线该模型） | OpenAI Base URL 加 `/audio/speech`，即 `https://api.openai.com/v1/audio/speech` |
| 智谱 GLM-TTS（建议使用 GLM Coding Plan） | 与智谱 GLM 渠道共用 | `glm-tts`，音色 `xiaochen`（小陈） | GLM Base URL 加 `/audio/speech`，即 `https://open.bigmodel.cn/api/paas/v4/audio/speech` |

- 默认音色为年轻男声，自然、清晰、略带科技感；千问另用指令要求不用播音腔、不模仿角色。模型、音色和接口地址都可修改（API Key 旁附获取说明，其余字段旁附服务商的说明文档或音色列表链接），「保存并试听」会先保存设置再朗读一段示例，失败时在按钮下方显示服务商的原始报错（如 MiniMax 的 `2056` 表示 Token Plan 当前用量窗口的额度已用完）。
- 合成结果统一到约 -15 LUFS 的响度（峰值不超过 -1.5 dBFS），编码为 48kbps 的 MP3，按服务商、模型、音色和文字缓存在配置目录的 `tts-cache/`，同一段讲解只合成一次，超过 500MB 时删除最早的缓存。
- 开启语音时一次合成整个动画的讲解语音，已有动画可点「重新生成语音」重新合成，两者都登记为后台任务；已生成语音的动画打开时默认开启语音讲解。合成会消耗服务商额度，不计入每人每日的 AI 次数。
- 火山引擎为新用户提供[免费试用额度](https://docs.volcengine.com/docs/ark/free-inference-quota?lang=zh)，可参考文档自行开通；覆盖哪些模型（包括语音）以控制台「开通管理」显示为准。
- 云端语音失败（未配置 Key、服务商报错等）时，播放器自动改用浏览器语音。
- 网页数据导出包含与动画讲解文字一致的云端语音，导入后写回缓存，无需重新合成。

## 环境变量

基础选择使用 `AI_PROVIDER`，默认 `minimax`，可选 `minimax`、`minimax-code`、`minimax-code-global`、`glm`、`deepseek`、`kimi`、`qwen`、`stepfun`、`mimo`、`hunyuan`、`qianfan`、`volcengine`、`volcengine-agent`、`volcengine-coding`、`volcengine-free`、`siliconflow`、`siliconflow-global`、`ollama`、`xai`、`openrouter`、`anthropic`、`azure`、`openai`、`openai-responses`、`gemini`。

| 提供商 | 配置项 |
| --- | --- |
| MiniMax | `MINIMAX_API_KEY`、`MINIMAX_BASE_URL`、`MINIMAX_MODEL` |
| MiniMax Code OAuth | `MINIMAX_CODE_MODEL`、`MINIMAX_CODE_AUTO_CHECKIN`（账号只能在网页中登录） |
| MiniMax Code OAuth（国际站） | `MINIMAX_CODE_GLOBAL_MODEL`、`MINIMAX_CODE_GLOBAL_AUTO_CHECKIN`（单独网页登录；需海外网络） |
| 智谱 GLM | `GLM_API_KEY`、`GLM_BASE_URL`、`GLM_MODEL` |
| DeepSeek | `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL` |
| Kimi | `KIMI_API_KEY`、`KIMI_BASE_URL`、`KIMI_MODEL` |
| 千问 Qwen | `QWEN_API_KEY`、`QWEN_BASE_URL`、`QWEN_MODEL` |
| 阶跃星辰 StepFun | `STEPFUN_API_KEY`、`STEPFUN_BASE_URL`、`STEPFUN_MODEL` |
| 小米 MiMo | `MIMO_API_KEY`、`MIMO_BASE_URL`、`MIMO_MODEL` |
| 腾讯混元（TokenHub） | `HUNYUAN_API_KEY`、`HUNYUAN_BASE_URL`、`HUNYUAN_MODEL` |
| 百度千帆（ERNIE） | `QIANFAN_API_KEY`、`QIANFAN_BASE_URL`、`QIANFAN_MODEL` |
| 火山引擎 豆包 | `VOLCENGINE_API_KEY`、`VOLCENGINE_BASE_URL`、`VOLCENGINE_MODEL` |
| 火山引擎 Agent Plan | `VOLCENGINE_AGENT_API_KEY`、`VOLCENGINE_AGENT_BASE_URL`、`VOLCENGINE_AGENT_MODEL` |
| 火山引擎 Coding Plan | `VOLCENGINE_CODING_API_KEY`、`VOLCENGINE_CODING_BASE_URL`、`VOLCENGINE_CODING_MODEL` |
| 火山引擎（免费试用） | `VOLCENGINE_FREE_API_KEY`、`VOLCENGINE_FREE_BASE_URL`、`VOLCENGINE_FREE_MODEL` |
| 硅基流动 SiliconFlow（国内站） | `SILICONFLOW_API_KEY`、`SILICONFLOW_BASE_URL`、`SILICONFLOW_MODEL` |
| 硅基流动（国际站） | `SILICONFLOW_GLOBAL_API_KEY`、`SILICONFLOW_GLOBAL_BASE_URL`、`SILICONFLOW_GLOBAL_MODEL` |
| Ollama（本地） | `OLLAMA_API_KEY`（可填 `ollama`）、`OLLAMA_BASE_URL`、`OLLAMA_MODEL` |
| xAI Grok | `XAI_API_KEY`、`XAI_BASE_URL`、`XAI_MODEL` |
| OpenRouter | `OPENROUTER_API_KEY`、`OPENROUTER_BASE_URL`、`OPENROUTER_MODEL` |
| 豆包语音（云端语音） | `VOLCENGINE_TTS_API_KEY` |
| Anthropic | `ANTHROPIC_API_KEY`、`ANTHROPIC_BASE_URL`、`ANTHROPIC_MODEL` |
| Azure | `AZURE_OPENAI_API_KEY`、`AZURE_OPENAI_ENDPOINT`、`AZURE_OPENAI_DEPLOYMENT`、`AZURE_OPENAI_API_VERSION`、`AZURE_OPENAI_MODEL` |
| OpenAI | `OPENAI_API_KEY`、`OPENAI_BASE_URL`、`OPENAI_MODEL` |
| OpenAI Responses API | `OPENAI_RESPONSES_API_KEY`、`OPENAI_RESPONSES_BASE_URL`、`OPENAI_RESPONSES_MODEL` |
| Gemini | `GOOGLE_API_KEY`、`GEMINI_BASE_URL`、`GEMINI_MODEL` |

如果网页里已经保存配置，仅修改环境变量可能不会改变实际生效值；先检查网页中所选提供商和激活实例。全局 AI 分析超时可在管理员“设置 → 通用”中调整，代码默认 180 秒。

## 模型能力要求

| 能力 | 对应功能 |
| --- | --- |
| 图片输入 | 拍照识别、基于原图重绘配图、有原图时重新解答 |
| 数学推理与规范 LaTeX | 答案、解析、错因和难度评定 |
| 按指定标签或 JSON 返回内容 | 各类 AI 结果解析 |
| 输出 SVG 代码 | 静态配图与 SVG 动画讲解 |
| 足够长的输出 | 包含配图的识别结果及分步骤动画 |

SVG 配图与动画由语言模型输出代码生成，不调用图片生成接口。动画常需要较长输出，应用每次调用都直接按模型允许的最大输出请求（已知模型用官方上限，未知模型用 262144（256K），接口报超限时自动读出模型上限再试并记住）；模型本身也必须支持相应长度。按 `max_tokens` 预扣额度的中转网关（如 NewAPI）需要账户余额足以覆盖预扣。

## 提示词与生成规则

管理员可在“提示词”页自定义识别、解题和举一反三模板，适合按孩子的年级、薄弱点和习惯调整讲解方式与语气。默认模板可用“复制”取走，改好后用“用剪贴板替换”整体覆盖，也可“恢复默认”。模板中的 `{{变量}}` 会被替换为每道题的数据，遗漏时页面会列出；应用仍会补齐输出协议、语言、年级、知识点和生成题型规则。应用对生成题目还有统一约束：试卷新题按所选/来源题型生成，单选、多选、判断题保留选项或判断写法，其他题型使用填空题或解答题；题目内容不含题号和分值。

## 渠道分工与备用渠道

“渠道分工”可让图片识别与文本分析分别使用不同渠道：拍照识别、重绘配图、图片分题和带图重新解题需要能看图的模型，解题、判分、知识点等纯文字任务用便宜的文字模型即可，两类可各填各的 API Key。另外可选一个“备用渠道”，当主渠道返回额度不足（含免费积分或余额用完）、登录失效、无权限或模型不存在时，同一次调用自动改用备用渠道；免费 MiniMax Code 积分用完后由付费渠道接手，无需手动切换。用量按实际使用的渠道分别记录。留空表示跟随默认渠道或停用备用渠道。

计算题核对等价答案，证明和说明理由题检查必要论证；不要求过程且结论能直接比对时才本地判对，其他情况交给 AI 判定。

GeoGebra 的文字、不等式和标签参数按共用命令清单校验，重新生成时附带实际执行错误反馈。

应用统一保留输出协议、字段语言、年级范围及候选知识点约束，旧自定义模板遗漏变量时也会补齐。识别保留原题和学生作答原文，解析与错因分析跟随界面语言，学科、年级和知识点存储值不翻译；AI 返回的知识点会按候选清单过滤并去重，手工添加的标签不受影响。掌握度评估携带本次评估时间和练习间隔。

知识点识别依据错题本的学段与学科，从对应知识点库选择标签。新接入服务时，建议分别验证文字录入、图片识别、举一反三和动画讲解。

## 网络与凭据

容器内的 `localhost` 指容器自身；AI 服务在其他主机或容器时，需要使用容器可访问的地址。需要代理时，可通过 `HTTP_PROXY` / `HTTPS_PROXY` 配置服务端网络。

API Key 保存在服务端配置中。备份 `config/` 时应妥善保存，反馈问题时只提供经过脱敏的配置、日志和错误信息。

实现入口：[配置读取](https://github.com/margrop/wrong-notebook/tree/main/src/lib/config) · [提供商选择](https://github.com/margrop/wrong-notebook/blob/main/src/lib/ai/index.ts) · [提示词](https://github.com/margrop/wrong-notebook/tree/main/src/lib/ai/prompts)。
