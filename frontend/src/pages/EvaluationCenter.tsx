import {
  Activity,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  FileCode2,
  FileUp,
  Gauge,
  Play,
  RefreshCw,
  ShieldAlert,
  TableProperties
} from "lucide-react";
import { ChangeEvent, useCallback, useEffect, useMemo, useState } from "react";

import {
  createEvaluationRun,
  createReviewBatch,
  getEvaluationDashboard,
  getEvaluationRun,
  importReviewDecisions,
  listEvaluationRuns,
  listReviewBatches,
  listReviewItems
} from "../api/client";
import {
  autoDecisionLabels,
  difficultyMeta,
  expectedStatusLabels,
  getColumnLabel,
  riskReasonLabels,
  severityLabels
} from "../lib/labels";
import type {
  EvaluationDashboard,
  EvaluationRunDetail,
  EvaluationRunSummary,
  ReviewBatchSummary,
  ReviewDecisionPayload,
  ReviewItemDetail
} from "../types/query";

const metricCards = [
  { key: "executable_rate" as const, label: "SQL 可执行率", icon: Activity, bar: "bg-sky-500", tone: "bg-sky-50 text-sky-600" },
  { key: "first_pass_rate" as const, label: "一次通过率", icon: CheckCircle2, bar: "bg-emerald-500", tone: "bg-emerald-50 text-emerald-600" },
  { key: "repaired_pass_rate" as const, label: "修复后通过率", icon: RefreshCw, bar: "bg-amber-500", tone: "bg-amber-50 text-amber-600" },
  { key: "result_accuracy" as const, label: "结果准确率", icon: Gauge, bar: "bg-teal-600", tone: "bg-teal-50 text-teal-600" }
];

const priorityClass: Record<string, string> = {
  blocking: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
  high: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  normal: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/80"
};

const priorityLabel: Record<string, string> = {
  blocking: "阻断",
  high: "高",
  normal: "常规"
};

const verdictLabel: Record<NonNullable<ReviewItemDetail["verdict"]>, string> = {
  correct: "正确",
  incorrect: "错误",
  needs_clarification: "需要澄清",
  insufficient_data: "数据不足"
};

const failureReviewReasons = new Set([
  "status_mismatch",
  "not_executable",
  "result_mismatch",
  "runtime_error"
]);

function reviewRouteLabel(riskReasons: string[]) {
  return riskReasons.some((reason) => failureReviewReasons.has(reason)) ? "失败确认" : "风险抽检";
}

const errorClasses = [
  ["wrong_metric", "指标口径错误"],
  ["wrong_filter", "筛选条件错误"],
  ["wrong_time_window", "时间范围错误"],
  ["wrong_grain", "统计粒度错误"],
  ["wrong_join", "关联关系错误"],
  ["unsafe_sql", "SQL 安全或合规问题"],
  ["result_mismatch", "结果与业务事实不一致"],
  ["insufficient_metadata", "元数据或样本不足"],
  ["other", "其他"]
] as const;

const errorClassMap = Object.fromEntries(errorClasses) as Record<string, string>;

function formatPercent(value?: number | null) {
  return value == null ? "--" : `${value.toFixed(1)}%`;
}

function formatDuration(value?: number | null) {
  return value == null ? "--" : `${(value / 1000).toFixed(1)} 秒`;
}

function formatRiskReasons(reasons: string[]) {
  return reasons.map((r) => riskReasonLabels[r] ?? r).join("、");
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item)
      )
    : [];
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "--";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value)) return value.map(displayValue).join("、");
  return JSON.stringify(value);
}

