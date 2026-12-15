import {
  AlertCircle,
  ArrowRight,
  Clock3,
  FileSpreadsheet,
  History,
  Loader2,
  MessageSquareWarning,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createQueryRun,
  downloadQueryExport,
  getQueryRun,
  submitClarifications,
  submitQueryReview,
  subscribeToQueryRun
} from "../api/client";
import { ArtifactView } from "../components/ArtifactView";
import { FinalResultView } from "../components/FinalResultView";
import { ProcessSummaryBar } from "../components/ProcessSummaryBar";
import { StageTimeline } from "../components/StageTimeline";
import { StatusBadge } from "../components/StatusBadge";
import { getClientId } from "../lib/clientId";
import { stageLabels } from "../lib/stages";
import type {
  QueryEvent,
  QueryExportFormat,
  QueryResponse,
  QueryRunSnapshot
} from "../types/query";

const quickExamples = [
  {
    tag: "订单复核",
    question: "现在 SO-1001 本单可用库存和缺口分别是多少？"
  },
  {
    tag: "历史时点",
    question: "2026-12-08 09:59 时 SO-1001 的可用量和缺口是多少？"
  },
  {
    tag: "扣减溯源",
    question: "列出2026-12-08 10:00订单 SO-1001 的冻结和预留记录编号及其逐笔扣减量，包含本单预留。"
  },
  {
    tag: "缺失识别",
    question: "请给出 SO-1004 当前可用量、缺口以及复核状态。"
  },
  {
    tag: "近七天出库",
    question: "按仓库汇总近七天的出库件数，按出库量降序排列。"
  },
  {
    tag: "口径澄清",
    question: "请帮我复核本单能不能发齐。"
  }
];

const featureHighlights = [
  {
    icon: ShieldCheck,
    title: "严守仓储库存口径",
    desc: "自动区分账面库存、冻结、本单预留与他单预留；数据缺失严格返回 NULL，绝不以 0 误报。"
  },
  {
    icon: History,
    title: "左闭右开时点回溯",
    desc: "基于业务参考时钟与有效区间 [effective_from, effective_to)，精准还原任意时点库存与逐笔扣减。"
  },
  {
    icon: FileSpreadsheet,
    title: "可审计全链路与导出",
    desc: "默认聚焦最终业务结论与图表，完整执行过程一键展开溯源，支持 Excel / CSV / JSON 导出。"
  }
];

const terminalStatuses = new Set(["completed", "failed", "needs_clarification", "interrupted"]);
const lastEvent = (items: QueryEvent[]) => items[items.length - 1];

