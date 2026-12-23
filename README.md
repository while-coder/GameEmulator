# GameEmulator

GameEmulator 是一款多平台经典游戏模拟器，支持 NES / FC（红白机）、GBA / GB / GBC、SFC / SNES、PS1、PSP 和街机游戏，让你在电脑、手机和平板上重温经典，也可通过 Android TV 版本在电视上游玩。

## 支持的游戏类型

- **NES / FC（红白机）**：重温经典 8 位主机游戏。
- **GBA / GB / GBC**：mGBA 内核，支持单机掌机游戏。
- **SFC / SNES（超级任天堂）**：Snes9x 内核，支持两个标准手柄。
- **街机**：支持 CPS、Neo Geo 等经典街机游戏，体验投币开局与双人同玩。
- **PS1**：PCSX ReARMed WASM 内核，支持 CHD 和 CUE/BIN 光盘镜像。

支持浏览在线游戏库，并提供键盘、手柄、触屏操作及即时存档功能。

普通 Android 版与独立 Android TV 版的 NES / FC、街机、mGBA 和 SFC 使用共用宿主的原生 `.so` 引擎；其他平台使用 WASM。原生即时存档与旧 WASM 存档分开保存，旧档保留但不能直接互读。构建与兼容性说明见 [Android 原生引擎](packages/android-native/README.md)。

## 在线体验

通过 GitHub Pages 提供网页版，无需下载安装，打开浏览器即可体验：