function parseJsonObject(value: string, field: string): Record<string, unknown> | undefined {
  if (!value.trim()) return undefined;
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${field}必须是 JSON 对象。`);
  }
  return parsed as Record<string, unknown>;
}

export function EvaluationCenter() {
  const [dashboard, setDashboard] = useState<EvaluationDashboard | null>(null);
  const [runs, setRuns] = useState<EvaluationRunSummary[]>([]);
  const [selectedRun, setSelectedRun] = useState<EvaluationRunDetail | null>(null);
  const [batches, setBatches] = useState<ReviewBatchSummary[]>([]);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [batchScope, setBatchScope] = useState<"current" | "feedback" | "history">("current");
  const [reviewFilter, setReviewFilter] = useState<"pending" | "reviewed">("pending");
  const [reviewItems, setReviewItems] = useState<ReviewItemDetail[]>([]);
  const [selectedItem, setSelectedItem] = useState<ReviewItemDetail | null>(null);
  const [difficulty, setDifficulty] = useState("");
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [reviewerId, setReviewerId] = useState("reviewer-01");
  const [verdict, setVerdict] = useState<ReviewDecisionPayload["verdict"]>("incorrect");
  const [severity, setSeverity] = useState<ReviewDecisionPayload["severity"]>("major");
  const [errorClass, setErrorClass] = useState("");
  const [note, setNote] = useState("");
  const [correctedPlan, setCorrectedPlan] = useState("");
  const [correctedSql, setCorrectedSql] = useState("");
  const [correctedResult, setCorrectedResult] = useState("");

  const loadRun = useCallback(async (runId: string) => {
    const detail = await getEvaluationRun(runId);
    setSelectedRun(detail);
  }, []);

  const loadOverview = useCallback(async () => {
    const [nextDashboard, nextRuns, nextBatches] = await Promise.all([
      getEvaluationDashboard(),
      listEvaluationRuns(),
      listReviewBatches()
    ]);
    setDashboard(nextDashboard);
    setRuns(nextRuns);
    setBatches(nextBatches);
    setSelectedRun((current) => {
      const runId = current?.eval_run_id ?? nextRuns[0]?.eval_run_id;
      if (runId) void loadRun(runId);
      return current;
    });
  }, [loadRun]);

  const loadReviewItems = useCallback(async (batchId: string, status: "pending" | "reviewed") => {
    const nextItems = await listReviewItems({ batchId, status });
    setReviewItems(nextItems);
    setSelectedItem(
      (current) =>
        nextItems.find((item) => item.review_item_id === current?.review_item_id) ??
        nextItems[0] ??
        null
    );
  }, []);

  useEffect(() => {
    void loadOverview().catch((error: Error) => setMessage(error.message));
  }, [loadOverview]);

  useEffect(() => {
    if (!activeBatchId) {
      setReviewItems([]);
      setSelectedItem(null);
      return;
    }
    void loadReviewItems(activeBatchId, reviewFilter).catch((error: Error) =>
      setMessage(error.message)
    );
  }, [activeBatchId, loadReviewItems, reviewFilter]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (runs.some((run) => run.status === "running")) void loadOverview().catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [loadOverview, runs]);

  useEffect(() => {
    if (!selectedItem) return;
    setVerdict(selectedItem.verdict ?? "incorrect");
    setSeverity(selectedItem.severity ?? "major");
    setErrorClass(selectedItem.error_class ?? "");
    setNote(selectedItem.reviewer_note ?? "");
    setCorrectedPlan(
      Object.keys(selectedItem.corrected_query_plan ?? {}).length
        ? JSON.stringify(selectedItem.corrected_query_plan, null, 2)
        : ""
    );
    setCorrectedSql(selectedItem.corrected_sql ?? "");
    setCorrectedResult(
      Object.keys(selectedItem.corrected_result ?? {}).length
        ? JSON.stringify(selectedItem.corrected_result, null, 2)
        : ""
    );
  }, [selectedItem]);

  const selectedResults = selectedRun?.results ?? [];
  const selectedFailureReviews = selectedResults.filter(
    (result) => !result.passed && result.review_priority
  ).length;
  const selectedRiskReviews = selectedResults.filter(
    (result) => result.passed && result.review_priority
  ).length;
  const visibleBatches = useMemo(
    () =>
      batches.filter((batch) => {
        if (batchScope === "current")
          return Boolean(selectedRun && batch.eval_run_id === selectedRun.eval_run_id);
        if (batchScope === "feedback") return batch.batch_type === "user_feedback";
        return batch.batch_type === "legacy_backlog";
      }),
    [batchScope, batches, selectedRun]
  );
  const activeBatch = batches.find((batch) => batch.review_batch_id === activeBatchId) ?? null;
  const hasRunningRun = running || runs.some((run) => run.status === "running");
  const exportBaseUrl = activeBatch
    ? `/api/evaluation/review-batches/${activeBatch.review_batch_id}/export`
    : "";
  const needsCorrection = verdict === "incorrect" || verdict === "needs_clarification";
  const isReviewReady = Boolean(
    selectedItem && reviewerId.trim() && (verdict === "correct" || errorClass)
  );
  const reviewStats = useMemo(
    () =>
      activeBatch
        ? `${activeBatch.reviewed_count} 已复核 / ${activeBatch.pending_count} 待复核`
        : "尚未选择复核批次",
    [activeBatch]
  );

  useEffect(() => {
    setActiveBatchId((current) =>
      visibleBatches.some((batch) => batch.review_batch_id === current)
        ? current
        : (visibleBatches[0]?.review_batch_id ?? null)
    );
  }, [visibleBatches]);

  async function startEvaluation() {
    setRunning(true);
    setMessage("");
    try {
      const now = new Date();
      const localStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}T${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const created = await createEvaluationRun({
        run_name: `workbench-${localStamp}`,
        difficulty: difficulty || undefined,
        limit: difficulty ? 20 : 100,
        evaluation_mode: difficulty ? "smoke" : "full"
      });
      await loadRun(created.eval_run_id);
      await loadOverview();
      setMessage("评测任务已启动，结果会持续写入当前批次记录。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "无法启动评测任务。");
    } finally {
      setRunning(false);
    }
  }

  async function buildReviewBatch() {
    if (!selectedRun) return;
    try {
      const now = new Date();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const batch = await createReviewBatch({
        eval_run_id: selectedRun.eval_run_id,
        batch_name: `review-${dateStr}`,
        max_items: 50,
        created_by: reviewerId || "system"
      });
      await loadOverview();
      setBatchScope("current");
      setReviewFilter("pending");
      setActiveBatchId(batch.review_batch_id);
      setMessage(
        batch.item_count
          ? `已创建“${batch.batch_name}”，包含 ${batch.item_count} 条待复核任务。`
          : "当前没有符合路由规则的新任务，已保留空复核批次以便审计追踪。"
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "无法创建复核批次。");
    }
  }

  function loadStandardCorrection() {
    if (!selectedItem) return;
    setCorrectedPlan(JSON.stringify(selectedItem.expected_query_plan, null, 2));
    setCorrectedSql(selectedItem.expected_sql ?? "");
    setCorrectedResult(JSON.stringify(selectedItem.expected_result, null, 2));
    setMessage("已将标准业务口径载入修正草稿，请根据实际判断确认后再提交。");
  }

  async function submitReview() {
    if (!selectedItem || !isReviewReady) return;
    try {
      const decision: ReviewDecisionPayload = {
        review_item_id: selectedItem.review_item_id,
        reviewer_id: reviewerId.trim(),
        verdict,
        error_class: errorClass || undefined,
        severity,
        reviewer_note: note.trim() || undefined,
        confidence: 0.9
      };
      if (needsCorrection) {
        decision.corrected_query_plan = parseJsonObject(correctedPlan, "修正后的查询计划");
        decision.corrected_sql = correctedSql.trim() || undefined;
        decision.corrected_result = parseJsonObject(correctedResult, "修正后的标准结果");
      }
      const result = await importReviewDecisions([decision]);
      await loadOverview();
      if (activeBatchId) await loadReviewItems(activeBatchId, reviewFilter);
      setMessage(
        result.accepted
          ? "人工复核结论已写入审计记录；完整的修正 SQL 与标准结果会在安全校验后沉淀为回归样本。"
          : result.rejected.join("；")
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "无法提交人工复核结论。");
    }
  }

  async function importJsonl(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = text.trim().startsWith("[")
        ? JSON.parse(text)
        : text
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => JSON.parse(line));
      const result = await importReviewDecisions(parsed as ReviewDecisionPayload[]);
      await loadOverview();
      if (activeBatchId) await loadReviewItems(activeBatchId, reviewFilter);
      setMessage(
        `已导入 ${result.accepted} 条人工结论${result.rejected.length ? `；${result.rejected.join("；")}` : "。"}`
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "导入文件格式不正确。");
    } finally {
      event.target.value = "";
    }
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-surface px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">评测与人工复核中心</h1>
            <p className="mt-1 text-sm text-slate-500">
              基准案例回归、自动评分与人工裁定闭环沉淀，保障仓储问数口径持续准确。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm outline-none focus:border-teal-500"
            >
              <option value="">完整评测集（全部基准）</option>
              <option value="simple">简单案例冒烟</option>
              <option value="medium">中等案例冒烟</option>
              <option value="complex">复杂案例冒烟</option>
            </select>
            <button
              type="button"
              onClick={() => void startEvaluation()}
              disabled={hasRunningRun}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-teal-700 px-4 text-xs font-semibold text-white shadow-sm transition-all hover:from-teal-700 hover:to-teal-800 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {hasRunningRun ? "评测运行中..." : "运行评测"}
            </button>
            <button
              type="button"
              onClick={() => void buildReviewBatch()}
              disabled={!selectedRun || selectedRun.status !== "completed"}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
            >
              <ClipboardCheck className="h-3.5 w-3.5 text-teal-600" />
              生成复核批次
            </button>
          </div>
        </header>

        {message ? (
          <p className="mt-4 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-900">
            {message}
          </p>
        ) : null}

        <section className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {metricCards.map((metric) => {
            const Icon = metric.icon;
            const rawVal = dashboard?.[metric.key];
            const pct = typeof rawVal === "number" ? Math.min(100, Math.max(0, rawVal)) : 0;
            return (
              <div
                key={metric.key}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card"
              >
                <div className="flex items-center justify-between">
                  <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${metric.tone}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-xs font-medium text-slate-400">{metric.label}</span>
                </div>
                <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
                  {formatPercent(rawVal)}
                </div>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${metric.bar}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">评测批次记录</h2>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {dashboard?.active_cases ?? 0} 个活跃基准案例 · 平均耗时{" "}
                  {formatDuration(dashboard?.average_elapsed_ms)}
                </p>
              </div>
            </div>
            <div className="max-h-52 divide-y divide-slate-100 overflow-auto">
              {runs.map((run) => (
                <button
                  key={run.eval_run_id}
                  type="button"
                  onClick={() => {
                    setBatchScope("current");
                    void loadRun(run.eval_run_id);
                  }}
                  className={`grid w-full grid-cols-[1fr_auto_auto] gap-3 px-5 py-3 text-left text-sm transition-colors hover:bg-slate-50 ${
                    selectedRun?.eval_run_id === run.eval_run_id ? "bg-teal-50/50" : ""
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-slate-900">{run.run_name}</span>
                    <span className="mt-0.5 block text-xs text-slate-400 tabular-nums">
                      {new Date(run.started_at).toLocaleString("zh-CN")}
                    </span>
                  </span>
                  <span className="self-center text-right text-xs tabular-nums">
                    <span className="block font-semibold text-emerald-700">
                      {run.passed_cases}/{run.total_cases} 通过
                    </span>
                    <span className="mt-0.5 block text-amber-700">
                      {run.review_queued_cases} 条待复核
                    </span>
                  </span>
                  <span
                    className={`self-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      run.status === "completed"
                        ? "bg-emerald-50 text-emerald-700"
                        : run.status === "failed"
                          ? "bg-rose-50 text-rose-700"
                          : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {run.status === "running"
                      ? "运行中"
                      : run.status === "completed"
                        ? "已完成"
                        : "失败"}
                  </span>
                </button>
              ))}
              {!runs.length ? (
                <p className="p-8 text-center text-sm text-slate-400">
                  尚未运行评测，点击右上角“运行评测”验证基准案例。
                </p>
              ) : null}
            </div>

            {selectedRun ? (
              <div className="grid border-t border-slate-100 bg-slate-50/70 sm:grid-cols-3">
                <div className="border-b border-slate-100 px-5 py-3 sm:border-b-0 sm:border-r">
                  <p className="text-xs text-slate-500">自动评测结果</p>
                  <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
                    {selectedRun.passed_cases}/{selectedRun.total_cases} 通过
                  </p>
                </div>
                <div className="border-b border-slate-100 px-5 py-3 sm:border-b-0 sm:border-r">
                  <p className="text-xs text-slate-500">路由人工复核</p>
                  <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
                    {selectedRun.review_queued_cases} 条待复核
                  </p>
                </div>
                <div className="px-5 py-3">
                  <p className="text-xs text-slate-500">复核任务构成</p>
                  <p className="mt-1 text-sm font-semibold text-slate-800 tabular-nums">
                    {selectedFailureReviews} 失败确认 + {selectedRiskReviews} 风险抽检
                  </p>
                </div>
              </div>
            ) : null}

            <div className="overflow-x-auto border-t border-slate-100">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">基准案例</th>
                    <th className="px-4 py-3 font-semibold">难度</th>
                    <th className="px-4 py-3 font-semibold">结果</th>
                    <th className="px-4 py-3 font-semibold">评分</th>
                    <th className="px-4 py-3 font-semibold">人工路由</th>
                    <th className="px-4 py-3 text-right font-semibold">耗时</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedResults.map((result) => {
                    const diff = difficultyMeta[result.difficulty] ?? {
                      label: result.difficulty,
                      className: "bg-slate-100 text-slate-700"
                    };
                    return (
                      <tr key={result.eval_result_id} className="hover:bg-slate-50/70">
                        <td className="max-w-72 px-5 py-3">
                          <span className="font-mono text-xs text-slate-400">{result.case_code}</span>
                          <span className="mt-0.5 block truncate font-medium text-slate-800">
                            {result.question}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${diff.className}`}>
                            {diff.label}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              result.passed
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {result.passed ? "通过" : "待处理"}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-700 tabular-nums">
                          {result.result_score ?? 0}/100
                        </td>
                        <td className="px-4 py-3">
                          {result.review_priority ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-xs font-medium ${priorityClass[result.review_priority] ?? priorityClass.normal}`}
                              >
                                {result.passed ? "风险抽检" : "失败确认"}
                              </span>
                              <span className="text-xs text-slate-400">
                                {priorityLabel[result.review_priority] ?? result.review_priority}
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">无需复核</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-slate-500 tabular-nums">
                          {formatDuration(result.elapsed_ms)}
                        </td>
                      </tr>
                    );
                  })}
                  {selectedRun && !selectedResults.length ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-400">
                        评测正在执行并写入结果...
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>

          <aside className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
            <div className="border-b border-slate-100 p-4">
              <h2 className="text-sm font-semibold text-slate-900">复核批次</h2>
              <p className="mt-0.5 text-xs text-slate-500">当前评测、业务异议和历史积压分别管理</p>
              <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100/80 p-1">
                {(
                  [
                    ["current", "当前评测"],
                    ["feedback", "业务反馈"],
                    ["history", "历史积压"]
                  ] as const
                ).map(([scope, label]) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => setBatchScope(scope)}
                    className={`h-8 rounded-lg text-xs font-medium transition-all ${
                      batchScope === scope
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="max-h-[440px] divide-y divide-slate-100 overflow-auto">
              {visibleBatches.map((batch) => (
                <button
                  key={batch.review_batch_id}
                  type="button"
                  onClick={() => {
                    setActiveBatchId(batch.review_batch_id);
                    setReviewFilter(batch.pending_count ? "pending" : "reviewed");
                  }}
                  className={`w-full px-4 py-3.5 text-left transition-colors hover:bg-slate-50 ${
                    batch.review_batch_id === activeBatchId ? "bg-teal-50/50" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900">
                      {batch.batch_name}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        batch.status === "completed"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {batch.status === "completed" ? "已完成" : "进行中"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                    {batch.reviewed_count} 已复核 / {batch.pending_count} 待复核 ·{" "}
                    {new Date(batch.created_at).toLocaleString("zh-CN")}
                  </p>
                </button>
              ))}
              {!visibleBatches.length ? (
                <p className="p-8 text-center text-xs text-slate-400">
                  {batchScope === "current"
                    ? "本次评测尚未生成复核批次。"
                    : batchScope === "feedback"
                      ? "暂无业务用户提交的异议。"
                      : "暂无历史积压批次。"}
                </p>
              ) : null}
            </div>
          </aside>
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-[310px_minmax(0,1fr)]">
          <aside className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
            <div className="border-b border-slate-100 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">人工复核队列</h2>
                <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                  {reviewStats}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100/80 p-1">
                <button
                  type="button"
                  onClick={() => setReviewFilter("pending")}
                  className={`h-8 rounded-lg text-xs font-medium transition-all ${
                    reviewFilter === "pending"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500"
                  }`}
                >
                  待复核
                </button>
                <button
                  type="button"
                  onClick={() => setReviewFilter("reviewed")}
                  className={`h-8 rounded-lg text-xs font-medium transition-all ${
                    reviewFilter === "reviewed"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500"
                  }`}
                >
                  已复核
                </button>
              </div>
            </div>
            <div className="max-h-[640px] divide-y divide-slate-100 overflow-auto">
              {reviewItems.map((item) => (
                <button
                  key={item.review_item_id}
                  type="button"
                  onClick={() => setSelectedItem(item)}
                  className={`w-full px-4 py-3.5 text-left transition-colors hover:bg-slate-50 ${
                    item.review_item_id === selectedItem?.review_item_id ? "bg-teal-50/60" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-slate-400">{item.case_code}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${priorityClass[item.priority] ?? priorityClass.normal}`}
                    >
                      {item.source_type === "user_feedback"
                        ? "用户异议"
                        : reviewRouteLabel(item.risk_reasons)}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-sm font-medium text-slate-800">
                    {item.question}
                  </p>
                  <p className="mt-1.5 truncate text-xs text-slate-500">
                    {item.verdict
                      ? `${verdictLabel[item.verdict]} · ${item.reviewer_id ?? ""}`
                      : item.source_type === "user_feedback"
                        ? item.user_reason || "用户未填写异议理由"
                        : formatRiskReasons(item.risk_reasons)}
                  </p>
                </button>
              ))}
              {!reviewItems.length ? (
                <p className="p-8 text-center text-xs text-slate-400">
                  {activeBatch ? "此筛选下暂无复核任务。" : "请先选择或生成复核批次。"}
                </p>
              ) : null}
            </div>
          </aside>

          <div className="min-w-0 space-y-5">
            <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">复核工作面</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    对照展示标准业务口径、SQL 与脱敏结果预览；不暴露提示词、密钥或连接串。
                  </p>
                </div>
                {activeBatch ? (
                  <div className="flex gap-2">
                    <a
                      href={`${exportBaseUrl}?format=csv`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </a>
                    <a
                      href={`${exportBaseUrl}?format=jsonl`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      JSONL
                    </a>
                  </div>
                ) : null}
              </div>
              {selectedItem ? (
                <ReviewWorkspace item={selectedItem} />
              ) : (
                <div className="p-10 text-center text-sm text-slate-400">
                  在左侧队列选择一条人工复核任务后查看对照详情
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-amber-50 text-amber-700">
                    <ShieldAlert className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">提交人工裁定</h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      评测案例可沉淀修正 SQL 与标准事实；业务反馈保留人工裁定与审计记录。
                    </p>
                  </div>
                </div>
                {needsCorrection && selectedItem?.source_type === "evaluation" ? (
                  <button
                    type="button"
                    onClick={loadStandardCorrection}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileCheck2 className="h-3.5 w-3.5 text-teal-600" />
                    载入标准口径
                  </button>
                ) : null}
              </div>

              {selectedItem?.status === "reviewed" ? (
                <ReviewedDecision item={selectedItem} />
              ) : (
                <div className="mt-4 grid gap-3.5 lg:grid-cols-2">
                  <label className="text-xs font-semibold text-slate-600">
                    审核人
                    <input
                      value={reviewerId}
                      onChange={(event) => setReviewerId(event.target.value)}
                      className="mt-1.5 h-9 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal text-slate-800 outline-none focus:border-teal-500"
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    裁定结论
                    <select
                      value={verdict}
                      onChange={(event) =>
                        setVerdict(event.target.value as ReviewDecisionPayload["verdict"])
                      }
                      className="mt-1.5 h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-teal-500"
                    >
                      <option value="correct">正确</option>
                      <option value="incorrect">错误</option>
                      <option value="needs_clarification">需要澄清</option>
                      <option value="insufficient_data">数据不足</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    错误分类
                    {verdict !== "correct" ? (
                      <span className="ml-1 font-normal text-rose-600">（必填）</span>
                    ) : null}
                    <select
                      value={errorClass}
                      onChange={(event) => setErrorClass(event.target.value)}
                      disabled={verdict === "correct"}
                      className="mt-1.5 h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-teal-500 disabled:bg-slate-50"
                    >
                      <option value="">请选择</option>
                      {errorClasses.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    严重程度
                    <select
                      value={severity}
                      onChange={(event) =>
                        setSeverity(event.target.value as ReviewDecisionPayload["severity"])
                      }
                      className="mt-1.5 h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800 outline-none focus:border-teal-500"
                    >
                      <option value="minor">轻微</option>
                      <option value="major">主要</option>
                      <option value="blocking">阻断</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-slate-600 lg:col-span-2">
                    复核说明
                    <textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="记录业务判断、口径差异原因或补充依据"
                      className="mt-1.5 min-h-24 w-full resize-y rounded-xl border border-slate-200 p-3 text-sm font-normal text-slate-800 outline-none focus:border-teal-500"
                    />
                  </label>
                  {needsCorrection ? (
                    <>
                      <label className="text-xs font-semibold text-slate-600 lg:col-span-2">
                        修正后的查询计划（JSON）
                        <textarea
                          value={correctedPlan}
                          onChange={(event) => setCorrectedPlan(event.target.value)}
                          placeholder='{"intent": "stock_review"}'
                          className="mt-1.5 min-h-28 w-full resize-y rounded-xl border border-slate-200 bg-slate-50/50 p-3 font-mono text-xs font-normal leading-5 text-slate-800 outline-none focus:border-teal-500 focus:bg-white"
                        />
                      </label>
                      <label className="text-xs font-semibold text-slate-600 lg:col-span-2">
                        修正后的只读 SQL
                        <span className="ml-1.5 font-normal text-slate-400">
                          通过只读安全护栏校验后将自动沉淀为回归样本
                        </span>
                        <textarea
                          value={correctedSql}
                          onChange={(event) => setCorrectedSql(event.target.value)}
                          placeholder="SELECT ..."
                          className="mt-1.5 min-h-24 w-full resize-y rounded-xl border border-slate-200 bg-slate-50/50 p-3 font-mono text-xs font-normal leading-5 text-slate-800 outline-none focus:border-teal-500 focus:bg-white"
                        />
                      </label>
                      <label className="text-xs font-semibold text-slate-600 lg:col-span-2">
                        修正后的标准结果（JSON）
                        <textarea
                          value={correctedResult}
                          onChange={(event) => setCorrectedResult(event.target.value)}
                          placeholder='{"columns": [], "rows": []}'
                          className="mt-1.5 min-h-28 w-full resize-y rounded-xl border border-slate-200 bg-slate-50/50 p-3 font-mono text-xs font-normal leading-5 text-slate-800 outline-none focus:border-teal-500 focus:bg-white"
                        />
                      </label>
                    </>
                  ) : null}
                  <div className="flex flex-wrap gap-2 lg:col-span-2">
                    <button
                      type="button"
                      onClick={() => void submitReview()}
                      disabled={!isReviewReady}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50"
                    >
                      <ClipboardCheck className="h-4 w-4" />
                      回写裁定
                    </button>
                    <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50">
                      <FileUp className="h-4 w-4" />
                      导入 JSON / JSONL
                      <input
                        type="file"
                        accept=".json,.jsonl,.ndjson"
                        onChange={(event) => void importJsonl(event)}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              )}
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}

function ReviewWorkspace({ item }: { item: ReviewItemDetail }) {
  const response = asRecord(item.generated_response);
  const expectedRows = asRows(asRecord(item.expected_result).rows);
  const actualRows = asRows(response.result_preview);
  const planEvidence = Object.entries(item.generated_query_plan).filter(([key]) =>
    ["intent", "metrics", "dimensions", "filters", "time_range", "confidence", "plan_status"].includes(
      key
    )
  );
  const diff = difficultyMeta[item.difficulty] ?? {
    label: item.difficulty,
    className: "bg-slate-100 text-slate-700"
  };
  const evidence = [
    ["自动裁定", autoDecisionLabels[item.auto_decision] ?? item.auto_decision],
    ["路由原因", formatRiskReasons(item.risk_reasons)],
    ["失败类型", item.failure_type ? (riskReasonLabels[item.failure_type] ?? item.failure_type) : undefined],
    ["失败原因", item.failure_reason],
    ["执行耗时", formatDuration(item.elapsed_ms)],
    ["最终状态", typeof response.status === "string" ? (expectedStatusLabels[response.status] ?? response.status) : undefined],
    ["预览行数", actualRows.length]
  ] as const;

  return (
    <div>
      {item.source_type === "user_feedback" ? (
        <div className="border-b border-amber-200 bg-amber-50 px-5 py-3">
          <p className="text-xs font-semibold text-amber-950">业务用户主动提交审核</p>
          <p className="mt-1 text-xs leading-5 text-amber-900">
            {item.user_reason || "用户未填写异议理由，请结合 Agent 产物和业务数据进行复核。"}
          </p>
        </div>
      ) : null}
      <div className="grid border-b border-slate-100 bg-slate-50/50 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 p-5">
          <p className="font-mono text-xs text-slate-400">{item.case_code}</p>
          <p className="mt-1.5 text-sm font-semibold text-slate-900">{item.question}</p>
        </div>
        <div className="border-t border-slate-100 p-5 lg:border-l lg:border-t-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${priorityClass[item.priority] ?? priorityClass.normal}`}
            >
              {priorityLabel[item.priority] ?? item.priority}优先级
            </span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${diff.className}`}>
              {diff.label}
            </span>
          </div>
          <p className="mt-2.5 text-xs text-slate-500">
            预期状态：{expectedStatusLabels[item.expected_status] ?? item.expected_status}
          </p>
        </div>
      </div>

      <div className="grid divide-y divide-slate-100 xl:grid-cols-2 xl:divide-x xl:divide-y-0">
        <section className="min-w-0 p-5">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              {item.source_type === "user_feedback" ? "人工复核依据" : "标准业务口径"}
            </h3>
          </div>
          {item.source_type === "user_feedback" ? (
            <p className="mt-3 text-xs leading-6 text-slate-500">
              真实业务问数没有预置标准答案。复核人员需依据元数据口径、仓库台账和查询证据独立判断。
            </p>
          ) : (
            <>
              <PlanDetails entries={Object.entries(item.expected_query_plan)} empty="未提供标准查询计划。" />
              <SqlBlock sql={item.expected_sql} empty="未提供标准 SQL。" />
              <MiniResultTable rows={expectedRows} empty="未提供标准结果预览。" />
            </>
          )}
        </section>

        <section className="min-w-0 p-5">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-sky-600" />
            <h3 className="text-sm font-semibold text-slate-900">Agent 实际产物</h3>
          </div>
          <PlanDetails entries={planEvidence} empty="未生成可展示的查询计划。" />
          <SqlBlock sql={item.generated_sql} empty="未生成 SQL。" />
          <MiniResultTable rows={actualRows} empty="未返回结果预览。" />
          <div className="mt-4 border-t border-slate-100 pt-3.5">
            <h4 className="text-xs font-semibold text-slate-500">审核证据</h4>
            <dl className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
              {evidence
                .filter(([, value]) => value !== undefined && value !== null && value !== "")
                .map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-[11px] text-slate-400">{label}</dt>
                    <dd className="mt-0.5 break-words text-xs font-medium text-slate-800">
                      {displayValue(value)}
                    </dd>
                  </div>
                ))}
            </dl>
            {typeof response.answer === "string" ? (
              <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-700">
                {response.answer}
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}

function PlanDetails({ entries, empty }: { entries: [string, unknown][]; empty: string }) {
  return (
    <div className="mt-3.5">
      {entries.length ? (
        <dl className="grid gap-2.5 sm:grid-cols-2">
          {entries.map(([key, value]) => (
            <div key={key} className="min-w-0 rounded-lg bg-slate-50 px-3 py-2">
              <dt className="font-mono text-[10px] text-slate-400">{key}</dt>
              <dd className="mt-0.5 break-words text-xs leading-5 text-slate-800">
                {displayValue(value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-xs text-slate-400">{empty}</p>
      )}
    </div>
  );
}

function SqlBlock({ sql, empty }: { sql?: string; empty: string }) {
  return (
    <div className="mt-4">
      <h4 className="text-xs font-semibold text-slate-500">SQL 语句</h4>
      {sql ? (
        <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-3 font-mono text-xs leading-5 text-slate-100">
          {sql}
        </pre>
      ) : (
        <p className="mt-1.5 text-xs text-slate-400">{empty}</p>
      )}
    </div>
  );
}

function MiniResultTable({ rows, empty }: { rows: Record<string, unknown>[]; empty: string }) {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].slice(0, 12);
  return (
    <div className="mt-4">
      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
        <TableProperties className="h-3.5 w-3.5" />
        结果预览
      </h4>
      {rows.length ? (
        <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-max text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                {columns.map((column) => (
                  <th key={column} className="whitespace-nowrap px-3 py-2 font-semibold">
                    {getColumnLabel(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.slice(0, 20).map((row, index) => (
                <tr key={index}>
                  {columns.map((column) => (
                    <td
                      key={column}
                      className="max-w-48 truncate px-3 py-2 text-slate-800 tabular-nums"
                      title={displayValue(row[column])}
                    >
                      {row[column] === null || row[column] === undefined ? (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] text-rose-600">
                          NULL
                        </span>
                      ) : (
                        displayValue(row[column])
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-1.5 text-xs text-slate-400">{empty}</p>
      )}
    </div>
  );
}

function ReviewedDecision({ item }: { item: ReviewItemDetail }) {
  return (
    <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-950">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-semibold">
          已裁定：{item.verdict ? verdictLabel[item.verdict] : "--"}
        </span>
        <span className="text-xs">审核人：{item.reviewer_id ?? "--"}</span>
        <span className="text-xs">
          严重程度：{item.severity ? (severityLabels[item.severity] ?? item.severity) : "--"}
        </span>
      </div>
      <p className="mt-2 text-xs">
        错误分类：
        {item.error_class ? (errorClassMap[item.error_class] ?? item.error_class) : "--"}
        {item.reviewer_note ? `；${item.reviewer_note}` : ""}
      </p>
      {item.reviewed_at ? (
        <p className="mt-1 text-xs text-emerald-800 tabular-nums">
          提交时间：{new Date(item.reviewed_at).toLocaleString("zh-CN")}
        </p>
      ) : null}
    </div>
  );
}