export function QueryWorkbench({
  activeRunId,
  onRunChange,
  asOfTime,
  prefillQuestion,
  onPrefillConsumed
}: {
  activeRunId: string | null;
  onRunChange: (queryId: string | null) => void;
  asOfTime: string;
  prefillQuestion?: string | null;
  onPrefillConsumed?: () => void;
}) {
  const [question, setQuestion] = useState(quickExamples[0].question);
  const [run, setRun] = useState<QueryRunSnapshot | null>(null);
  const [events, setEvents] = useState<QueryEvent[]>([]);
  const [selectedId, setSelectedId] = useState<number>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewReason, setReviewReason] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewNotice, setReviewNotice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const closeStreamRef = useRef<(() => void) | null>(null);
  const manualSelectionRef = useRef(false);

  useEffect(() => {
    if (prefillQuestion) {
      setQuestion(prefillQuestion);
      onPrefillConsumed?.();
    }
  }, [prefillQuestion, onPrefillConsumed]);

  const selectedEvent = useMemo(
    () => events.find((event) => event.event_id === selectedId) ?? lastEvent(events),
    [events, selectedId]
  );
  const timelineEvents = useMemo(() => {
    const latestByStage = new Map<string, QueryEvent>();
    events.forEach((event) => latestByStage.set(`${event.attempt}:${event.stage}`, event));
    return [...latestByStage.values()].sort((left, right) => left.event_id - right.event_id);
  }, [events]);

  const finalResponse = useMemo<QueryResponse | undefined>(() => {
    if (run?.response) return run.response;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const candidate = events[i]?.output?.response as QueryResponse | undefined;
      if (candidate) return candidate;
    }
    return undefined;
  }, [events, run]);

  const mergeEvent = useCallback((event: QueryEvent) => {
    setError(null);
    setReviewNotice("");
    setEvents((current) => {
      if (current.some((item) => item.event_id === event.event_id)) return current;
      return [...current, event].sort((left, right) => left.event_id - right.event_id);
    });
    setRun((current) =>
      current
        ? {
            ...current,
            current_stage: event.stage,
            status:
              event.type === "run.completed"
                ? "completed"
                : event.type === "run.failed"
                  ? "failed"
                  : event.type === "clarification.required"
                    ? "needs_clarification"
                    : "running"
          }
        : current
    );
    if (!manualSelectionRef.current) setSelectedId(event.event_id);
    if (["run.completed", "run.failed", "clarification.required"].includes(event.type)) {
      closeStreamRef.current?.();
      void getQueryRun(event.query_id).then((snapshot) => {
        setRun(snapshot);
        setEvents(snapshot.events);
        setSelectedId(lastEvent(snapshot.events)?.event_id);
      });
    }
  }, []);

  const connect = useCallback(
    (queryId: string, after: number) => {
      closeStreamRef.current?.();
      closeStreamRef.current = subscribeToQueryRun(
        queryId,
        after,
        mergeEvent,
        () => setError("实时连接暂时中断，系统会自动重连")
      );
    },
    [mergeEvent]
  );

  const loadRun = useCallback(
    async (queryId: string) => {
      setError(null);
      const snapshot = await getQueryRun(queryId);
      setRun(snapshot);
      setQuestion(snapshot.question);
      setEvents(snapshot.events);
      setSelectedId(lastEvent(snapshot.events)?.event_id);
      setDetailsOpen(false);
      manualSelectionRef.current = false;
      if (!terminalStatuses.has(snapshot.status)) {
        connect(queryId, lastEvent(snapshot.events)?.event_id ?? 0);
      }
    },
    [connect]
  );

  useEffect(() => {
    if (activeRunId) void loadRun(activeRunId).catch((reason) => setError(String(reason)));
    return () => closeStreamRef.current?.();
  }, [activeRunId, loadRun]);

  async function runWithQuestion(targetQuestion: string) {
    const trimmed = targetQuestion.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setSubmitting(true);
    setError(null);
    setReviewNotice("");
    setRun(null);
    setEvents([]);
    setSelectedId(undefined);
    setDetailsOpen(false);
    manualSelectionRef.current = false;
    try {
      const created = await createQueryRun(trimmed, getClientId());
      onRunChange(created.query_id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法启动查询");
    } finally {
      setSubmitting(false);
    }
  }

  function clearCurrentRun() {
    closeStreamRef.current?.();
    closeStreamRef.current = null;
    setRun(null);
    setEvents([]);
    setSelectedId(undefined);
    setDetailsOpen(false);
    setError(null);
    setReviewNotice("");
    manualSelectionRef.current = false;
    onRunChange(null);
  }

  async function handleClarification() {
    if (!run?.response?.query_plan?.clarifications) return;
    const payload = run.response.query_plan.clarifications.map((item) => ({
      field: item.field,
      value: answers[item.field]?.trim() ?? ""
    }));
    if (payload.some((item) => !item.value)) {
      setError("请完成所有需要确认的业务口径");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitClarifications(run.query_id, payload);
      setAnswers({});
      await loadRun(run.query_id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "提交补充信息失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExport(format: QueryExportFormat) {
    if (!run || run.status !== "completed") return;
    setExporting(true);
    setError(null);
    try {
      await downloadQueryExport(run.query_id, getClientId(), format);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法导出完整查询结果");
    } finally {
      setExporting(false);
    }
  }

  async function handleSubmitReview() {
    if (!run || run.status !== "completed") return;
    setReviewSubmitting(true);
    setError(null);
    try {
      const result = await submitQueryReview(
        run.query_id,
        getClientId(),
        reviewReason.trim() || undefined
      );
      const snapshot = await getQueryRun(run.query_id);
      setRun(snapshot);
      setReviewOpen(false);
      setReviewReason("");
      setReviewNotice(
        result.already_submitted
          ? "该结果已经在人工审核队列中。"
          : "已提交人工审核，复核人员将查看本次查询的计划、SQL 和结果。"
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "提交人工审核失败");
    } finally {
      setReviewSubmitting(false);
    }
  }

  const clarifications =
    run?.status === "needs_clarification"
      ? (run.response?.query_plan?.clarifications ?? [])
      : [];

  const latestEventItem = lastEvent(events);
  const isRunning = Boolean(run && !terminalStatuses.has(run.status));

  return (
    <div className="flex min-h-[calc(100vh-64px)] flex-col bg-surface lg:min-h-screen">
      {/* Top Question Composer */}
      <section className="border-b border-slate-200/80 bg-white/95 px-4 py-4 backdrop-blur sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1360px]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg font-bold tracking-tight text-slate-900">智能问数工作台</h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800 ring-1 ring-teal-200/80 tabular-nums">
                <Clock3 className="h-3.5 w-3.5 text-teal-600" />
                业务时钟 {asOfTime}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {run ? <StatusBadge status={run.status} /> : null}
              {events.length ? (
                <button
                  type="button"
                  onClick={clearCurrentRun}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  新问数
                </button>
              ) : null}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-2 shadow-soft transition-all focus-within:border-teal-500 focus-within:ring-4 focus-within:ring-teal-500/10">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <textarea
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    void runWithQuestion(question);
                  }
                }}
                rows={2}
                placeholder="例如：现在 SO-1001 本单可用库存和缺口分别是多少？（Ctrl + Enter 快捷发送）"
                className="min-h-12 flex-1 resize-none border-0 bg-transparent px-3 py-1.5 text-sm leading-6 text-slate-800 placeholder:text-slate-400 outline-none"
              />
              <div className="flex items-center justify-end gap-2 px-1 pb-1 sm:px-0 sm:pb-0">
                <span className="hidden text-[11px] text-slate-400 md:inline">Ctrl + Enter</span>
                <button
                  type="button"
                  onClick={() => void runWithQuestion(question)}
                  disabled={submitting || !question.trim()}
                  title="运行查询"
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 to-teal-700 px-5 text-sm font-semibold text-white shadow-sm transition-all hover:from-teal-700 hover:to-teal-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  {submitting ? "提交中..." : "运行查询"}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-400">快速试问：</span>
            {quickExamples.map((example) => (
              <button
                key={example.question}
                type="button"
                onClick={() => setQuestion(example.question)}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/80 px-2.5 py-1 text-xs text-slate-600 transition-all hover:border-teal-300 hover:bg-teal-50/70 hover:text-teal-900"
              >
                <span className="font-semibold text-teal-700">{example.tag}</span>
                <span className="max-w-[200px] truncate">{example.question}</span>
              </button>
            ))}
          </div>

          {error ? (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          ) : null}
          {reviewNotice ? (
            <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-900">
              {reviewNotice}
            </div>
          ) : null}
        </div>
      </section>

      {events.length ? (
        <main className="mx-auto w-full max-w-[1360px] flex-1 space-y-4 px-4 py-5 sm:px-6 lg:px-8">
          {/* 1. Compact Horizontal Process Overview (中间过程大概显示) */}
          <ProcessSummaryBar
            events={events}
            runStatus={run?.status}
            elapsedMs={finalResponse?.elapsed_ms ?? run?.elapsed_ms}
            retryCount={finalResponse?.retry_count ?? run?.retry_count}
            stageCount={timelineEvents.length}
            detailsOpen={detailsOpen}
            onToggleDetails={() => setDetailsOpen((open) => !open)}
            onSelectPhaseEvent={(event) => {
              setSelectedId(event.event_id);
              manualSelectionRef.current = true;
              setDetailsOpen(true);
            }}
          />

          {/* 2. HERO AREA — Prominent Final Result / Live Progress / Clarification / Error */}
          {run && run.status === "completed" && finalResponse ? (
            <FinalResultView
              run={run}
              response={finalResponse}
              exporting={exporting}
              onExport={(fmt) => void handleExport(fmt)}
              onOpenReview={() => setReviewOpen(true)}
            />
          ) : run && run.status === "needs_clarification" && clarifications.length ? (
            <section className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-card">
              <div className="flex items-center gap-3 border-b border-amber-100 bg-amber-50/80 px-6 py-4">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-600 text-white shadow-sm">
                  <RotateCcw className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-amber-950">请确认以下业务口径后继续</h2>
                  <p className="mt-0.5 text-xs text-amber-800">
                    为保证仓储数据准确，系统不会擅自猜测缺失参数，补充后将立即继续查数。
                  </p>
                </div>
              </div>
              <div className="p-6">
                <div className="grid gap-4 lg:grid-cols-2">
                  {clarifications.map((item) => (
                    <div
                      key={item.field}
                      className="rounded-xl border border-amber-200/80 bg-amber-50/30 p-4"
                    >
                      <label className="text-sm font-semibold text-slate-900">
                        {item.question}
                      </label>
                      <p className="mt-1 text-xs text-slate-500">{item.reason}</p>
                      {item.options.length ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {item.options.map((option) => (
                            <button
                              key={option}
                              type="button"
                              onClick={() =>
                                setAnswers((current) => ({ ...current, [item.field]: option }))
                              }
                              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${
                                answers[item.field] === option
                                  ? "border-amber-700 bg-amber-700 text-white shadow-sm"
                                  : "border-amber-200 bg-white text-amber-900 hover:border-amber-400"
                              }`}
                            >
                              {option}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <input
                        value={answers[item.field] ?? ""}
                        onChange={(event) =>
                          setAnswers((current) => ({
                            ...current,
                            [item.field]: event.target.value
                          }))
                        }
                        placeholder="点击上方快捷选项或手动输入明确口径"
                        className="mt-3 h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 outline-none focus:border-amber-600"
                      />
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void handleClarification()}
                  disabled={submitting}
                  className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-amber-700 px-6 text-sm font-semibold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
                >
                  确认并继续查询
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </section>
          ) : run && (run.status === "failed" || run.status === "interrupted") ? (
            <section className="overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-card">
              <div className="flex items-start justify-between gap-4 border-b border-rose-100 bg-rose-50/70 px-6 py-5">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-600 text-white">
                    <AlertCircle className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-rose-950">
                      {run.status === "interrupted" ? "查询已中断" : "本次查询未通过审核"}
                    </h2>
                    <p className="mt-1.5 text-sm leading-6 text-rose-900">
                      {finalResponse?.answer ||
                        run.error_message ||
                        "执行过程中未通过安全或语义校验，未返回未核验数据。"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsOpen(true)}
                  className="shrink-0 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  查看失败详情
                </button>
              </div>
            </section>
          ) : isRunning ? (
            <section className="rounded-2xl border border-sky-200/80 bg-white p-8 text-center shadow-card">
              <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
                <Loader2 className="h-6 w-6 animate-spin" />
              </span>
              <h2 className="mt-4 text-base font-bold text-slate-900">
                正在处理：{stageLabels[latestEventItem?.stage ?? ""] ?? "准备执行"}
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                {latestEventItem?.summary ?? "正在检索元数据并生成受控只读 SQL..."}
              </p>
              <p className="mt-4 text-xs text-slate-400">
                完成后将在此处重点展示业务结论、数据表格与图表；也可随时点击上方“查看执行过程”实时跟踪。
              </p>
            </section>
          ) : null}

          {/* 3. On-Demand Detailed Audit Drawer (按需展开的完整执行轨迹) */}
          {detailsOpen ? (
            <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
              <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/70 px-5 py-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">详细执行轨迹与阶段产物</h3>
                  <p className="text-xs text-slate-500 tabular-nums">
                    共 {timelineEvents.length} 个阶段 · {events.length} 条审计事件（点击左侧步骤查看对应产物）
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsOpen(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  收起过程
                </button>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)]">
                <aside className="max-h-[540px] overflow-auto border-b border-slate-200/80 bg-slate-50/40 lg:border-b-0 lg:border-r">
                  <StageTimeline
                    events={timelineEvents}
                    selectedId={selectedEvent?.event_id}
                    onSelect={(event) => {
                      setSelectedId(event.event_id);
                      manualSelectionRef.current = true;
                    }}
                  />
                </aside>
                <div className="max-h-[540px] min-w-0 overflow-auto bg-white">
                  <ArtifactView event={selectedEvent} />
                </div>
              </div>
            </section>
          ) : null}
        </main>
      ) : (
        <main className="bg-grid-subtle flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6">
          <div className="w-full max-w-4xl">
            <div className="text-center">
              <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-md shadow-teal-600/20">
                <Sparkles className="h-6 w-6" />
              </span>
              <h2 className="mt-4 text-lg font-bold text-slate-900">开始一次可信仓储问数</h2>
              <p className="mx-auto mt-1.5 max-w-xl text-sm leading-6 text-slate-500">
                输入中文业务问题，完成后将直接突出展示业务结论、关键指标卡、数据表与图表，中间审核过程精简收纳、随时可查。
              </p>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {featureHighlights.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-slate-200/90 bg-white/95 p-5 shadow-card"
                  >
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                      <Icon className="h-5 w-5" />
                    </span>
                    <h3 className="mt-3.5 text-sm font-semibold text-slate-900">{item.title}</h3>
                    <p className="mt-1.5 text-xs leading-5 text-slate-500">{item.desc}</p>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-card">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">一键体验典型仓储场景</span>
                <span className="text-[11px] text-slate-400">点击卡片直接运行查询</span>
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {quickExamples.map((item) => (
                  <button
                    key={item.question}
                    type="button"
                    disabled={submitting}
                    onClick={() => void runWithQuestion(item.question)}
                    className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 text-left transition-all hover:border-teal-300 hover:bg-teal-50/50 hover:shadow-sm disabled:opacity-50"
                  >
                    <span className="inline-flex w-fit rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-teal-700 ring-1 ring-slate-200/80">
                      {item.tag}
                    </span>
                    <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-700 group-hover:text-slate-900">
                      {item.question}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </main>
      )}

      {reviewOpen && run ? (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 px-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-dialog-title"
        >
          <section className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 id="review-dialog-title" className="text-base font-semibold text-slate-900">
                  提交人工审核
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  复核人员将看到本次查询的脱敏计划、SQL、审核证据与结果预览。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                title="关闭"
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">
              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800">
                {run.question}
              </div>
              <label className="mt-4 block text-xs font-semibold text-slate-600">
                异议理由（可选）
                <textarea
                  value={reviewReason}
                  onChange={(event) => setReviewReason(event.target.value)}
                  maxLength={2000}
                  placeholder="例如：本单可用量与仓库纸质台账不一致；也可以留空直接提交。"
                  className="mt-1.5 min-h-28 w-full resize-y rounded-xl border border-slate-200 p-3 text-sm leading-6 text-slate-800 outline-none focus:border-teal-500"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitReview()}
                disabled={reviewSubmitting}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <MessageSquareWarning className="h-4 w-4" />
                {reviewSubmitting ? "提交中..." : "确认提交"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
