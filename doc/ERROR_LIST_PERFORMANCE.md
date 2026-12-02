# 错题列表千级数据性能

对应 issue #64：在 1000～5000 道错题规模下，保持列表、计数与常用筛选的稳定延迟。

## 索引

`ErrorItem` 在原有 `(userId, createdAt)` 与 `subjectId` 之外，增加三个筛选 + 排序的联合索引：

- `(userId, subjectId, createdAt)`：错题本筛选；
- `(userId, paperLevel, createdAt)`：卷别筛选；
- `(userId, questionType, createdAt)`：题型筛选。

`KnowledgeTag` 增加 `name` 索引，按知识点名筛选错题时不必全表扫描标签。

年级学期仍用 `contains` 匹配别名（如「初一」「7年级」），LIKE 无法走索引；知识点筛选经标签关联表，已有关系索引。

## 基准方法

```bash
node scripts/bench-error-list.mjs --rounds 20 --counts 1000,5000
```

脚本在系统临时目录按当前 schema 建库，写入 1k/5k 合成错题，执行与 `/api/error-items/list` 相同的「count + 分页查询」，输出 p50/p75/p95 与 `EXPLAIN QUERY PLAN`。临时库结束后删除。

## 结果（本机 2026-12-02，20 轮，单位 ms）

| 场景 | 1k p75 | 5k p75 |
|---|---:|---:|
| 默认列表（第 1 页） | 0.32 | 0.39 |
| 按错题本 | 0.28 | 0.38 |
| 按卷别 | 0.25 | 0.28 |
| 按单题型 | 0.24 | 0.27 |
| 按多题型 | 0.28 | 0.32 |
| 关键字搜索（LIKE 四个字段） | 0.75 | 1.92 |

默认列表与筛选的 p75 在 5 倍数据下只增长约 0.1～0.15 ms，不随题量线性恶化；搜索仍随题量近似线性增长。

`EXPLAIN QUERY PLAN` 确认默认、错题本、卷别、单题型分别命中对应索引；多题型 `IN` 由规划器选择 `(userId, createdAt)`，仍在索引内完成过滤与排序。

## 搜索方案评估

当前关键字搜索用 SQLite `LIKE '%词%'`，无法利用普通索引；5k 题约 1.9 ms（p75），在现有规模可接受。若题量达到万级且搜索成为主要操作，再引入 FTS5 虚表与触发器同步题干、解析、作答、错因，并把标签名搜索并入；现阶段不引入 FTS，避免额外的迁移与双写维护。
