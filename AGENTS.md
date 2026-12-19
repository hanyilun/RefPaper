# 和本地 Moodboard 协作

命令入口是本目录的 `moodboard.mjs`，在 Windows 和 PowerShell 中用 UTF-8 读写。命令会连接或启动这份项目的本地画板。

一份项目可保存多张画板。在左上角「切换画板」中打开存档，或切回已有画板的浏览器标签页后，`board`、`selected` 和写入命令会跟随该画板。切换画板后重新确认选中项，卡片和参考组 ID 的作用范围是各自的画板。

- 用户说「这张图」并指向画板当前选中项时，运行 `node moodboard.mjs selected`。选中卡片的 `originalPath` 是原始图片路径，讨论具体画面时用图像查看工具打开它。用户指向对话中已确定的卡片时，可沿用它的稳定 `id`。
- `node moodboard.mjs board` 输出整板 JSON，包括资料库、参考组、图片卡片、选中项和全局要求。参考组存在 `pools` 数组中，`parentId` 指向上级组。卡片的 `poolId` 指向直属参考组，`assetId` 标识共用原图，卡片 `id` 标识这一次引用。相同原图在不同组可以有不同用法。
- 读整板时先看 `settings.goal`、`settings.direction` 和 `settings.constraints`，它们分别是创作目标、整体方向和全局约束。旧存档缺少 `direction` 时视为空白。
- `assets` 包含资料库收藏和仍被卡片引用的原图。列出「我的图片」时按 `asset.inLibrary !== false` 筛选；读取卡片和生成简报时按 `assetId` 查完整列表。
- 用户要求记到板上时，用 `node moodboard.mjs note <卡片ID> "要记的内容"` 追加。在回复前检查返回对象的 `id` 和备注。用户明确用于生成时，在正文前加 `--adopted`。
- 用户要为一组图记录共同思路时，用 `node moodboard.mjs group-note <参考组ID> "组说明"`，只选中一个组时也可用 `group-note selected`。需要点名某几张图时，在正文前加 `--cards "卡片ID1,卡片ID2"`，可以引用单张图片或跨组引用。按讨论顺序填写卡片 ID。仅在用户明确用于生成时加 `--adopted`。回复前核对返回的 `annotation.poolId`、`cardIds`、`text` 和 `adopted`。
- 用户只指定若干张图时，先用 `node moodboard.mjs selected` 核对多选，再用 `node moodboard.mjs annotate selected "这些图之间的联系"`，或用 `node moodboard.mjs annotate "卡片ID1,卡片ID2" "组说明"`。这两个命令都需要至少两张不同的卡片，自动写入最近的共同参考组。若没有共同祖先，写入第一张图所在组。
- 整板 `annotations` 保存组说明。每条说明的 `poolId` 指向所属组，`cardIds` 只列明确引用的卡片。`selected` 顶层的 `annotations` 列出所选组的说明和引用任一选中卡片的说明，缺省为空。删除卡片会移除相应的引用，保留组说明。删除参考组时，如有引用幸存卡片的说明，会归入这些卡片的共同组或首张卡片所在组。
- 用 `node moodboard.mjs labels` 读取参考组和图片卡片共用的预设标签说明，或用 `node moodboard.mjs labels "空间逻辑"` 查询单项。查询可离线运行，JSON 的 `question` 字段是模型执行的读图指引。
- 用 `node moodboard.mjs group-name <参考组ID> "组名"` 设置组的 `title`。当前组取舍在 `pool.referenceTags.decisions`，卡片取舍在 `card.decisions`。针对每一维度，先取卡片自己的明确选择，再沿 `poolId`、`parentId` 向上找最近的明确选择。旧组顶层的 `tags`、`sourceTag`、`customAspects`、`decisions` 只作历史记录。
- `node moodboard.mjs tag <卡片ID> "读图线索"` 将一条待讨论的观察加入这张图的备注区。
- 用户明确想借用或避开某个方面时，用 `node moodboard.mjs decision <卡片或参考组ID> <take|avoid|clear> "维度" ["具体说明"]` 写到用户指向的对象。清除本地取舍后，该维度重新沿用所属分支的选择。

上述示例中的 `<卡片ID>` 请换成实际 ID。选中了参考组时，`selected` 会返回 `kind: "pool"`。尚未选择任何对象时会返回 `selection: null`。
框选多个对象时，`selected` 返回 `kind: "multiple"` 和每个选中对象的详情。选中多张图片时，`tag selected` 给这些图片批量添加读图线索。对某一张图追加备注时使用那张卡片的 ID。

## 画板词库与创作语境

- `node moodboard.mjs labels --categories` 列出分类，`node moodboard.mjs labels --contexts` 列出创作语境与推荐词。两者的 `aspects` 对应 `labels` 返回的 `key`，单项查询使用显示名称 `name`。预设「角色设计」「特效表现」的原始键是「角色」「特效」，遇到旧版同名自定义词时可在 `decision` 中使用原始键来指定预设。
- `board.vocabulary.contexts` 记录当前画板的创作语境。可用 `node moodboard.mjs labels "视觉层级" --context "数字产品"` 读取通用指引 `question`、语境指引 `contextInstruction` 和适用时的专项提示 `contextHint`。
- `board.vocabulary.favorites` 和 `custom` 分别保存常用标签和画板自定义词。未配置词库时按默认常用词显示。推荐词和常用词只影响选词，解读时仍以组和卡片明确标注的取舍为准。已移出常用的取舍仍然有效。
