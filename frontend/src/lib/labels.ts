export const columnLabels: Record<string, string> = {
  order_no: "订单号",
  warehouse_code: "仓库编码",
  warehouse_name: "仓库名称",
  sku: "商品编码",
  product_name: "商品名称",
  unit: "计量单位",
  demand_qty: "需求量",
  book_qty: "账面库存",
  frozen_qty: "冻结量",
  own_reserved_qty: "本单预留",
  other_reserved_qty: "他单预留",
  available_qty: "本单可用量",
  shortage_qty: "发货缺口",
  review_status: "复核状态",
  record_id: "来源编号",
  record_type: "来源类型",
  source_order_no: "归属订单",
  deduction_qty: "本单扣减量",
  qty: "件数",
  reason: "原因说明",
  kind: "占用类型",
  feed: "数据类型",
  direction: "出入库方向",
  movement_id: "流水号",
  occurred_at: "发生时间",
  effective_from: "生效时间",
  effective_to: "失效时间",
  as_of_time: "业务时点",
  snapshot_count: "快照数",
  freeze_complete: "冻结齐全",
  reserve_complete: "预留齐全",
  inbound_qty: "入库件数",
  outbound_qty: "出库件数",
  total_count: "总计",
  order_count: "订单数"
};

export const reviewStatusMeta: Record<string, { label: string; className: string }> = {
  sufficient: { label: "库存充足", className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
  shortage: { label: "存在缺口", className: "bg-amber-50 text-amber-800 ring-1 ring-amber-200" },
  data_missing: { label: "数据缺失", className: "bg-rose-50 text-rose-700 ring-1 ring-rose-200" },
  data_conflict: { label: "数据冲突", className: "bg-purple-50 text-purple-700 ring-1 ring-purple-200" }
};

export const recordTypeMeta: Record<string, string> = {
  冻结: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  其他订单预留: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  本单预留: "bg-teal-50 text-teal-700 ring-1 ring-teal-200",
  账面快照: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
  覆盖记录: "bg-slate-100 text-slate-700 ring-1 ring-slate-200"
};

export const directionLabels: Record<string, string> = {
  in: "入库",
  out: "出库",
  freeze: "冻结",
  reserve: "预留"
};

export const difficultyMeta: Record<string, { label: string; className: string }> = {
  simple: { label: "简单", className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80" },
  medium: { label: "中等", className: "bg-sky-50 text-sky-700 ring-1 ring-sky-200/80" },
  complex: { label: "复杂", className: "bg-violet-50 text-violet-700 ring-1 ring-violet-200/80" }
};

export const grainLabels: Record<string, string> = {
  order: "订单级",
  warehouse: "仓库级",
  sku: "商品级",
  warehouse_sku: "仓库-商品级",
  warehouse_product: "仓库-商品级",
  record: "来源记录级",
  order_record: "订单来源记录级",
  movement: "流水级",
  aggregate: "汇总级"
};

export const aggregationLabels: Record<string, string> = {
  sum: "求和 (SUM)",
  latest: "时点快照",
  count: "计数",
  avg: "均值",
  min: "最小值",
  max: "最大值",
  ratio: "比率"
};

export const intentLabels: Record<string, string> = {
  stock_review: "订单库存复核",
  metric_query: "指标查询",
  ranking_query: "排序分析",
  trend_analysis: "趋势分析",
  detail_lookup: "明细溯源",
  movement_analysis: "出入库分析",
  metadata_question: "元数据查询",
  unclear: "待明确意图"
};

export const relationshipLabels: Record<string, string> = {
  many_to_one: "多对一",
  one_to_many: "一对多",
  one_to_one: "一对一",
  many_to_many: "多对多"
};

export const expectedStatusLabels: Record<string, string> = {
  completed: "正常完成",
  needs_clarification: "需要澄清",
  failed: "拦截/失败",
  manual_review: "人工复核"
};

export const autoDecisionLabels: Record<string, string> = {
  auto_passed: "自动通过",
  auto_pass: "自动通过",
  passed: "自动通过",
  review_required: "路由人工复核",
  manual_review: "路由人工复核",
  failed: "自动未通过",
  user_dispute: "用户提交异议",
  pending: "待评定"
};

export const severityLabels: Record<string, string> = {
  minor: "轻微",
  major: "主要",
  blocking: "阻断"
};

export const riskReasonLabels: Record<string, string> = {
  status_mismatch: "最终状态不符",
  not_executable: "SQL 不可执行",
  result_mismatch: "结果与基准不符",
  runtime_error: "执行报错",
  low_plan_confidence: "计划置信度偏低",
  low_confidence: "置信度偏低",
  repaired_execution: "经历自动修复",
  repaired: "经历自动修复",
  user_dispute: "业务用户异议",
  complex_case: "复杂样本抽检",
  complex_sample: "复杂样本抽检",
  clarification_mismatch: "澄清字段不符"
};

export const checkStageLabels: Record<string, string> = {
  status_consistency: "计划状态一致性",
  subject: "查询主体完整性",
  metrics: "指标口径结构校验",
  metrics_deferred: "指标校验（待澄清）",
  filters: "筛选条件校验",
  output: "输出行数约束",
  confidence: "计划置信度阈值",
  query_plan_review: "查询计划语义审核",
  sql_review: "SQL 语义审核",
  result_review: "结果语义审核",
  single_statement: "单条语句校验",
  select_only: "只读查询校验",
  forbidden_operations: "写操作拦截",
  select_star: "显式字段校验",
  table_whitelist: "白名单表校验",
  column_whitelist: "字段存在性校验",
  sensitive_columns: "敏感字段防护",
  limit_required: "行数上限校验",
  execution_success: "数据库执行状态",
  row_limit: "返回行数校验",
  result_columns: "返回字段校验",
  sensitive_result_column: "结果敏感列检查",
  result_grain: "结果粒度检查",
  empty_result: "空结果检查"
};

const checkMessageExact: Record<string, string> = {
  "Plan status is consistent with clarifications.": "计划状态与澄清要求一致。",
  "Query subject is present.": "已明确查询业务主体。",
  "Metric requirements are structurally acceptable.": "指标结构与口径引用完整。",
  "Metric checks are deferred because the plan requires clarification.": "等待用户澄清后继续校验指标。",
  "Filter requirements are structurally acceptable.": "筛选条件结构合法。",
  "Output settings satisfy hard constraints.": "输出配置符合只读与行数安全约束。",
  "Plan confidence satisfies hard policy.": "计划置信度满足自动通过阈值。",
  "SQL contains exactly one statement.": "仅包含单条 SQL 语句。",
  "SQL is read-only.": "仅执行只读 SELECT 查询。",
  "No forbidden write or DDL operations found.": "未检测到写入或 DDL 危险操作。",
  "SQL does not use SELECT *.": "已显式列出查询字段，未使用 SELECT *。",
  "Qualified columns exist in schema context.": "全部引用字段均存在于元数据白名单。",
  "No sensitive columns are selected.": "未选择任何敏感字段。",
  "Sensitive column list was not provided by schema context.": "当前查询表无标记敏感列。",
  "SQL executed successfully.": "只读事务中执行成功。",
  "SQL returned a non-empty column schema.": "返回字段结构完整。",
  "Result does not expose sensitive columns.": "结果集未暴露敏感字段。",
  "SQL returned at least one row.": "成功返回业务数据行。"
};

export function localizeCheckMessage(message: string): string {
  if (checkMessageExact[message]) return checkMessageExact[message];
  const tableMatch = message.match(/^Table `([^`]+)` is allowed\.$/);
  if (tableMatch) return `允许访问白名单表 mart.${tableMatch[1]}。`;
  const limitMatch = message.match(/^SQL has LIMIT (\d+)\.$/);
  if (limitMatch) return `已限制最大返回行数 LIMIT ${limitMatch[1]}。`;
  const rowMatch = message.match(/^Returned (\d+) rows within limit\.$/);
  if (rowMatch) return `返回 ${rowMatch[1]} 行，处于安全预览上限内。`;
  const grainMatch = message.match(/^No strict grain requirement for grain=(.+)\.$/);
  if (grainMatch) {
    const g = grainLabels[grainMatch[1]] ?? grainMatch[1];
    return `结果字段满足 ${g} 粒度要求。`;
  }
  return message;
}

export function getColumnLabel(column: string): string {
  return columnLabels[column] ?? column;
}

export function isQuantityColumn(column: string): boolean {
  return (
    column.endsWith("_qty") ||
    column === "qty" ||
    column === "demand_qty" ||
    column === "available_qty" ||
    column === "shortage_qty" ||
    column === "deduction_qty"
  );
}
