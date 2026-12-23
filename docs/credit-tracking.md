# 未用 Credit 跟踪与提醒（Card credits）

2026-12-23 新增。这里的 credit 指信用卡附带的 statement credit，按月、季度、半年、年或 card year 重置，过期不补。

## 行为

- 每个银行面板和银行入口页都有 **Card credits** 按钮，打开同一个列表：还剩多少、哪张卡、哪天到期。分 Use soon / Later / New period · check again / Used this period 四组。
- 快到期且没用完时，面板表头下面出现一行提醒，例如 "$115 in credits ends Dec 31 · 8 days left"。面板最小化时也在。点它打开列表，点 × 当天不再显示，第二天恢复。
- 提醒窗口是周期长度的三分之一，最多 30 天：月度约 10 天，季度及更长 30 天。
- 提醒只用本地保存的数据和今天的日期计算，在面板挂载时和列表有变化时画一次。没有定时器，也不发请求。
- **Calendar reminders** 下载 `card-credit-reminders.ics`，导入日历后在每个截止日前一周提醒。规则的周期会一直重复，所以只需导入一次；文字不写剩余金额，因为下个周期的余额现在不知道。没打开银行页面时，只有日历能提醒到。文件里有 credit 名称和卡片显示名，导入在线日历等于把它们交给那个日历服务。

### Amex：点击读取

- 在 Amex 页面点 **Check Amex credits**，对每张已选的主卡发一个只读请求，和扫描共用标签锁、串行间隔、429 冷却和 Stop。其他银行页面上这个位置是打开 Amex 的链接。
- 附属卡不查：它们和主卡共用 credit，会重复计算。判断依据是账户数据里的 `relationship`（`BASIC` / `SUPP`），没有这个字段时看它是否嵌在 `supplementary_accounts` 下面。旧版保存的卡片没有这个信息，第一次检查会先读页面数据，读不到才发一次账户列表请求。
- 任何错误都结束本轮，不自动重试，已读完的卡照常保存。金额、日期或类型读不懂的条目不猜，只计数并提示去 Amex 核对。
- 周期已过的旧数据不计入余额，也不当成未使用，归到 New period · check again。Amex 的面板会提示重新检查，其他银行的面板不提示。
- **Mark used** 用于已经花了但 Amex 还没入账的情况。标记只对当前周期有效，可以 Undo。

### 其他银行：手动添加

没有找到 Chase、Citi 等银行可核实的 credit 接口，所以手动输入：卡片、名称、每期金额、本期已用、重置周期。card year 需要填续卡日期。保存的是规则，当前周期由今天的日期推算，到期自动进入下一期。

## 存储

| 键 | 内容 |
| --- | --- |
| `issuer:amex-offer-lite:card_offer_hub_amex_saved_credits_v1` | schema 1：每张卡的名称、检查时间、credit 列表和读不懂的数量。取消选择的卡在下次检查时移除 |
| `hub:manual-credits` | schema 1：手动添加的 credit 规则 |
| `hub:credit-reminders` | schema 1：本期已用标记（带周期结束日）和隐藏提醒的日期 |

Amex 卡片快照（schema 2）多了可选字段 `supplementary`，旧存档没有时读作未知，版本不变。未知或损坏的数据不覆盖，在列表里报错；保存失败同样显示。卡片 token 只留在 Amex 的快照里，列表、提醒和日历文件都拿不到。

## 代码位置

- `issuers/amex/amex-offer-lite/src/`：`api/credits.js`（请求与解析）、`workflows/credits.js`（一轮检查）、`core/saved-credits.js`（写快照）、`snapshots/saved-credits.js`（只读读取器，由清单的 `savedCreditsSource` 指定）。
- `bundles/all/src/credits/`：周期计算、手动 credit、标记、合并列表、日历文件、弹窗和提醒条。
- 银行通过 `registerIssuerAction('checkCredits', { blockedReason, start, stop })` 把点击动作交给弹窗，入口在 `bundles/all/src/dispatch.js`。

以后要接另一家银行：清单加 `savedCreditsSource`，定义无副作用的 `readIssuerSavedCredits(bank, readValue)`，再注册 `checkCredits`。

## Amex 接口依据

`POST https://functions.americanexpress.com/ReadBestLoyaltyBenefitsTrackers.v1`，请求体 `[{ "accountToken": "…", "locale": "en-US", "limit": "ALL" }]`。

来源是四个公开 GitHub 项目，写法一致；**本仓库没有自己的抓包**，2026-09-10 的 HAR 里没有这个请求。其中两个项目发 `Accept: */*`，一个注明用 `application/json` 可能返回空。它们都不发 Offers 接口用的 `ce-source` 和 `one-data-correlation-id`，所以这里也不发：多余的头可能让 CORS preflight 失败，看起来和限流一样。

只保留 `category` 为 `usage`、单位为 `MONETARY` 的条目。`spend`（消费达标解锁）、`access` 和按次数计的权益不是会过期的钱，直接忽略。

## 离线验证

- `tests/amex/card-credits.test.cjs`：解析、附属卡判断、每张主卡一个串行请求、错误即停不重试、Stop、未知存档不覆盖、保存失败可见。
- `tests/build/card-credits.test.cjs`：周期与闰年、提醒窗口、标记跨周期失效、损坏数据、提醒文字、日历规则与折行。
- `tests/build/browser-card-credits.cjs`：Chromium 走完手动添加、提醒条、当天隐藏、日历下载、Amex 检查、跨年后的新周期，以及没有点击就没有请求。

以上都是合成数据，不代表 Amex 网站的当前行为已经验证。

## 待现场验证

1. 点一次 **Check Amex credits**，确认请求返回 200 且条目、余额和 Amex 权益页一致。
2. 需要先登记（enroll）的 credit 在未登记时是否出现在返回里。
3. 附属卡是否都被正确跳过；如果某张主卡没有出现在 "Checked N cards" 里，记下它的类型。
4. `card-credit-reminders.ics` 导入你用的日历后，是否按月/季度重复；再次导入是更新还是重复。
