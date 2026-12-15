import {
  AlertTriangle,
  BarChart2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Database,
  FileJson2,
  ShieldCheck,
  Sparkles,
  Table2
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";

import {
  checkStageLabels,
  getColumnLabel,
  grainLabels,
  intentLabels,
  isQuantityColumn,
  localizeCheckMessage,
  reviewStatusMeta
} from "../lib/labels";
import { stageLabels } from "../lib/stages";
import type { QueryEvent, QueryPlan, QueryResponse } from "../types/query";
import { ResultTable } from "./ResultTable";
import { StatusBadge } from "./StatusBadge";

export function ArtifactView({ event }: { event?: QueryEvent }) {
  const [copiedSql, setCopiedSql] = useState(false);
  const [showRawPlan, setShowRawPlan] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "chart">("table");

  const response = event?.output.response as QueryResponse | undefined;
  const rows =
    (event?.output.result_preview as Array<Record<string, unknown>> | undefined) ??
    response?.result_preview;
  const sql = (event?.output.sql as string | undefined) ?? response?.sql;
  const queryPlan = (event?.output.query_plan ?? response?.query_plan) as QueryPlan | undefined;
  const checks = (event?.output.checks as Array<Record<string, unknown>> | undefined) ?? [];
  const decision = event?.output.decision as Record<string, unknown> | undefined;

  const chartConfig = useMemo(() => {
    if (!rows || rows.length < 2 || rows.length > 25) return null;
    const keys = Object.keys(rows[0] ?? {});
    const labelKey = keys.find((k) => typeof rows[0]?.[k] === "string");
    const metricKey = keys.find(
      (k) =>
        k !== labelKey &&
        rows.some((r) => typeof r[k] === "number")
    );
    if (!labelKey || !metricKey) return null;
    const data = rows.map((row) => ({
      name: String(row[labelKey] ?? "-"),
      value: typeof row[metricKey] === "number" ? (row[metricKey] as number) : 0
    }));
    return { labelKey, metricKey, data };
  }, [rows]);

  if (!event) {
    return (
      <div className="grid h-full place-items-center p-12 text-sm text-slate-400">
        选择左侧执行阶段查看详细产物
      </div>
    );
  }

  async function handleCopySql(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      setCopiedSql(false);
    }
  }

  const singleRowKpis =
    rows && rows.length === 1
      ? Object.entries(rows[0]).slice(0, 6)
      : null;

  return (
    <div className="min-w-0">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="font-medium">阶段产物</span>
            <span>·</span>
            <span>第 {event.attempt + 1} 次尝试</span>
            {response?.elapsed_ms ? (
              <>
                <span>·</span>
                <span className="tabular-nums">总耗时 {(response.elapsed_ms / 1000).toFixed(1)} 秒</span>
              </>
            ) : null}
          </div>
          <h2 className="mt-1 text-base font-semibold text-slate-900">
            {stageLabels[event.stage] ?? event.stage}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">{event.summary}</p>
        </div>
        <StatusBadge status={event.status} />
      </header>

      <div className="space-y-6 p-6">
        {response ? (
          <section className="rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50/70 via-white to-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-teal-950">
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-teal-600 text-white">
                  <Sparkles className="h-4 w-4" />
                </span>
                智能问数结论
              </div>
              {response.retry_count > 0 ? (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
                  自动修复 {response.retry_count} 次后通过
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200/80">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  多轮审核已验证
                </span>
              )}
            </div>
            <p className="mt-3 text-sm leading-7 text-slate-700">{response.answer}</p>

            {singleRowKpis ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {singleRowKpis.map(([key, value]) => (
                  <KpiTile key={key} column={key} value={value} />
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        {rows ? (
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Database className="h-4 w-4 text-teal-600" />
                结果数据
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
                  {rows.length} 行预览
                </span>
              </div>
              {chartConfig ? (
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      viewMode === "table"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    数据表
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("chart")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      viewMode === "chart"
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    <BarChart2 className="h-3.5 w-3.5" />
                    可视化图表
                  </button>
                </div>
              ) : null}
            </div>

            {chartConfig && viewMode === "chart" ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    维度：{getColumnLabel(chartConfig.labelKey)} · 指标：
                    {getColumnLabel(chartConfig.metricKey)}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    {chartConfig.metricKey}
                  </span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartConfig.data}
                      margin={{ top: 8, right: 16, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 12, fill: "#475569" }}
                        axisLine={{ stroke: "#cbd5e1" }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 12, fill: "#64748b" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 12,
                          borderColor: "#e2e8f0",
                          fontSize: 12,
                          boxShadow: "0 10px 25px -5px rgba(15,23,42,0.12)"
                        }}
                        formatter={(val: unknown) => [
                          `${String(val)} 件`,
                          getColumnLabel(chartConfig.metricKey)
                        ]}
                      />
                      <Bar
                        dataKey="value"
                        fill="#0d9488"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={52}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <ResultTable rows={rows} />
            )}
          </section>
        ) : null}

        {sql ? (
          <section>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Code2 className="h-4 w-4 text-sky-600" />
                受控只读 SQL
                <span className="rounded-md bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-medium text-sky-700">
                  PostgreSQL · READ ONLY
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySql(sql)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50"
              >
                {copiedSql ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制 SQL
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-80 overflow-auto rounded-xl bg-slate-900 p-4 font-mono text-xs leading-6 text-slate-100 shadow-inner">
              <code>{sql}</code>
            </pre>
          </section>
        ) : null}

        {decision ? (
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <ShieldCheck className="h-4 w-4 text-teal-600" />
                语义审核裁定
              </div>
              <div className="flex items-center gap-2">
                {typeof decision.score === "number" ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                    评分 {decision.score}/100
                  </span>
                ) : null}
                <StatusBadge status={decision.passed ? "passed" : "failed"} size="xs" />
              </div>
            </div>
            {typeof decision.reason === "string" ? (
              <p className="mt-2.5 text-sm leading-6 text-slate-600">{decision.reason}</p>
            ) : null}
            {Array.isArray(decision.evidence) && decision.evidence.length ? (
              <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3">
                {decision.evidence.map((item, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-slate-500">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />
                    <span>{String(item)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {checks.length ? (
          <section>
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              硬规则与护栏检查
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
                {checks.filter((c) => c.passed !== false).length}/{checks.length} 通过
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {checks.map((check, index) => {
                const passed = check.passed !== false;
                const rawKey = String(
                  check.error_type ??
                    (Array.isArray(check.evidence) ? check.evidence[0] : undefined) ??
                    check.stage ??
                    `检查 ${index + 1}`
                );
                const title = checkStageLabels[rawKey] ?? rawKey;
                return (
                  <div
                    key={index}
                    className={`rounded-xl border p-3.5 text-sm ${
                      passed
                        ? "border-slate-200/80 bg-white"
                        : "border-rose-200 bg-rose-50/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800">{title}</span>
                      {passed ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      {localizeCheckMessage(String(check.reason ?? "已完成检查"))}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {queryPlan ? (
          <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <FileJson2 className="h-4 w-4 text-teal-600" />
                结构化查询计划（QueryPlan）
              </div>
              <button
                type="button"
                onClick={() => setShowRawPlan((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              >
                {showRawPlan ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                {showRawPlan ? "收起原始 JSON" : "查看原始 JSON"}
              </button>
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <PlanPill
                label="查询意图"
                value={intentLabels[queryPlan.intent] ?? queryPlan.intent}
              />
              <PlanPill
                label="统计粒度"
                value={
                  queryPlan.grain
                    ? grainLabels[queryPlan.grain.level] ?? queryPlan.grain.level
                    : "--"
                }
              />
              <PlanPill
                label="目标数据表"
                value={
                  queryPlan.data_requirements?.candidate_tables?.join(", ") || "--"
                }
                mono
              />
              <PlanPill
                label="计划置信度"
                value={`${Math.round((queryPlan.confidence ?? 0) * 100)}%`}
              />
            </div>
            {queryPlan.metrics?.length ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3">
                <span className="text-xs font-medium text-slate-400">指标：</span>
                {queryPlan.metrics.map((metric, idx) => (
                  <span
                    key={idx}
                    className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800 ring-1 ring-teal-200/70"
                  >
                    {metric.name}
                    {metric.metric_code ? (
                      <span className="ml-1 font-mono text-[10px] opacity-70">
                        {metric.metric_code}
                      </span>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
            {showRawPlan ? (
              <pre className="max-h-80 overflow-auto border-t border-slate-100 bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-700">
                {JSON.stringify(queryPlan, null, 2)}
              </pre>
            ) : null}
          </section>
        ) : null}

        {!response && !rows && !sql && !checks.length && !queryPlan && !decision ? (
          <JsonArtifact title="阶段结构化输出" value={event.output} />
        ) : null}
      </div>
    </div>
  );
}

function KpiTile({ column, value }: { column: string; value: unknown }) {
  const label = getColumnLabel(column);
  const isNull = value === null || value === undefined;
  const isStatus = column === "review_status" && typeof value === "string";
  const statusInfo = isStatus ? reviewStatusMeta[value] : undefined;
  const isShortageAlert = column === "shortage_qty" && typeof value === "number" && value > 0;

  return (
    <div
      className={`rounded-xl border p-3.5 ${
        isNull
          ? "border-rose-200/80 bg-rose-50/40"
          : isShortageAlert
            ? "border-amber-200/80 bg-amber-50/40"
            : "border-slate-200/80 bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        {label !== column ? (
          <span className="font-mono text-[10px] text-slate-400">{column}</span>
        ) : null}
      </div>
      <div className="mt-2">
        {isNull ? (
          <span className="inline-flex items-center rounded-md bg-rose-100/80 px-2 py-0.5 font-mono text-xs font-semibold text-rose-700">
            NULL · 未知
          </span>
        ) : statusInfo ? (
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusInfo.className}`}
          >
            {statusInfo.label}
          </span>
        ) : typeof value === "number" ? (
          <span
            className={`text-xl font-bold tabular-nums ${
              isShortageAlert ? "text-amber-700" : "text-slate-900"
            }`}
          >
            {new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(value)}
            {isQuantityColumn(column) ? (
              <span className="ml-1 text-xs font-normal text-slate-400">件</span>
            ) : null}
          </span>
        ) : (
          <span className="font-mono text-base font-bold text-slate-900">{String(value)}</span>
        )}
      </div>
    </div>
  );
}

function PlanPill({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <div className="text-[11px] font-medium text-slate-400">{label}</div>
      <div
        className={`mt-1 truncate text-xs font-semibold text-slate-800 ${mono ? "font-mono" : ""}`}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

function JsonArtifact({ title, value }: { title: string; value: unknown }) {
  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-slate-800">
        <FileJson2 className="h-4 w-4 text-slate-500" />
        {title}
      </div>
      <pre className="max-h-96 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-6 text-slate-700">
        {JSON.stringify(value, null, 2)}
      </pre>
    </section>
  );
}
