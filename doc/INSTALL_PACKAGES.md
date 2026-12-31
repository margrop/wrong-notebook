# 安装包

除 Docker 镜像外，每个版本还提供以下安装包，均可在 [GitHub Releases](https://github.com/margrop/wrong-notebook/releases) 下载（npm 包发布到 npm 仓库）。

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| npm | `npm install -g wrong-notebook` | 需要 Node.js 22.15 及以上，适合服务器或已有 Node 环境 |
| Windows | `WrongNotebook-Win-Setup-<版本>-x64.exe` / `WrongNotebook-Win-Portable-<版本>-x64.exe`，或通过 Scoop（`margrop/scoop-bucket`）/ WinGet（`margrop.WrongNotebook`） | 安装版 / 免安装版 |
| macOS | `WrongNotebook-Mac-<版本>-arm64.dmg`（Apple 芯片）/ `-x64.dmg`（Intel），另有同名 `.zip`，或通过 Homebrew：`brew install --cask --no-quarantine margrop/tap/wrong-notebook` | 本地自签名（ad-hoc），未经 Apple 公证；手动安装首次打开需到「系统设置 → 隐私与安全性」点击「仍要打开」 |
| Linux | `WrongNotebook-Linux-<版本>-<架构>.AppImage` / `.deb`，Debian / Ubuntu 也可通过 APT 源 `https://www.ponynote.com/apt` 安装 `wrong-notebook-desktop` | x86_64 与 arm64 |
| 飞牛OS | `WrongNotebook-FnOS-<版本>-x86.fpk` / `-arm.fpk` | 在应用中心手动安装，依赖应用中心的 Node.js v24 |
| 群晖 DSM | `WrongNotebook-Synology-<版本>-x86_64.spk` / `-arm64.spk` 或套件源 `https://www.ponynote.com/spk/` | 支持添加套件源在线安装/升级或手动安装；内置镜像的 Docker 套件，需 Container Manager |
| 威联通 QTS | `WrongNotebook-QNAP-<版本>-x86_64.qpkg` / `-arm64.qpkg` | App Center 手动安装；内置镜像的 Docker 套件，需 Container Station |
| 安卓手机 | `WrongNotebook-Android-Phone-<版本>.apk` | 单机版，内置服务端，无需部署服务器；锁定竖屏 |
| 安卓平板 | `WrongNotebook-Android-Tablet-<版本>.apk` | 单机版，内置服务端，无需部署服务器；横竖屏自动旋转 |
| 安卓手机 / 平板（客户端） | `WrongNotebook-Android-Client-Phone-<版本>.apk` / `-Client-Tablet-<版本>.apk` | 客户端版，连接已部署的服务器 |

校验和见 Release 中的 `SHA256SUMS.txt`。

除安卓客户端版和群晖/威联通 Docker 套件外，所有安装包（含安卓单机版）运行同一个服务端（Next.js standalone 构建）和启动器 `packaging/runtime/launcher.js`，行为与 Docker 镜像一致；群晖/威联通套件直接运行同版本 Docker 镜像：

- 首次启动复制预置数据库（含系统标签，不含管理员）。服务启动后在日志中打印一次性初始化链接，令牌同时保存在数据目录的 `config/setup-token`；打开链接设置管理员账号后令牌即删除。桌面版和安卓单机版会自动打开该链接。
- 每次启动执行 `prisma migrate deploy`，只做增量迁移，升级保留已有数据。
- 启动时增量补齐小学、初中和高中语文的内置章节与知识点，并补齐大学各学科的年级根节点（大一 ~ 大四，不含知识点，供 AI 生成的标签挂载）；不删除已有标签，保留标签 ID、题目关联、自定义标签和其他标签体系；重复启动不会重复创建。
- 数据库、`config/app-config.json` 和自动生成的 NextAuth 密钥都在数据目录，安装目录可以只读。

## 各平台说明

### npm

```bash
npm install -g wrong-notebook
wrong-notebook --port 3000 --host 0.0.0.0 --data-dir ~/.wrong-notebook
```

- 数据目录默认 `~/.wrong-notebook`，也可用环境变量 `WRONG_NOTEBOOK_HOME`。
- 安装时由 postinstall 按本机平台生成 Prisma Client 并下载引擎。国内网络可设置 `PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma`。
- 需要后台常驻时可交给 systemd、pm2 等进程管理工具。

### Windows / macOS / Linux 桌面版

桌面版基于 Electron，内置服务端，打开即用：

- 内置服务端始终只监听 `127.0.0.1`（默认端口 39300，被占用时自动顺延）。
- **全自动更新**：桌面版默认开启后台自动更新（启动后延迟 15 秒及每隔 4 小时自动检查，可在菜单栏「文件」或右键菜单中切换开关或手动触发「检查更新…」，也可通过环境变量 `UPDATE_CHECK_DISABLED=true` 禁用）。检查更新时并发探测官方 GitHub Releases 与国内 CNB（`cnb.cool`）加速源，按网络连通性与延迟自动择优，主源下载失败时自动回退备用源；下载后强制校验 Release 中的 `SHA256SUMS.txt`，校验通过后在退出应用时零干预自动完成静默安装/原子替换（支持 Windows 安装版/免安装版、macOS `.app`、Linux AppImage；Debian/Ubuntu `.deb` 包因需管理员权限仍提示通过 `apt` 或手动升级），也可点击系统通知或菜单立即重启更新。
- **可选局域网访问**：完成管理员初始化后，可通过菜单栏「文件 → 局域网访问…」（Windows / Linux 按 `Alt` 显示菜单栏，或直接在页面右键菜单打开）按需开启，支持「仅本次开启」或「长期开启」。开启后会启动受限的局域网 HTTP 转发网关（默认端口 39301，仅放行私有局域网 IP、拒绝公网来源并禁止访问 `/initialize`，且仍需账号密码登录）。Windows 首次弹出防火墙提示时请仅勾选「专用网络」，不要勾选「公用网络」。
- 数据目录：Windows `%APPDATA%\WrongNotebook\data`，macOS `~/Library/Application Support/WrongNotebook/data`，Linux `~/.config/WrongNotebook/data`。服务日志在数据目录的 `logs/server.log`。
- 卸载不会删除数据目录。
- Windows 桌面版也可通过 Scoop（免安装版）或 WinGet（安装版，仅同步正式版）安装和升级：
  ```powershell
  # Scoop
  scoop bucket add margrop https://github.com/margrop/scoop-bucket
  scoop install margrop/wrong-notebook

  # WinGet（首次上架 microsoft/winget-pkgs 合并后可用）
  winget install margrop.WrongNotebook
  ```
- 当前 Windows 安装包仍未签名，可能出现 SmartScreen 提示，选择「仍要运行」。项目已通过 SignPath Foundation 审核，正在用测试证书接入，取得生产证书后按 [Windows 签名配置](WINDOWS_SIGNING.md)启用；实际签名范围和职责见 [Code signing policy](CODE_SIGNING.md)，数据处理见[隐私说明](PRIVACY.md)。
- macOS 桌面版也可通过自建 Homebrew Tap 安装或升级（仅同步正式版）：
  ```bash
  brew install --cask --no-quarantine margrop/tap/wrong-notebook
  brew upgrade --cask --no-quarantine wrong-notebook
  ```
- macOS 安装包在打包时做了 ad-hoc 签名（`packaging/desktop/package.json` 中 `mac.sign.identity` 为 `-`，并关闭 hardened runtime），整个 `.app` 能通过 `codesign --verify --deep --strict`，但未经 Apple 公证，Gatekeeper 仍会拦截首次打开。在「系统设置 → 隐私与安全性」点击「仍要打开」即可；若仍提示「已损坏」（旧版本安装包常见），执行 `xattr -cr /Applications/WrongNotebook.app` 和 `codesign --force --deep --sign - /Applications/WrongNotebook.app`（移除隔离属性并在本机重新自签名）。
- Debian / Ubuntu 桌面版也可通过官方 APT 源在线安装与升级（仅同步正式版，索引托管在 `www.ponynote.com/apt`，`.deb` 下载重定向至 GitHub Releases）：
  ```bash
  curl -fsSL https://www.ponynote.com/apt/wrong-notebook.asc | sudo gpg --dearmor -o /usr/share/keyrings/wrong-notebook.gpg
  echo "deb [signed-by=/usr/share/keyrings/wrong-notebook.gpg] https://www.ponynote.com/apt stable main" | sudo tee /etc/apt/sources.list.d/wrong-notebook.list
  sudo apt update && sudo apt install wrong-notebook-desktop
  ```
- Linux 的 Prisma 引擎需要 OpenSSL 3（Ubuntu 22.04、Debian 12 及更新版本）。
- `.deb` 安装包声明了 Electron 运行依赖（`libnss3`、`libgtk-3-0`、`libxss1`、`libgbm1`、`xdg-utils` 与 `libasound2 | libasound2t64`），安装时由包管理器补齐；AppImage 不自带这些库，需系统已安装。
- Ubuntu 24.04 及更新版本默认通过 AppArmor 限制非特权用户命名空间，AppImage 启动可能报沙箱错误。优先安装 `.deb`；仍要用 AppImage 时，可临时执行 `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`，或在 `/etc/sysctl.d/99-wrong-notebook.conf` 写入 `kernel.apparmor_restrict_unprivileged_userns=0` 后重启生效。

### 飞牛OS

1. 在应用中心安装 Node.js v24。
2. 应用中心 →「手动安装」，选择与设备架构对应的 `.fpk`。安装向导中设置管理员邮箱和密码（至少 6 位，不能是 `123456`）；安装脚本只保存密码的 bcrypt 哈希（`config/initial-admin.json`），服务首次启动时据此创建管理员后删除该文件。向导最后一步须勾选同意[使用协议](EULA.md)，同意的版本一并写入该文件，首次启动时记为管理员已同意并默认开启匿名遥测外发（可在设置中关闭）。
3. 安装后从桌面图标打开，用向导中设置的账号登录，服务端口 39300，局域网内其他设备也可通过 `http://<NAS 地址>:39300` 访问。

数据保存在应用数据目录（`@appdata/com.margrop.wrongnotebook`），日志为其中的 `wrong-notebook.log`。保留旧数据重装时沿用原有账号，向导中填写的管理员会被忽略；向导设置失败时（见 `install.log`），改用 `wrong-notebook.log` 中的初始化链接。

### 群晖 DSM

1. 先在套件中心安装 **Container Manager**（20.10.23-1432 及以上）。
2. 安装方式任选其一（需要 DSM 7.2.1 及以上，不依赖 NAS 的 Node.js）：
   - **套件源在线安装（推荐）**：打开 **套件中心 → 设置 → 套件来源 → 新增**，名称填「小马错题本」，位置填 `https://www.ponynote.com/spk/`，确认后在左侧「社群」分类安装，后续新版本可直接在线升级。
   - **手动安装**：套件中心 →「手动安装」，按 NAS 的处理器选择 `WrongNotebook-Synology-<版本>-x86_64.spk`（Intel / AMD）或 `-arm64.spk`（64 位 ARM）。
3. 套件在 Container Manager 中创建项目 `wrong-notebook`，加载内置的 `ghcr.io/margrop/wrong-notebook:<版本>` 镜像并映射主机端口 `39300` → 容器 `3000`；安装时无需联网拉取镜像。
4. 从 DSM 主菜单的「小马错题本」图标或 `http://<NAS>:39300` 进入应用，首次启动按页面提示设置管理员。升级套件会按新镜像重建容器并保留数据；卸载套件会移除容器和镜像，保留数据目录，重装后可继续使用。

数据在套件数据目录 `/volumeN/@appdata/wrongnotebook`（数据库、`config/` 和自动生成的会话密钥 `.nextauth_secret`）。该目录在 File Station 中不可见，备份请用应用内的数据导出，或通过 SSH 复制。

套件只管理容器，不内置 Node.js；需保持 Container Manager 运行。实现上有几点由 DSM 7 决定：

- SPK 外层是未压缩的 tar；用 gzip 压缩时套件中心提示「套件文件格式不正确」，`build.mjs` 打包后会检查。
- 第三方套件不能以 root 运行（`conf/privilege` 为 `run-as: package`），套件脚本无法调用 docker。容器由 `conf/resource` 的 `docker-project` 资源按 `package/compose/compose.yaml` 创建，并随套件启停；`start-stop-status` 只按端口是否响应报告状态。
- `docker-project` 会强制容器以套件用户运行，镜像入口脚本在非 root 下不改属主、不降权；数据卷因此使用套件用户可写的套件数据目录，配置经 `CONFIG_DIR` 放在其中。
- `INFO` 声明 `adminprotocol`、`adminport` 与 `adminurl`，让套件中心的「打开」按钮直接指向 `http://<NAS>:39300/`；主菜单图标仍由 `dsmuidir`（`package/ui/config`）提供。若重装时套件中心提示端口已被旧容器登记占用，先在 Container Manager 中删除旧的 `wrong-notebook` 项目再安装。

### 威联通 QTS

1. 先在 App Center 安装 **Container Station**。
2. App Center →「手动安装」，按 NAS 的处理器选择 `WrongNotebook-QNAP-<版本>-x86_64.qpkg`（Intel / AMD）或 `-arm64.qpkg`（64 位 ARM）；不依赖 NAS 的 Node.js。
3. 套件脚本检查 Docker、加载内置的同版本镜像（本地已有该版本时直接使用，归档不可用时才联网拉取）、生成 `NEXTAUTH_SECRET`、映射主机端口 `39300` → 容器 `3000`，数据放在 `/share/Container/wrong-notebook/{data,config}`；无 Container 共享目录时回退到 `/share/Public/wrong-notebook`。
4. App Center 的打开链接进入应用，首次启动按页面提示设置管理员。升级套件会按新镜像重建容器并保留数据；卸载套件保留数据目录，重装后可继续使用。

套件只管理容器，不内置 Node.js；需保持 Container Station 运行。

### 安卓手机 / 平板

安卓 App（`packaging/android`）分两种，各有手机版（`Phone`，锁定竖屏）和平板版（`Tablet`，横竖屏自动旋转）。安装时需允许「安装未知来源应用」。

| | 单机版 `WrongNotebook-Android-<Phone\|Tablet>-<版本>.apk` | 客户端版 `WrongNotebook-Android-Client-<Phone\|Tablet>-<版本>.apk` |
| --- | --- | --- |
| 服务端 | 内置，在手机上运行 | 需先用 Docker 或其他安装包部署 |
| 数据 | 保存在本机，卸载 App 时删除 | 保存在服务器 |
| 安装包大小 | 约 75MB | 约 2MB |
| 系统要求 | Android 8.0 及以上，64 位 ARM（arm64-v8a），已适配 Android 15+ 的 16KB 内存页设备 | Android 7.0 及以上 |
| 系统 WebView | Android System WebView 111 及以上，过旧时页面顶部提示升级 | 同左 |
| 包名 | `com.margrop.wrongnotebook.standalone` | `com.margrop.wrongnotebook` |

两种 App 包名不同，可以同时安装；同一种的手机版和平板版包名相同，可以互相覆盖安装。

#### 单机版

APK 内置 Node.js、Prisma 引擎和与其他安装包相同的服务端：

1. 打开 App 时在本机启动服务端（只监听 `127.0.0.1`，其他设备无法访问）。首次启动或升级后需要先解压服务端并初始化数据库，会稍慢一些。
2. 首次启动自动打开初始化页，设置管理员邮箱和密码后进入安装向导，配置 AI 渠道并创建第一个错题本。
3. 数据库、配置和日志保存在 App 私有目录（`files/data`），卸载 App 会删除全部数据。数据中含 API Key 等敏感信息，两种 App 都不参与系统备份（`allowBackup=false`），卸载或换机前请在「设置」中导出备份，到新设备上再导入。

App 切到后台后系统可能结束服务端进程，回到前台时会自动重新启动并保留当前页面（如错题录入、试卷作答），不会跳回首页。

#### 客户端版

客户端版是原生 WebView 外壳，不内置服务端：

1. 首次打开填写服务器地址，如 `http://192.168.1.10:3000`，省略协议时默认 `http://`。客户端会请求 `/api/health` 确认是错题本服务器；检查失败（如自签名证书）时可选择仍然使用。
2. 之后在「设置 → 关于」中可查看当前服务器并更换；连接失败的页面上也有「更换服务器」按钮。

局域网部署通常使用 HTTP，客户端允许明文连接。使用自签名证书的 HTTPS 时，首次访问会提示证书不受信任，确认后在本次运行中信任；也可以在系统中安装该证书的 CA，之后不再提示。

#### 原生能力

两种 App 都补齐了 WebView 默认不具备的能力：

- 网页的「拍照」「相册」「从文件选择」分别打开系统相机、照片选择器（Android 13 起为系统照片选择器）和文件选择器；拍照调用系统相机应用，App 不申请相机权限，相机不可用时提示改用相册或文件。「从文件选择」按网页的 `accept` 类型过滤（图片、PDF、JSON 与常见文档扩展名），图片类入口额外列出 HEIC/HEIF 类型，便于选到被系统标成未知类型的照片。
- 导出备份、下载试卷等文件通过系统「另存为」保存；保存完成后提示「已保存到 <文件名>」，取消时不误报导出成功，拉取下载内容失败时提示「下载失败」。导出文件可能很大（含题目原图、云端语音），网页分块写入 App 目录的临时文件后再复制到用户选择的位置，保存对话框期间 App 被系统回收也不会丢失内容。
- 打印预览中的「打印」调用系统打印，可另存为 PDF。
- 错题本以外的链接（项目主页、AI 服务商控制台等）用系统浏览器打开。

网页可以通过 User-Agent 中的 `WrongNotebookAndroid/<版本> (phone|tablet)` 识别 App，App 向网页提供的接口见 `src/lib/android-app.ts`。

## 本地构建

需要 Node.js 22.15 及以上。Prisma 引擎与构建机平台一致，桌面版和飞牛OS 包须在目标平台（及架构）上构建；群晖/威联通套件为 Docker 套件，可在任意 Linux 构建。

```bash
npm ci
node scripts/package/build.mjs bundle                 # 构建通用服务端包 dist/bundle
node scripts/package/build.mjs npm                    # dist/wrong-notebook-<版本>.tgz
node scripts/package/build.mjs desktop --mac --arm64  # 参数原样传给 electron-builder
node scripts/package/build.mjs fnos --arch x86        # 需要 PATH 中有 fnpack（1.3.4+）；签名可传 --key/--cert 或环境变量 FNOS_SIGN_KEY/FNOS_SIGN_CERT
node scripts/package/fnos-screenshots.mjs              # 生成飞牛OS 应用中心桌面/平板/手机三端上架截图到 dist/fnos-screenshots/
node scripts/package/build.mjs synology                # 群晖 SPK（noarch，安装时在线拉取镜像），无需 bundle
node scripts/package/build.mjs synology --arch x86_64 --image image.tar.gz  # 内置镜像的群晖 SPK，qnap 同
node scripts/package/build.mjs qnap                    # 威联通 QPKG，需要 PATH 中有 QDK qbuild
bash scripts/package/build-android-prisma-engines.sh dist/android-prisma-engines  # 安卓单机版需要的 Prisma 引擎
node scripts/package/build.mjs android                # 单机版和客户端版 APK，可加 --mode standalone|client、--flavor phone|tablet
```

群晖 SPK 和威联通 QPKG 是 Docker 套件，不打包 Node.js 或 Prisma 引擎；构建时只生成 compose 项目（群晖）或容器控制脚本（威联通）、`INFO`/`qpkg.cfg` 和图标。发版时 Packages 工作流等同一标签的镜像推送到 ghcr.io 后，用 skopeo 按架构导出为 `docker save` 格式的归档（`--image`，gzip 压缩，镜像名须为 `ghcr.io/margrop/wrong-notebook:<版本>`），内置进套件并按 `--arch x86_64` / `arm64` 分别出包（每个约 120 MB）：群晖经 `docker-project` 的 `preload-image` 加载，威联通把归档放进 QDK 的架构目录，启动时 `docker load`。不传 `--image` 时生成安装时在线拉取镜像的 noarch 套件，用于本地调试。`qnap` 需要 QDK 2.5.3：`/usr/share/QDK/bin` 加入 PATH，`qbuild` 生成自解压 `.qpkg`。

桌面版使用 Electron 45（内置 Node.js 24）和 electron-builder 27，服务端由 Electron 自带的 Node 运行。electron-builder 复制 `extraResources` 时总会跳过来源目录根层的 `node_modules`，因此 `packaging/desktop/package.json` 在 `fileOptions.extraResources` 中把 `server/node_modules` 单独列为一项；打包后 `build.mjs` 会检查 Prisma Client 等关键文件是否进入安装包。

PDF 导入的浏览器端解析需要 pdfjs-dist 的 CMap 与标准字体数据（`public/pdfjs/`），`npm run build` 前会通过 `prebuild` 自动从 `pdfjs-dist` 包内复制到 `public/pdfjs/`（约 2.5MB），无需手动处理。

安卓 APK 构建需要 JDK 17、Android SDK（`ANDROID_HOME`，compileSdk 35、build-tools 35.0.0）和 Gradle 8.11（PATH 中的 `gradle`，或用环境变量 `GRADLE` 指定）。客户端版不依赖 `bundle`；单机版还需要：

- `dist/bundle`：与其他安装包相同的服务端。
- 安卓 Prisma 引擎：Prisma 不提供安卓版本，`build-android-prisma-engines.sh` 按项目安装的 Prisma 版本下载对应提交的 prisma-engines 源码，用 Android NDK（`ANDROID_NDK_HOME`）和 rustup 交叉编译查询引擎与迁移引擎，约需 15–30 分钟。编译按单机版 `minSdk 26` 使用 api 26 工具链，并传入 `-Wl,-z,max-page-size=16384` 让 ELF LOAD 段满足 Android 15+ 的 16KB 页要求；`scripts/package/android-runtime.mjs` 组装运行时时会解析 ELF 并校验所有内置 `.so` 的 LOAD 段对齐，不满足时构建失败。输出目录默认 `dist/android-prisma-engines`，可用 `ANDROID_PRISMA_ENGINES_DIR` 指定。
- `patchelf`（可用 `PATCHELF` 指定路径）和 `zip`。

单机版内置的 Node.js 取自 [Termux](https://termux.dev) 软件源的 `nodejs`（当前 26.x，依赖 libicu 79；`nodejs-lts` 24.22 仍依赖 libicu 78，与软件源已更新的 libicu 79.1 不兼容）及其依赖库（构建时按软件源索引校验 SHA256，可用 `TERMUX_MIRROR` 指定镜像）。安卓只允许执行 `nativeLibraryDir` 中的程序，因此 Node.js、依赖库和引擎都以 `lib*.so` 的形式放进 `jniLibs/arm64-v8a`，由 `scripts/package/android-runtime.mjs` 改名并用 patchelf 改写依赖；服务端打包为 `assets/server.zip`，首次启动时解压。各组件的许可证随 APK 放在 `assets/licenses/`。网页端按需加载的 HEIC/HEIF 转换组件（heic-to 及其包含的 libheif、libde265）的第三方说明与许可证位于 `public/third-party-licenses/heic-to/`，随服务端 `public/` 目录进入 Docker 镜像、npm 包、桌面版、飞牛OS 安装包和单机版的 `server.zip`。

versionCode 由版本号换算（`scripts/package/android-version.mjs`）：预览版 `2026.10.22-3` 为 `2026102203`，正式版 `2026.10.22` 为 `2026102299`，保证升级时递增。

签名密钥通过环境变量传入：`ANDROID_KEYSTORE_FILE`（密钥库路径）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`（缺省与密钥库密码相同）。未提供时使用调试签名，只能用于测试。

- 版本号依次取 `--version`、环境变量 `PACKAGE_VERSION`、`package.json`。
- `bundle` 会构建 Next.js；只改了打包脚本时可加 `--skip-build` 复用已有的 `.next`。
- 产物全部输出到 `dist/`（已加入 `.gitignore`）。打包时会移除 standalone 带入的 `.env`、`config/` 和数据库文件，避免把本机密钥打进安装包。

## 发布

推送 `v*` 标签后，`.github/workflows/packages.yml` 在各平台 Runner 上构建全部安装包并上传到对应的 GitHub Release；也可以在 Actions 页面手动运行，只生成构建产物。安卓 Prisma 引擎按引擎提交缓存，只有升级 Prisma 或修改编译脚本后才需要重新编译。

安卓 APK 必须一直使用同一个密钥签名，否则用户无法覆盖安装升级。需要在仓库 Settings → Secrets and variables → Actions 中配置：

| Secret | 说明 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 密钥库文件的 Base64（`base64 -i release.jks`） |
| `ANDROID_KEYSTORE_PASSWORD` | 密钥库密码 |
| `ANDROID_KEY_ALIAS` | 密钥别名 |
| `ANDROID_KEY_PASSWORD` | 密钥密码，与密钥库密码相同时可不配置 |

推送标签时未配置这些 Secret，安卓构建会失败，Release 也不会上传安装包；手动运行时使用调试签名。密钥库须妥善备份，丢失后已安装的用户只能卸载重装。

飞牛OS 安装包（`.fpk`）使用飞牛开发者证书签名（`fnpack` 1.3.4+），需要在仓库 Settings → Secrets and variables → Actions 中配置：

| Secret | 说明 |
| --- | --- |
| `FNOS_SIGN_KEY_BASE64` | 开发者私钥 `developer.key` 的 Base64（`base64 -i developer.key`） |
| `FNOS_SIGN_CERT_BASE64` | 飞牛签发的开发者证书 `developer.crt` 的 Base64（`base64 -i developer.crt`） |

推送标签时未配置这两个 Secret，飞牛构建会失败，防止发布未签名的 `.fpk`；手动运行时未配置则自动加 `--nosign` 生成仅供调试的未签名包。本地打包也可通过 `--key <路径> --cert <路径>` 或环境变量 `FNOS_SIGN_KEY` / `FNOS_SIGN_CERT` 指定证书。

npm 使用 [Trusted Publishing](https://docs.npmjs.com/trusted-publishers)（OIDC）发布，不需要 `NPM_TOKEN`。npmjs.com 上 `wrong-notebook` 包的 Settings → Trusted Publisher 已登记 GitHub Actions：`margrop/wrong-notebook`、工作流 `packages.yml`；重命名该工作流文件时需同步修改登记。带 `-` 的预发布标签发布到 npm 的 `next` 标签。npm 发布在独立的 Job 中，失败不影响安装包上传到 Release。

正式版（标签不含 `-`）上传到 Release 后，`packages.yml` 中的 `homebrew` Job 会运行 `scripts/package/homebrew-cask.mjs`，按 `SHA256SUMS.txt` 自动更新 [margrop/homebrew-tap](https://github.com/margrop/homebrew-tap) 的 `Casks/wrong-notebook.rb`。需要在 `margrop/homebrew-tap` 添加具备写入权限的 Deploy Key，并将对应私钥存入本仓库 Settings → Secrets and variables → Actions：

| Secret | 说明 |
| --- | --- |
| `HOMEBREW_TAP_DEPLOY_KEY` | 具备 `margrop/homebrew-tap` 读写权限的 SSH Deploy Key 私钥；未配置时仅输出警告并跳过，不影响主发布 |
| `SCOOP_BUCKET_DEPLOY_KEY` | 具备 `margrop/scoop-bucket` 读写权限的 SSH Deploy Key 私钥；由 `scoop` Job 按 `SHA256SUMS.txt` 自动更新 `bucket/wrong-notebook.json` |
| `WINGET_TOKEN` | 具备 `public_repo` 权限的 GitHub PAT；`margrop.WrongNotebook` 首次合入 `microsoft/winget-pkgs` 后，由 `winget` Job 自动提交新版本升级 PR（可用 `scripts/package/winget-manifest.mjs` 生成首次上架清单） |
| `APT_GPG_PRIVATE_KEY_BASE64` | APT 源签名用 GPG 私钥的 Base64，对应公钥位于官网仓库 `apt/wrong-notebook.asc` |
| `PAGES_DEPLOY_KEY` | 具备 `margrop/wrong-notebook-github-pages` 读写权限的 SSH Deploy Key 私钥，由 `apt` Job 自动更新官网仓库 `apt/` 索引 |
| `CNB_TOKEN` | 具备目标 CNB（cnb.cool）仓库 Release 写入权限的 Personal Access Token；与仓库变量 `CNB_REPO`（如 `margrop/wrong-notebook`）同时配置后，正式版由 `cnb` Job 自动同步全量安装包与 `SHA256SUMS.txt` 至 CNB 同名 Release，提供国内 CDN 免登录直链；未配置时仅输出警告并跳过 |
| `BAIDU_PAN_APP_KEY` / `BAIDU_PAN_SECRET_KEY` / `BAIDU_PAN_REFRESH_TOKEN` | 百度网盘开放平台（`xpan`）OAuth 凭据；与仓库变量 `BAIDU_PAN_DIR`（如 `/apps/<应用名>/最新正式版`）同时配置后，正式版由 `baidu-pan` Job 自动上传全量各平台安装包与校验和，并在全部上传成功后清理旧版文件，配合永久分享文件夹链接使用；因百度 `refresh_token` 为一次性轮转，建议同时配置 `BAIDU_PAN_SECRET_WRITE_TOKEN`（仅需本仓库 `Secrets: Read and write` 权限的 Fine-grained PAT）以便每次刷新后自动回写新令牌 |

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `scripts/package/build.mjs` | 构建脚本 |
| `scripts/package/homebrew-cask.mjs` | 根据版本与 `SHA256SUMS.txt` 生成 Homebrew Cask 定义 |
| `scripts/package/scoop-manifest.mjs` | 根据版本与 `SHA256SUMS.txt` 生成 Scoop 清单 |
| `scripts/package/winget-manifest.mjs` | 根据版本与 `SHA256SUMS.txt` 生成 WinGet 多文件 YAML 清单 |
| `scripts/package/apt-repo.mjs` | 根据 `.deb` 安装包生成 Debian/Ubuntu APT 源 `Packages`、`Packages.gz` 与 `Release` |
| `scripts/package/cnb-release.mjs` | 将正式版 Release 附件同步至 CNB（cnb.cool）同名 Tag Release |
| `scripts/package/baidu-pan-upload.mjs` | 将正式版全量各平台安装包分片上传至百度网盘固定分享目录并清理旧版 |
| `packaging/runtime/launcher.js` | 各安装包共用的启动器 |
| `packaging/npm/` | npm 命令行入口与 README |
| `packaging/desktop/` | Electron 桌面壳与 electron-builder 配置 |
| `packaging/fnos/` | 飞牛OS manifest、生命周期脚本、安装向导和图标 |
| `scripts/package/fnos-screenshots.mjs` | 采集飞牛OS 上架所需桌面（1920×1080）、平板（1600×1200）、手机（750×1624）三端截图 |
| `packaging/android/` | 安卓 App Gradle 工程（单机版 / 客户端版 × 手机版 / 平板版） |
| `scripts/package/android-runtime.mjs` | 组装安卓单机版内置的 Node.js、Prisma 引擎和服务端 |
| `scripts/package/build-android-prisma-engines.sh` | 交叉编译安卓 Prisma 引擎 |

## 部署形态标识

各安装包的启动器设置环境变量 `WN_PLATFORM`，用于匿名遥测的 `instance_alive` 事件区分部署形态：Docker 镜像为 `docker`，直接运行 npm 包为 `npm`，桌面版为 `desktop`，飞牛OS 为 `fnos`，群晖 SPK 为 `synology`，威联通 QPKG 为 `qnap`，安卓单机版为 `android`，其他方式缺省为 `other`。该值只取以上枚举，不包含任何实例标识；设置 `TELEMETRY_DISABLED=true` 可关闭全部遥测，见[隐私说明](PRIVACY.md)。