**[点击进入 GameEmulator 在线体验](https://while-coder.github.io/GameEmulator/)**

进入游戏大厅后，可按平台浏览游戏，在「设置」中调整大厅选项及各平台的按键、显示和音频。点击游戏卡片会自动下载并启动，已下载的游戏复用本地缓存。游戏启动时沿用当前窗口状态，可按 F11 切换全屏。按 Esc / 返回键或点击画面右上角的暂停按钮打开菜单，可继续游戏、存读档、重新开始或返回大厅。支持的浏览器还可将网页版添加到主屏幕，方便下次打开。

玩家 1 默认用 W / A / S / D 控制上 / 左 / 下 / 右，J / K 对应 B / A，U / I 对应 Y / X（NES / FC 上是连发 B / A），Q / E 对应 L / R，Enter 开始，空格选择或在街机中投币。PSP 的 J / K / U / I 对应 × / ○ / □ / △，T / F / G / H 控制模拟摇杆。支持双人的模拟器中，玩家 2 默认使用方向键和数字小键盘。

## 支持平台

- **网页版**：适用于电脑、手机和平板浏览器。
- **桌面版**：Windows、macOS、Linux。
- **移动版**：Android、iOS。
- **电视版**：独立 Android TV 应用。

iOS SideStore 统一订阅源：[while-coder Store](https://while-coder.github.io/store/sidestore.json)。iOS Release 成功后，工作流会同步应用版本和 `apps/icon/icon.png` 到 `while-coder/store`，同时保留 Release 中的独立 `apps.json` 源。CI 需要在 `BUILD_SIGNING_JSON` 中配置 `STORE_TOKEN`，并授予该令牌对 `while-coder/store` 的 Contents 读写权限。

桌面版和 Tauri Android 版在启动后自动检查更新，发现新版本时提示下载和安装；检查失败时不打断使用。Android 版也可在首页点击“检查更新”，并按提示授予安装权限。iOS、网页版和独立 Android TV 版不使用此应用内更新流程。

Tauri 应用和 PWA 启动时会展示当前版本的更新内容，内容来自 `CHANGELOG.md` 中对应版本的段落；点击“知道了”后，同一版本不再重复展示。Tauri 应用发现新版本时优先显示更新提示。PWA 在加载新版页面后展示对应版本的内容，离线时也可查看已缓存版本的说明。

游戏卡片默认显示目录提供的封面，目录无封面时显示占位图。App 会将封面缓存到对应平台的 `<平台>-library/covers/` 目录。玩家也可在暂停菜单选「用当前画面作封面」，将截图保存为这款游戏的优先封面。Web/PWA 直接显示在线目录封面。

ROM、存档和游戏目录按平台存储，库名为 `nes-library`、`arcade-library`、`gba-library`、`sfc-library`、`ps1-library`、`psp-library`。Web/PWA 使用各库的 IndexedDB 对象仓库，App 和 Android TV 使用应用数据目录下的同名子目录。每个库使用 `roms` 保存 ROM 及依赖、`saver` 保存即时存档与游戏内存档、`catalog` 缓存游戏目录 JSON。旧版缓存和存档不迁移。

游戏目录的 `download_url` 可保存相对于 `rom_url_base` 的路径（例如 `2020bb.zip`），游戏和依赖文件在读取目录时统一解析为完整地址；旧的完整 URL 仍然兼容。未指定 `rom_url_base` 时，相对路径按 `catalog.json` 所在目录解析。

街机在线游戏库使用 [统一街机目录](https://raw.githubusercontent.com/while-coder/arcade-roms-unified/main/catalog.json)。原 CPS 和 Neo Geo 游戏沿用各自的 ROM 地址，PGM 和新增街机游戏从统一资源仓库下载。

NES / FC 与街机（含 Neo Geo）使用一致的存档方式：暂停菜单「保存进度」或存档页「新建存档」会新增普通存档，可保留多份、重命名和单独删除；Ctrl+S / F8 覆盖本游戏、当前内核的快速存档，F9 仅读取快速存档。旧街机存档按快速存档保留，原生与 WASM 存档仍分别保存并校验兼容性。

游戏库分为「在线游戏库」「我的游戏」「收藏」三个分类；「我的游戏」收纳玩过或已下载的游戏，同一游戏只显示一次。支持搜索、类型筛选和排序，搜索筛选栏在手机横竖屏下均保持一行。右键、触屏长按或遥控器菜单键可打开游戏操作菜单，支持开始游戏、单独下载、收藏或取消收藏、移除下载缓存。收藏与游玩记录保存在全局 IndexedDB 库 `game-emulator-profile` 的 `favorites` 和 `playHistory` 中，以平台和游戏键联合标识。删除下载缓存后仍保留。

名称排序将中文名转成无声调拼音，与英文名混排，数字按自然顺序排列（例如 2 在 10 前）。搜索支持中文、英文、拼音全拼、首字母和混输，例如「超级玛丽」可以通过 `chaoji`、`cjm`、`chaojml` 搜到；厂商、类型和标签也支持拼音搜索。

点击尚未下载的游戏时，大厅显示下载进度，完成后自动启动。选择「后台下载」会关闭加载界面，继续下载，完成后不会自动启动。点击「取消」、按 Esc 或遥控器返回键会取消下载。已完成校验并保存的文件会保留。

搜索框旁的刷新按钮会重新获取目录并同步下载状态，刷新期间保留当前列表与筛选。请求超时、离线或部分目录更新失败时显示简短说明与重试按钮。街机目录回退到缓存时会明确提示，不会误报更新成功；首次加载失败时也不会同时显示「暂无游戏」。

「在线游戏库」和「收藏」初次使用「默认排序」（游戏源中的目录顺序），「我的游戏」初次按「最近游玩」排序，未玩过的已下载游戏排在其后。NES 和街机的各分类分别将排序选择保存到本地，刷新或下次打开时恢复；搜索、类型筛选、页码和滚动位置在切换分类时保留。卡片显示累计游玩时长，仅成功启动后记录历史，单独下载也会加入「我的游戏」，但不产生游玩记录；暂停、设置和后台时间不计入游玩时长。返回游戏库、切换游戏或退出时保存，游玩中每 15 秒更新一次；排序菜单也可切换回「默认排序」。

## 自动存档与继续游戏

默认每游玩 5 分钟及通过暂停菜单返回大厅时自动保存。可在大厅「设置 → 游戏管理 → 自动存档」选择 5、10、15 分钟、仅退出时或关闭。每款游戏按内核版本保留最近 3 份自动档，与手动和快速存档分开。强制关闭应用或刷新页面时无法保证保存。

「我的游戏」顶部显示最近可继续的本地游戏。每款有兼容自动档的游戏都会在卡片上显示「继续游戏」，直接点击或按确定即可恢复该游戏最新的自动档。长按或右键可选择「从头开始」，也可通过「查看存档」读取其他进度。

## 下载与存储管理

- 在游戏卡片菜单选择「下载游戏」即可加入队列，进入大厅「设置 → 游戏管理 → 下载管理中心」可查看和管理任务。有未完成任务时，大厅顶部显示下载图标和任务数，点击可直接打开下载管理中心。队列按顺序执行，支持暂停、继续、取消和失败重试。单独选择「下载游戏」时留在当前列表，不打开管理页面，也不会自动启动。
- 在大厅浏览时下载继续。若打开播放器会卸载大厅页面，未完成任务在返回时重新排队。在同一大厅页面内，GBA、SFC 和 PS1 下载源提供可读取的强 ETag 和匹配的字节范围时，可接续当前文件，其他情况从头下载。
- 「设置 → 游戏管理 → 存储空间管理」按平台估算游戏文件和存档占用，不含目录、封面及应用自身。可按大小或游玩日期排序，勾选缓存并核对预计清理量后确认。批量清理保留导入文件、共享依赖、来源不明的旧街机包、存档、收藏和游玩记录。

## mGBA 与 SFC

在模拟器选择页进入「GBA / GB / GBC」或「SFC / SNES」，通过「设置 → 常规 → 导入游戏」导入本地 ROM。mGBA 接受 `.gba`、`.gb`、`.gbc`；SFC 接受 `.sfc`、`.smc`。ZIP 等压缩包需先解压；单个文件最多 64 MB。导入后的 ROM 保存在本机「我的游戏」，无需重复选择。mGBA 当前只提供单机游玩。

两个新入口共用 `packages/console` 播放器，游戏库和设置沿用 NES／街机的组件、样式与布局。「按键与手柄」集中管理触屏布局、快捷键和按键映射。「常规」提供画面、音频、游戏导入和内核信息。支持拼音搜索、分类、收藏、排序、下载缓存、游玩时长、暂停、全屏、键盘改键、标准手柄和可编辑触屏布局。GBA / GB / GBC 与 SFC 分别保存设置与数据，GB / GBC 自动使用 10:9 显示比例。Android TV 的自动触屏模式保持隐藏。

GBA / GB / GBC 与 SFC 分别固定使用 `while-coder/gba-roms`、`while-coder/sfc-roms` 仓库的 `main/catalog.json`，进入后自动加载在线游戏库，刷新按钮重新获取目录并同步下载状态。设置界面不提供游戏源地址配置。目录格式与现有 NES 目录一致，可选 `file_name` 用于下载地址没有 ROM 扩展名的情况：

```json
{
  "rom_url_base": "https://example.com/gba/",
  "games": [
    {
      "name": "My Homebrew",
      "download_url": "homebrew.gba",
      "file_name": "homebrew.gba",
      "file_size": 32768,
      "sha256": "<ROM 文件的 64 位 SHA-256>"
    }
  ]
}
```

还可提供 `genre`、`publisher`、`tags`、`screenshot_url`。目录按 SHA-256 去重，下载时校验大小和哈希；失败时保留已有缓存。内核已随应用打包，PWA 在成功安装缓存后支持离线启动已下载游戏。

Esc / 返回键暂停，F11 全屏，Ctrl+S / F8 覆盖快速存档，F9 读取快速存档。手柄可同时按 L3 + R3 暂停。暂停菜单「保存进度」新增普通存档，存档页支持重命名和删除。游戏内存档定期、暂停和正常退出时保存；即时存档按平台、ROM 与内核构建隔离，Android 原生和 WASM 不互读。

内核来源、校验值和许可证见 [WASM 核心说明](packages/console/src/assets/CORES.md) 和 [Android 原生源码说明](packages/android-native/android/src/main/cpp/vendor/README.md)。

### PSP

PSP 使用 PPSSPP Web 的多线程 WASM 核心。在「设置 → 常规 → 导入游戏」添加本地 ISO、CSO、CHD、PBP 或 ELF。游戏库、暂停菜单、存档和设置沿用掌机播放器，触屏布局额外提供可独立移动的模拟摇杆。浏览环境需要支持 WebGL 和跨源隔离。镜像载入内存，可运行的文件大小取决于设备。构建来源见 [PPSSPP Web 核心说明](packages/console/src/assets/psp/README.md)。

### PS1

大厅的「PS1」标签页从 PS1 ROM 仓库加载游戏目录。点击卡片即可下载并启动，也可以长按或右键选择「下载游戏」。导入本地镜像时，到「设置 → PS1 → 常规 → 导入游戏」，选择一个 CHD，或同时选择 CUE 和它引用的所有 BIN。

默认使用 [ps1-roms 仓库的目录](https://github.com/while-coder/ps1-roms/blob/main/catalog.json)。如需换成自托管目录，在构建时设置 `VITE_PS1_CATALOG_URL`，把目录及镜像部署到允许应用跨域下载的服务器。可用 `rom_url_base` 指定文件的基础目录，省略时相对 `catalog.json` 解析。

- `games` 和 `size_only_games` 的条目都包含 `name`、`file_name`、`download_url` 和 `file_size`（字节）。`sha256` 可省略，已有值继续用于维持游戏和存档标识。把无哈希的条目放在 `size_only_games` 中，可以让旧版客户端继续读取 `games`。单文件 CHD 的 `dependencies` 可以为空。
- CUE 条目的 `dependencies` 列出所需的 BIN 文件名，`dependency_files` 提供各文件的下载地址和大小。BIN 文件名须与 CUE 中的 `FILE` 声明一致。
- 可用 `kind: "bios"` 标记目录中的 BIOS 依赖。默认目录使用核心提供的 HLE BIOS。PS1 下载按文件大小校验，镜像及依赖齐全后才写入缓存。
