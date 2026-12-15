import {
  AlertCircle,
  Check,
  ChevronRight,
  Circle,
  HelpCircle,
  Loader2,
  Minus
} from "lucide-react";

import { stageLabels } from "../lib/stages";
import type { QueryEvent } from "../types/query";
import { StatusBadge } from "./StatusBadge";

export function StageTimeline({
  events,
  selectedId,
  onSelect
}: {
  events: QueryEvent[];
  selectedId?: number;
  onSelect: (event: QueryEvent) => void;
}) {
  return (
    <ol className="relative p-3 space-y-1">
      {events.map((event, index) => {
        const selected = selectedId === event.event_id;
        const isLast = index === events.length - 1;
        return (
          <li key={event.event_id} className="relative">
            {!isLast ? (
              <span
                aria-hidden="true"
                className="absolute left-[23px] top-9 bottom-[-6px] w-px bg-slate-200"
              />
            ) : null}
            <button
              type="button"
              onClick={() => onSelect(event)}
              className={`group relative flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-all ${
                selected
                  ? "bg-teal-50/90 ring-1 ring-teal-200/90 shadow-sm"
                  : "hover:bg-slate-50"
              }`}
            >
              <StageDot status={event.status} isClarification={event.stage === "clarification"} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-sm font-semibold ${
                      selected ? "text-teal-950" : "text-slate-800"
                    }`}
                  >
                    {stageLabels[event.stage] ?? event.stage}
                  </span>
                  {event.attempt > 0 ? (
                    <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                      #{event.attempt + 1}
                    </span>
                  ) : null}
                </span>
                <span className="mt-1 line-clamp-2 block text-xs leading-5 text-slate-500">
                  {event.summary}
                </span>
                <span className="mt-1.5 flex items-center gap-2">
                  <StatusBadge status={event.status} size="xs" />
                  <span className="font-mono text-[10px] text-slate-400">
                    {new Date(event.occurred_at).toLocaleTimeString("zh-CN", {
                      hour12: false
                    })}
                  </span>
                </span>
              </span>
              <ChevronRight
                className={`mt-1.5 h-4 w-4 shrink-0 transition-transform ${
                  selected
                    ? "translate-x-0.5 text-teal-600"
                    : "text-slate-300 group-hover:text-slate-500"
                }`}
              />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function StageDot({
  status,
  isClarification
}: {
  status: QueryEvent["status"];
  isClarification: boolean;
}) {
  if (isClarification) {
    return (
      <span className="relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-700 ring-4 ring-white">
        <HelpCircle className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (status === "passed") {
    return (
      <span className="relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700 ring-4 ring-white">
        <Check className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (status === "running") {
    return (
      <span className="relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-sky-100 text-sky-700 ring-4 ring-white">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-rose-100 text-rose-700 ring-4 ring-white">
        <AlertCircle className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (status === "skipped") {
    return (
      <span className="relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-400 ring-4 ring-white">
        <Minus className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="relative z-10 mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-400 ring-4 ring-white">
      <Circle className="h-3 w-3" />
    </span>
  );
}
