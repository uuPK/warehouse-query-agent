import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Clock3,
  HelpCircle,
  Loader2,
  PauseCircle
} from "lucide-react";

import type { AgentStep, RunStatus } from "../types/query";

type Status = AgentStep["status"] | RunStatus;

const statusMeta: Record<string, { label: string; className: string; icon: typeof Circle }> = {
  received: {
    label: "已接收",
    className: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/80",
    icon: Clock3
  },
  planned: {
    label: "已规划",
    className: "bg-sky-50 text-sky-700 ring-1 ring-sky-200/80",
    icon: Clock3
  },
  queued: {
    label: "排队中",
    className: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/80",
    icon: Clock3
  },
  pending: {
    label: "待执行",
    className: "bg-slate-100 text-slate-600 ring-1 ring-slate-200/80",
    icon: Circle
  },
  running: {
    label: "执行中",
    className: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
    icon: Loader2
  },
  passed: {
    label: "已通过",
    className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80",
    icon: CheckCircle2
  },
  completed: {
    label: "已完成",
    className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80",
    icon: CheckCircle2
  },
  failed: {
    label: "未通过",
    className: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    icon: AlertCircle
  },
  skipped: {
    label: "已跳过",
    className: "bg-slate-100 text-slate-500 ring-1 ring-slate-200/80",
    icon: PauseCircle
  },
  needs_clarification: {
    label: "待确认口径",
    className: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
    icon: HelpCircle
  },
  interrupted: {
    label: "已中断",
    className: "bg-orange-50 text-orange-700 ring-1 ring-orange-200",
    icon: PauseCircle
  }
};

export function StatusBadge({ status, size = "sm" }: { status: Status; size?: "xs" | "sm" }) {
  const meta = statusMeta[status] ?? statusMeta.pending;
  const Icon = meta.icon;
  const sizeClass =
    size === "xs" ? "px-2 py-0.5 text-[11px] gap-1" : "px-2.5 py-1 text-xs gap-1.5";
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full font-medium ${sizeClass} ${meta.className}`}
    >
      <Icon
        className={`${size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5"} ${
          status === "running" ? "animate-spin" : ""
        }`}
      />
      {meta.label}
    </span>
  );
}
