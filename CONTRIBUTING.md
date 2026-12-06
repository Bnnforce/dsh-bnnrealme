# 贡献指南

欢迎贡献。提交 PR 前请：

1. 跑 `node --check` 验证语法
2. 跑测试 `node /sdcard/DSH/Bot/维护/04-测试/mock-r9-realme.mjs`
3. 保持「失败关闭」原则：任何异常不影响主链
4. 路径不硬编码，走 `lib/paths.mjs`

## 安全红线

- 绝不自动升级 DSH 运行时
- 绝不删除用户数据
- 日报不含 openid
