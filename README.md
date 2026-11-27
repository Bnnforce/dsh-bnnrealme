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
- ❌ 不碰人格（那是 dsh-bnnbotbox 的事）
- ❌ 不碰群聊玩法（那是 dsh-qqbot-bnn-custom 的事）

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

## 许可

MIT
