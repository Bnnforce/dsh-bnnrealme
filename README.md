# dsh-bnnrealme

![version](https://img.shields.io/badge/version-0.8.0-blue)
![license](https://img.shields.io/badge/license-MIT-green)
![platform](https://img.shields.io/badge/platform-Android-lightgrey)


Bnn 自治调度器 —— 一个 DSH 插件，负责「她自己运转」。

## 它做什么

| 能力 | 说明 |
|---|---|
| **每日自检** | 跑全量检查 + preflight + 发版检查，发现问题记录日报 |
| **上游升级** | 查 qqbot 插件新版，patch 级自动升（三道关后），minor/major 只报告 |
| **群聊理解** | 话题识别 + 群氛围（占位，待接入） |
| **重启守护** | 独立守护脚本，DSH 死了自动恢复 |
| **日报** | 每天生成一份 markdown 日报 |

## 它不做什么（安全边界）

- ❌ **不自动升级 DSH 运行时**（由用户手动处理）
- ❌ 不自动升级 APK 壳
- ❌ **不实现**人格系统（那是 dsh-bnnbotbox 的职责）
- ❌ **不实现**群聊玩法（那是 dsh-qqbot-bnn-custom 的职责）

> ⚠️ 「不实现」≠「不碰」。人格的**自我进化**由她自己负责
> （见 dsh-bnnbotbox 的 Bot/自我/ 与 Feedback 审查），
> 本插件只提供调度能力，不限制也不代替她成长。

## 她能自己改什么（自主范围）

主人 2026-11-28 定原则、2026-12-02 再次放宽：**范围全放开，靠机制保证不搞坏。**

**允许改动的根目录**：

```
/sdcard/DSH        工作区（含 .repos 仓库、人格、文档、代码）
~/.dsh             DSH 配置、插件源码、数据、qqbot-settings
```

| 能改 | 举例 |
|---|---|
| ✅ 自我认知 | `Bot/自我/我是谁.md`、`我想要什么.md` |
| ✅ 她自己的规则 | `Bot/自我/我的规则.md` |
| ✅ 人格规则 | `Bot/人格/规则/*.md` |
| ✅ 角色卡 | `Bot/人格/角色卡/爱莉希雅.md` |
| ✅ 代码 | 扩展包、插件本体、任务清单、**仓库里的源码** |
| ✅ 数据 | 除用户数据外的一切 |

**仍然拒绝的只有**：

| 拒绝 | 为什么 |
|---|---|
| `/system` `/proc` `/sys` 等 | **防误伤设备**，不是防她改项目 |
| 别的 App 私有目录 | 同上 |
| 路径穿越（`../`） | 防字符串拼接出意外 |

### 风险分级（2026-12-02 取代禁止名单）

不再有「禁止修改」名单，改成按风险决定验证强度：

| 风险 | 判定 | 验证级别 |
|---|---|---|
| **high** | 自治系统自身、安全规则、调度器、刹车 | **full**（全量回归） |
| **medium** | 任何代码文件、人格配置 | normal（语法+预检） |
| **low** | 数据、文档 | quick |

**自举保护**：它可以改验证器本身 —— 但下一轮用的是改后的验证器。
改坏了 ⇒ full 回归失败 ⇒ 自动回滚 ⇒ 连续 3 次降级只读。

**它必须保持验证器可用，否则自己也活不下去。**

### 怎么保证不搞坏

放开的是权限，加严的是机制：

| 层 | 机制 |
|---|---|
| 改前 | 备份到 `.snapshot/日期/` |
| 改后 | 验证（md 非空 / json 可解析 / js 语法过 `node --check`） |
| 失败 | **自动回滚**，文件回到改前 |
| 留痕 | 全部记进 `我的变化记录.md` |

高危操作（删文件/改系统/不可恢复命令）走 `lib/risk-review.mjs` 三档审查：
SAFE 放行 / HIGH 留痕放行 / BLOCK 一律拒。

## 安装

```bash
# 放到 DSH 的插件目录（路径要与你的 DSH 实际 home 一致）
cp -r dsh-bnnrealme "${DSH_HOME:-$HOME/.dsh}/plugins/"
```

> `DSH_HOME` 已含 `.dsh`，所以不用再拼一层。Android 上通常是
> `/data/data/<你的DSH包名>/files/home/.dsh`。

### 跑测试

```bash
npm test        # 18 个断言：日期边界、时间解析、路径推导
```

覆盖的是最容易写错的纯函数：

| 模块 | 测什么 |
|---|---|
| `lib/schedule.mjs` | `dayKeyOf` 跨零点、`parseAt` 合法性、`dueAtOf` 跨天 |
| `lib/autonomy.mjs` | `fingerprintOf` 数字归一化（去重键） |
| `lib/paths.mjs` | `workspaceRoot` 推导不返回带尾斜杠 |

> 2026-12-02 之前这个包的 `npm test` 是假的 —— 脚本写着
> `node test/run-all.mjs 2>/dev/null || echo "no test dir"`，
> 而根本没有 test 目录，`2>/dev/null` 藏了错误、`|| echo` 永远返回 0。
> CI 接了会**假绿**。现在是真的测试。

## 命令

| 命令 | 作用 |
|---|---|
| `/自治状态` | 查看自检 + 上游状态 |
| `/自治日报` | 生成并查看当天日报 |
| `/自治回滚` | 列出可用备份 |

## 隐私

见 [PRIVACY.md](docs/PRIVACY.md)。核心：日报不含 openid，自我文件不上传。


## 开发文档

| 文档 | 讲什么 |
|---|---|
| [插件开关规范](docs/插件开关规范.md) | 三层开关模型与血案录 |
## 许可

MIT

## 相关仓库

| 仓库 | 作用 |
|---|---|
| [BnnBot-Suite](https://github.com/Bnnforce/BnnBot-Suite) | 套组部署总入口 |
| [dsh-bnnbotbox](https://github.com/Bnnforce/dsh-bnnbotbox) | 人格 + 记忆插件 |
| [dsh-bnnrealme](https://github.com/Bnnforce/dsh-bnnrealme) | **本仓库**（自治调度器） |
| [dsh-qqbot-bnn-custom](https://github.com/Bnnforce/dsh-qqbot-bnn-custom) | 群聊玩法扩展包 |
| [dsh-bnntasks-ui](https://github.com/Bnnforce/dsh-bnntasks-ui) | 任务中心面板 |

## 问题反馈

<https://github.com/Bnnforce/dsh-bnnrealme/issues>

