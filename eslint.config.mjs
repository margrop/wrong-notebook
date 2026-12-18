import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // 允许用解构剔除字段后取剩余部分，如 const { password, ...rest } = user
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true }],
      // 页面中的图片都是 base64 data URL 或本地 blob URL（题目原图、裁剪预览），next/image 无法优化
      "@next/next/no-img-element": "off",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/lib/db-write-queue.ts",
      "src/lib/tags/seed/**",
      "src/__tests__/**",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='$transaction']",
          message:
            "禁止在业务代码中直接调用 prisma.$transaction，请使用 @/lib/db-write-queue 中的 runSerializedTransaction 或 runSerializedBatchTransaction，避免 SQLite 写锁争用。",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
