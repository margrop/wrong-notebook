# Playwright 是什么？

**Playwright** 是微软开源的浏览器自动化测试框架：它用代码驱动真实浏览器（Chromium、Firefox、WebKit）打开页面、点击按钮、填表单、断言页面内容，模拟用户的完整操作流程，因此叫 **端到端（E2E）测试**。

## 与其他测试类型的对比

| 类型 | 本项目工具 | 测什么 |
| --- | --- | --- |
| 单元测试 | Vitest（`src/__tests__/unit`） | 单个函数/模块的逻辑，不碰浏览器和数据库 |
| 集成测试 | Vitest（`src/__tests__/integration`） | 多个模块协作，如 API 路由 + 数据库 |
| **E2E 测试** | **Playwright**（`e2e/`） | 启动真实的 Next.js 服务，在真浏览器里走完整用户流程 |

简单说：Vitest 验证"代码逻辑对不对"，Playwright 验证"用户在浏览器里用起来对不对"。

## 在本项目中的用法

- 测试文件都在 [`e2e/`](../../e2e/) 目录，以 `.spec.ts` 结尾，每个文件对应一块用户可见的功能，例如：
  - [`auth-flow.spec.ts`](../../e2e/auth-flow.spec.ts) — 登录流程
  - [`file-import-docx.spec.ts`](../../e2e/file-import-docx.spec.ts) — Word 导入
  - [`exams.spec.ts`](../../e2e/exams.spec.ts) — 试卷功能
- 运行命令：

  ```bash
  npm run test:e2e      # 实际执行 scripts/run-e2e.mjs：先构建并启动应用，再跑浏览器测试
  npm run test:report   # 打开上次的测试报告（playwright show-report）
  ```

- 因为真实调用 AI 又慢又不稳定，涉及 AI 的用例用 mock 替代，设计见 [`E2E_MOCK_AI_TEST_DESIGN.md`](../E2E_MOCK_AI_TEST_DESIGN.md)。测试前会用 `prisma migrate deploy` 创建全新的测试数据库（此时会执行包括初始迁移在内的全部迁移）。

## 在发布流程中的地位

Playwright 是发布前的最后一道防线：GitHub CI 会运行 E2E 测试，项目约定推送正式版标签前必须确认对应提交的 CI（含 E2E）已通过（见 [AGENTS.md](../../AGENTS.md)）。
