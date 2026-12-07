# 游戏金手指预设

每个已配置的游戏版本对应平台目录中的一个 JSON 文件。`roms` 存放可共用这一组代码的完整 ROM SHA-256。同名游戏的地区版、修订版和改版可以用独立配置。

- `title` 便于在仓库中查找配置。
- `presets` 是暂停菜单中的选项组。组内只能选择一个选项。空 `id` 和空 `codes` 表示默认或关闭。
- `hint` 可说明代码的生效时机。每条代码单独写进 `codes`，数组顺序就是应用顺序。
- 保留已发布的选项组 `id` 和选项 `id`，已有设置会用这两个字段恢复。

[魂斗罗 1](nes/contra-usa.json)展示多选项配置。[超级玛丽](nes/super-mario-bros-europe.json)展示起始生命数与独立开关。

## 从 Libretro 补充预设

使用 [Libretro 数据库](https://github.com/libretro/libretro-database/tree/493bd57d76085920649f3e2e07fb14c766fc638b) 的 `.cht` 和 No-Intro 数据核对游戏版本。生成器逐个校验本地 ROM 的 SHA-256、目录记录及 No-Intro 的版本资料，筛选效果明确并符合项目核心格式的条目。生成的配置保留原始文件路径和修订号。

生成器接受本地 Libretro 检出和含 `nes.json`、`gba.json`、`sfc.json` 的目录。`--dry-run` 只打印统计。正常运行时只添加尚无配置的 ROM。

```sh
python3 scripts/generate-cheat-presets.py /path/to/libretro-database /path/to/catalogs --dry-run
```

含 `libretroRevision` 的 JSON 为 Libretro 数据库贡献者提供的代码所衍生，经过筛选、标签翻译和格式转换，按 [CC BY-SA 4.0](LIBRETRO-LICENSE.txt) 分发。
