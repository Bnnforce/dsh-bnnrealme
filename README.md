# dsh-bnnrealme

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

主人 2026-11-28 定的原则：**范围全放开，靠机制保证不搞坏。**

| 能改 | 举例 |
|---|---|
| ✅ 自我认知 | `Bot/自我/我是谁.md`、`我想要什么.md` |
| ✅ 她自己的规则 | `Bot/自我/我的规则.md` |
| ✅ 人格规则 | `Bot/人格/规则/*.md` |
| ✅ 角色卡 | `Bot/人格/角色卡/爱莉希雅.md` |
| ✅ 代码 | 扩展包、插件本体、任务清单 |
| ✅ 数据 | 除用户数据外的一切 |

**唯一硬边界**：路径穿越（`../`）—— 这不是防她，是防字符串拼接出意外。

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
# 放到 DSH 的插件目录
cp -r dsh-bnnrealme /data/data/com.dsharnessmobile.shell/files/home/.dsh/plugins/
```

## 命令

| 命令 | 作用 |
|---|---|
| `/自治状态` | 查看自检 + 上游状态 |
| `/自治日报` | 生成并查看当天日报 |
| `/自治回滚` | 列出可用备份 |

## 隐私

见 [PRIVACY.md](docs/PRIVACY.md)。核心：日报不含 openid，自我文件不上传。


## 相关仓库

| 仓库 | 作用 |
|---|---|
| [BnnBot-Suite](https://github.com/Bnnforce/BnnBot-Suite) | 套组部署总入口 |
| [dsh-bnnbotbox](https://github.com/Bnnforce/dsh-bnnbotbox) | 人格 + 记忆插件 |
| [dsh-bnnrealme](https://github.com/Bnnforce/dsh-bnnrealme) **← 本仓库** | 自治调度器 |
| [dsh-qqbot-bnn-custom](https://github.com/Bnnforce/dsh-qqbot-bnn-custom) | 群聊玩法扩展包 |
| [dsh-bnntasks-ui](https://github.com/Bnnforce/dsh-bnntasks-ui) | 任务中心面板 |

## 开发文档

| 文档 |
|---|
| [插件开关规范](docs/插件开关规范.md) |
## 许可

MIT

## 问题反馈

发现 bug 或有建议，请提 Issue：

<https://github.com/Bnnforce/dsh-bnnrealme/issues>
