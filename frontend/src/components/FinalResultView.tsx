import {
  AlertTriangle,
  BarChart2,
  Check,
  CheckCircle2,
  ChevronDown,
  Code2,
  Columns2,
  Copy,
  Database,
  Download,
  FileJson2,
  MessageSquareWarning,
  ShieldCheck,
  Sparkles,
  Table2
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
import type {
  QueryExportFormat,
  QueryResponse,
  QueryRunSnapshot
} from "../types/query";
import { ResultTable } from "./ResultTable";

type EvidenceTab = "none" | "sql" | "plan" | "checks";

export function FinalResultView({
  run,
  response,
  exporting,
  onExport,
  onOpenReview
}: {
  run: QueryRunSnapshot;
  response: QueryResponse;
  exporting: boolean;
  onExport: (format: QueryExportFormat) => void;
  onOpenReview: () => void;
}) {
  const [evidenceTab, setEvidenceTab] = useState<EvidenceTab>("none");
  const [copiedSql, setCopiedSql] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [displayMode, setDisplayMode] = useState<"split" | "table" | "chart">("split");
  const [showSingleRowTable, setShowSingleRowTable] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const rows = useMemo(() => response.result_preview ?? [], [response.result_preview]);
  const singleRowEntries = rows.length === 1 ? Object.entries(rows[0]) : null;
  const singleRowKpis =
    singleRowEntries && singleRowEntries.length <= 8 ? singleRowEntries : null;

  const chartConfig = useMemo(() => {
    if (rows.length < 2 || rows.length > 25) return null;
    const keys = Object.keys(rows[0] ?? {});
    const labelKey = keys.find((k) => typeof rows[0]?.[k] === "string");
    const metricKey = keys.find(
      (k) => k !== labelKey && rows.some((r) => typeof r[k] === "number")
    );
    if (!labelKey || !metricKey) return null;
    const data = rows.map((row) => ({
      name: String(row[labelKey] ?? "-"),
      value: typeof row[metricKey] === "number" ? (row[metricKey] as number) : 0
    }));
    return { labelKey, metricKey, data };
  }, [rows]);

  const passedChecks = response.guardrail_checks.filter((c) => c.passed).length;
  const totalChecks = response.guardrail_checks.length;

  async function handleCopySql(sql: string) {
    try {
      await navigator.clipboard.writeText(sql);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      setCopiedSql(false);
    }
  }

  function toggleEvidence(tab: Exclude<EvidenceTab, "none">) {
    setEvidenceTab((current) => (current === tab ? "none" : tab));
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-teal-200/80 bg-white shadow-card">
      {/* Hero Answer Header */}
      <div className="border-b border-slate-100 bg-gradient-to-br from-teal-50/80 via-white to-white px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-sm shadow-teal-600/20">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">查询结论与结果</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/90">
                <ShieldCheck className="h-3.5 w-3.5" />
                多轮审核已通过
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
                {rows.length} 行数据
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenReview}
              disabled={run.review_status === "pending" || run.review_status === "reviewed"}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-default disabled:bg-slate-50 disabled:text-slate-400"
            >
              <MessageSquareWarning className="h-3.5 w-3.5" />
              {run.review_status === "reviewed"
                ? "已完成复核"
                : run.review_status === "pending"
                  ? "人工审核中"
                  : "结果有异议"}
            </button>

            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                disabled={exporting}
                onClick={() => setExportMenuOpen((open) => !open)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting ? "正在导出..." : "导出数据"}
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </button>
              {exportMenuOpen ? (
                <div className="absolute right-0 z-30 mt-1.5 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
                  {(
                    [
                      ["xlsx", "Excel 工作簿 (.xlsx)"],
                      ["csv", "CSV 表格 (.csv)"],
                      ["json", "JSON 数据 (.json)"]
                    ] as const
                  ).map(([fmt, label]) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        onExport(fmt);
                      }}
                      className="flex w-full items-center px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-900"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <p className="mt-3.5 text-[15px] leading-7 font-medium text-slate-800">
          {response.answer}
        </p>

        {/* Single-Row KPI Strip — huge, crystal-clear warehouse metrics */}
        {singleRowKpis ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {singleRowKpis.map(([key, value]) => (
              <HeroKpiCard key={key} column={key} value={value} />
            ))}
          </div>
        ) : null}
      </div>

      {/* Primary Data Section (Table + Optional Side-by-Side Chart) */}
      {!singleRowKpis || showSingleRowTable ? (
        <div className="p-6">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Database className="h-4 w-4 text-teal-600" />
              结果明细
              {response.query_plan?.grain ? (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                  {grainLabels[response.query_plan.grain.level] ?? response.query_plan.grain.level}
                </span>
              ) : null}
            </div>

            {singleRowKpis ? (
              <button
                type="button"
                onClick={() => setShowSingleRowTable(false)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                收起明细表
              </button>
            ) : null}

            {chartConfig ? (
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setDisplayMode("split")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    displayMode === "split"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  图+表对照
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayMode("table")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    displayMode === "table"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  仅表格
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayMode("chart")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    displayMode === "chart"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  <BarChart2 className="h-3.5 w-3.5" />
                  仅图表
                </button>
              </div>
            ) : null}
          </div>

          {chartConfig && displayMode === "split" ? (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
              <ResultTable rows={rows} />
              <ChartPanel chartConfig={chartConfig} />
            </div>
          ) : chartConfig && displayMode === "chart" ? (
            <ChartPanel chartConfig={chartConfig} tall />
          ) : (
            <ResultTable rows={rows} />
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between border-t border-slate-100 px-6 py-2.5 text-xs text-slate-500">
          <span>
            上方指标卡已展示全部 {singleRowKpis.length} 个返回字段
            {response.query_plan?.grain
              ? `（${grainLabels[response.query_plan.grain.level] ?? response.query_plan.grain.level}）`
              : ""}
          </span>
          <button
            type="button"
            onClick={() => setShowSingleRowTable(true)}
            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900"
          >
            <Table2 className="h-3.5 w-3.5" />
            以表格形式查看
          </button>
        </div>
      )}

      {/* Compact On-Demand Evidence Footer (SQL / QueryPlan / Guardrail Checks) */}
      <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400">可信依据：</span>
            {response.sql ? (
              <button
                type="button"
                onClick={() => toggleEvidence("sql")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  evidenceTab === "sql"
                    ? "bg-slate-900 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                执行的 SQL
              </button>
            ) : null}
            {response.query_plan ? (
              <button
                type="button"
                onClick={() => toggleEvidence("plan")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  evidenceTab === "plan"
                    ? "bg-slate-900 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <FileJson2 className="h-3.5 w-3.5" />
                查询口径与计划
              </button>
            ) : null}
            {totalChecks > 0 ? (
              <button
                type="button"
                onClick={() => toggleEvidence("checks")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  evidenceTab === "checks"
                    ? "bg-slate-900 text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                安全与语义校验 ({passedChecks}/{totalChecks})
              </button>
            ) : null}
          </div>

          {response.sql ? (
            <button
              type="button"
              onClick={() => void handleCopySql(response.sql!)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-white hover:text-slate-800"
            >
              {copiedSql ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  已复制 SQL
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  复制 SQL
                </>
              )}
            </button>
          ) : null}
        </div>

        {evidenceTab === "sql" && response.sql ? (
          <div className="mt-3">
            <pre className="max-h-72 overflow-auto rounded-xl bg-slate-900 p-4 font-mono text-xs leading-6 text-slate-100">
              <code>{response.sql}</code>
            </pre>
          </div>
        ) : null}

        {evidenceTab === "plan" && response.query_plan ? (
          <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <MiniMeta
                label="查询意图"
                value={intentLabels[response.query_plan.intent] ?? response.query_plan.intent}
              />
              <MiniMeta
                label="统计粒度"
                value={
                  response.query_plan.grain
                    ? (grainLabels[response.query_plan.grain.level] ??
                      response.query_plan.grain.level)
                    : "--"
                }
              />
              <MiniMeta
                label="访问视图 / 表"
                value={response.query_plan.data_requirements?.candidate_tables?.join(", ") || "--"}
                mono
              />
              <MiniMeta
                label="计划置信度"
                value={`${Math.round((response.query_plan.confidence ?? 0) * 100)}%`}
              />
            </div>
            {response.query_plan.metrics?.length ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
                <span className="text-xs text-slate-400">核心指标：</span>
                {response.query_plan.metrics.map((metric, idx) => (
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
          </div>
        ) : null}

        {evidenceTab === "checks" && totalChecks > 0 ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {response.guardrail_checks.map((check, idx) => (
              <div
                key={idx}
                className={`rounded-xl border p-3 text-xs ${
                  check.passed
                    ? "border-slate-200/80 bg-white"
                    : "border-rose-200 bg-rose-50/70"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    {checkStageLabels[check.name] ?? check.name}
                  </span>
                  {check.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  )}
                </div>
                <p className="mt-1 leading-5 text-slate-500">
                  {localizeCheckMessage(check.message)}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function HeroKpiCard({ column, value }: { column: string; value: unknown }) {
  const label = getColumnLabel(column);
  const isNull = value === null || value === undefined;
  const isStatus = column === "review_status" && typeof value === "string";
  const statusInfo = isStatus ? reviewStatusMeta[value] : undefined;
  const isShortage = column === "shortage_qty" && typeof value === "number" && value > 0;
  const isAvailable = column === "available_qty" && typeof value === "number";

  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm ${
        isNull
          ? "border-rose-200 bg-rose-50/60"
          : isShortage
            ? "border-amber-200 bg-amber-50/60"
            : isAvailable
              ? "border-teal-200/90 bg-white"
              : "border-slate-200/90 bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500">{label}</span>
        {label !== column ? (
          <span className="font-mono text-[10px] text-slate-400">{column}</span>
        ) : null}
      </div>
      <div className="mt-2.5">
        {isNull ? (
          <span className="inline-flex items-center rounded-lg bg-rose-100 px-2.5 py-1 font-mono text-xs font-bold text-rose-700">
            NULL · 数据未知
          </span>
        ) : statusInfo ? (
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${statusInfo.className}`}
          >
            {statusInfo.label}
          </span>
        ) : typeof value === "number" ? (
          <div className="flex items-baseline gap-1">
            <span
              className={`text-3xl font-extrabold tracking-tight tabular-nums ${
                isShortage
                  ? "text-amber-700"
                  : isAvailable
                    ? "text-teal-700"
                    : "text-slate-900"
              }`}
            >
              {new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(value)}
            </span>
            {isQuantityColumn(column) ? (
              <span className="text-xs font-medium text-slate-400">件</span>
            ) : null}
          </div>
        ) : (
          <span className="font-mono text-xl font-bold text-slate-900">{String(value)}</span>
        )}
      </div>
    </div>
  );
}

function ChartPanel({
  chartConfig,
  tall = false
}: {
  chartConfig: {
    labelKey: string;
    metricKey: string;
    data: Array<{ name: string; value: number }>;
  };
  tall?: boolean;
}) {
  return (
    <div className="flex flex-col rounded-xl border border-slate-200/90 bg-slate-50/40 p-4">
      <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
        <span className="font-semibold text-slate-700">
          {getColumnLabel(chartConfig.metricKey)}分布
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          按 {getColumnLabel(chartConfig.labelKey)}
        </span>
      </div>
      <div className={`${tall ? "h-80" : "h-60"} w-full flex-1`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartConfig.data}
            margin={{ top: 8, right: 12, left: -8, bottom: 4 }}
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
                `${String(val)}${isQuantityColumn(chartConfig.metricKey) ? " 件" : ""}`,
                getColumnLabel(chartConfig.metricKey)
              ]}
            />
            <Bar dataKey="value" fill="#0d9488" radius={[8, 8, 0, 0]} maxBarSize={56} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function MiniMeta({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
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
