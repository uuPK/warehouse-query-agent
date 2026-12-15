import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  HelpCircle,
  Loader2,
  RotateCcw
} from "lucide-react";

import { useMemo } from "react";

import type { QueryEvent, RunStatus } from "../types/query";

interface MacroPhase {
  key: string;
  label: string;
  stages: string[];
}

const MACRO_PHASES: MacroPhase[] = [
  {
    key: "metadata",
    label: "元数据检索",
    stages: ["receive_question", "retrieve_metadata"]
  },
  {
    key: "plan",
    label: "查询计划",
    stages: [
      "build_query_plan",
      "query_plan_hard_review",
      "query_plan_llm_review",
      "repair_query_plan",
      "clarification",
      "clarification_received"
    ]
  },
  {
    key: "sql",
    label: "SQL 与护栏",
    stages: [
      "load_schema_context",
      "generate_sql",
      "sql_hard_review",
      "sql_llm_review",
      "repair_sql"
    ]
  },
  {
    key: "execute",
    label: "执行与复核",
    stages: ["execute_sql", "result_hard_review", "result_llm_review"]
  },
  {
    key: "result",
    label: "生成结论",
    stages: ["render_answer", "final_response"]
  }
];

type PhaseState = "pending" | "running" | "passed" | "failed" | "clarification";

function computePhaseState(
  phase: MacroPhase,
  events: QueryEvent[],
  runStatus?: RunStatus
): { state: PhaseState; latestEvent?: QueryEvent } {
  const matched = events.filter((e) => phase.stages.includes(e.stage));
  if (!matched.length) {
    return { state: "pending" };
  }
  const latest = matched[matched.length - 1];
  if (latest.stage === "clarification" && runStatus === "needs_clarification") {
    return { state: "clarification", latestEvent: latest };
  }
  if (matched.some((e) => e.status === "running") && runStatus === "running") {
    // Only running if the very latest event for this phase is running
    if (latest.status === "running") {
      return { state: "running", latestEvent: latest };
    }
  }
  if (latest.status === "failed") {
    return { state: "failed", latestEvent: latest };
  }
  if (latest.status === "passed" || latest.status === "skipped") {
    return { state: "passed", latestEvent: latest };
  }
  return { state: "running", latestEvent: latest };
}

export function ProcessSummaryBar({
  events,
  runStatus,
  elapsedMs,
  retryCount,
  stageCount,
  detailsOpen,
  onToggleDetails,
  onSelectPhaseEvent
}: {
  events: QueryEvent[];
  runStatus?: RunStatus;
  elapsedMs?: number;
  retryCount?: number;
  stageCount: number;
  detailsOpen: boolean;
  onToggleDetails: () => void;
  onSelectPhaseEvent: (event: QueryEvent) => void;
}) {
  const scopedEvents = useMemo(() => {
    let lastResumeIdx = -1;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (events[i]?.stage === "clarification_received") {
        lastResumeIdx = i;
        break;
      }
    }
    return lastResumeIdx >= 0 ? events.slice(lastResumeIdx + 1) : events;
  }, [events]);

  const phases = MACRO_PHASES.map((phase) => ({
    ...phase,
    ...computePhaseState(phase, scopedEvents, runStatus)
  }));

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-1.5 sm:gap-2">
          {phases.map((phase, idx) => {
            const clickable = Boolean(phase.latestEvent);
            return (
              <div key={phase.key} className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => {
                    if (phase.latestEvent) onSelectPhaseEvent(phase.latestEvent);
                  }}
                  title={phase.latestEvent?.summary ?? phase.label}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-all ${phaseChipStyle(
                    phase.state
                  )} ${clickable ? "cursor-pointer hover:brightness-95" : "cursor-default"}`}
                >
                  <PhaseIcon state={phase.state} />
                  <span>{phase.label}</span>
                </button>
                {idx < phases.length - 1 ? (
                  <span aria-hidden="true" className="hidden h-px w-3 bg-slate-200 sm:inline-block" />
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
          {typeof retryCount === "number" && retryCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200/80">
              <RotateCcw className="h-3 w-3" />
              自动修复 {retryCount} 次
            </span>
          ) : null}
          {elapsedMs ? (
            <span className="tabular-nums text-slate-400">
              耗时 {(elapsedMs / 1000).toFixed(1)}s
            </span>
          ) : null}
          <button
            type="button"
            onClick={onToggleDetails}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900"
          >
            <span>
              {detailsOpen ? "收起执行过程" : `查看执行过程 (${stageCount} 步)`}
            </span>
            {detailsOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function phaseChipStyle(state: PhaseState): string {
  switch (state) {
    case "passed":
      return "bg-emerald-50/90 text-emerald-800 ring-1 ring-emerald-200/80";
    case "running":
      return "bg-sky-50 text-sky-800 ring-1 ring-sky-200";
    case "failed":
      return "bg-rose-50 text-rose-700 ring-1 ring-rose-200";
    case "clarification":
      return "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
    default:
      return "bg-slate-50 text-slate-400 ring-1 ring-slate-200/60";
  }
}

function PhaseIcon({ state }: { state: PhaseState }) {
  if (state === "passed") return <Check className="h-3.5 w-3.5 text-emerald-600" />;
  if (state === "running") return <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />;
  if (state === "failed") return <AlertCircle className="h-3.5 w-3.5 text-rose-600" />;
  if (state === "clarification") return <HelpCircle className="h-3.5 w-3.5 text-amber-600" />;
  return <Circle className="h-3 w-3 text-slate-300" />;
}
