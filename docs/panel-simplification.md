# 面板精简

2026-12-23。只改界面，不改扫描、添加、限速和成功判定。前一轮见[面板 UI/UX 重设计](ui-redesign.md)。

目标：再次打开面板时，第一屏就是操作按钮和优惠列表。

| 位置 | 之前 | 现在 |
| --- | --- | --- |
| 选卡（Amex、Citi、Chase） | 卡片列表始终展开 | 收成一行 "3 of 5 cards selected"。有已保存的选择时默认收起，一张都没选时强制展开；之后保持用户的状态 |
| 最低总额 / 最低比例 / 排序 | 三个下拉框始终占一行 | 收进 **Filter & sort**，标题直接写出生效的条件 |
| 原因说明 | 和任务状态一样的提示块 | 普通灰字，只剩一个状态块 |
| 数量行 | tab 计数下面再写一遍 | 去掉。Amex 只在有卡没扫完整时显示 "2 of 5 cards fully scanned — counts so far." |
| Amex 卡片行 | 统计、状态、上次扫描各一行 | 一行统计；扫描完整不再写 Complete；上次扫描时间放进悬停提示 |
| Amex 检测按钮 | 检测后仍占位但禁用 | 检测后只留 **Refresh cards** |
| Amex 优惠 | 每条约七行 | 金额和到期同一行；"Goes to …" / "Already on …" 只写卡名；每张卡的状态收进 "Eligible on N cards · …" |
| 页脚 | Automatic request speed 和 Activity 两个折叠区 | 合并成 **Speed & logs** |
| Open 银行 offers | 始终显示 | 已经在 Offers 页面时隐藏 |

存储错误、限流、未确认和扫描不完整的提示都保留，没有收进折叠区。

共享代码：`shared/ui/scope-summary.js`（选卡摘要）、`shared/ui/offer-view-controls.js`（Filter & sort）、`shared/ui/pacing-details.js`（Speed & logs）。模板视图用 `foldsScope` 声明是否折叠选卡；账户型银行没有卡片列表，不折叠。

## 待现场验证

- 真实页面的宽度和字体下，折叠标题、提醒条是否会被截断。
