import {
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  HelpCircle,
  History as HistoryIcon,
  MessageSquareText,
  Search,
  Timer
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { listQueryRuns } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { getClientId } from "../lib/clientId";
import type { QueryRunSnapshot, RunStatus } from "../types/query";

const statusTabs: Array<{ key: RunStatus | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "completed", label: "已完成" },
  { key: "needs_clarification", label: "待确认" },
  { key: "running", label: "执行中" },
  { key: "failed", label: "未通过" }
];

export function HistoryPage({ onOpen }: { onOpen: (queryId: string) => void }) {
  const [items, setItems] = useState<QueryRunSnapshot[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<RunStatus | "all">("all");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void listQueryRuns(getClientId())
      .then((response) => setItems(response.items))
      .catch((reason) => setError(reason instanceof Error ? reason.message : "加载历史失败"));
  }, []);

  const visible = useMemo(
    () =>
      items.filter(
        (item) =>
          (status === "all" || item.status === status) &&
          item.question.toLowerCase().includes(search.toLowerCase())
      ),
    [items, search, status]
  );

  const stats = useMemo(() => {
    const completed = items.filter((i) => i.status === "completed");
    const clarify = items.filter((i) => i.status === "needs_clarification");
    const elapsedList = items.map((i) => i.elapsed_ms).filter((v): v is number => typeof v === "number" && v > 0);
    const avgMs = elapsedList.length
      ? elapsedList.reduce((sum, v) => sum + v, 0) / elapsedList.length
      : null;
    return { total: items.length, completed: completed.length, clarify: clarify.length, avgMs };
  }, [items]);

  return (
    <div className="min-h-screen bg-surface px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <header>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">查询历史</h1>
          <p className="mt-1 text-sm text-slate-500">
            查看本浏览器发起的历史问数记录，点击任意条目即可还原完整审核轨迹与导出结果
          </p>
        </header>

        <section className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile icon={MessageSquareText} label="总查询次数" value={String(stats.total)} accent="text-teal-600 bg-teal-50" />
          <StatTile icon={CheckCircle2} label="已完成查询" value={String(stats.completed)} accent="text-emerald-600 bg-emerald-50" />
          <StatTile icon={HelpCircle} label="触发口径澄清" value={String(stats.clarify)} accent="text-amber-600 bg-amber-50" />
          <StatTile
            icon={Timer}
            label="平均执行耗时"
            value={stats.avgMs ? `${(stats.avgMs / 1000).toFixed(1)} 秒` : "--"}
            accent="text-sky-600 bg-sky-50"
          />
        </section>

        <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-card sm:flex-row sm:items-center sm:justify-between">
          <label className="flex flex-1 items-center gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2 ring-1 ring-slate-200/70 focus-within:bg-white focus-within:ring-teal-500">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="按问题关键词搜索历史查询..."
              className="w-full border-0 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 outline-none"
            />
          </label>
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100/80 p-1">
            {statusTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatus(tab.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                  status === tab.key
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        ) : null}

        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
          {visible.length ? (
            <div className="divide-y divide-slate-100">
              {visible.map((item) => (
                <button
                  key={item.query_id}
                  type="button"
                  onClick={() => onOpen(item.query_id)}
                  className="group flex w-full flex-col gap-3 px-5 py-4 text-left transition-colors hover:bg-teal-50/40 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-900 group-hover:text-teal-900">
                      {item.question}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock3 className="h-3.5 w-3.5 text-slate-400" />
                        {new Date(item.created_at).toLocaleString("zh-CN")}
                      </span>
                      {item.elapsed_ms ? (
                        <span className="tabular-nums">
                          耗时 {(item.elapsed_ms / 1000).toFixed(1)} 秒
                        </span>
                      ) : null}
                      {item.retry_count > 0 ? (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                          修复 {item.retry_count} 次
                        </span>
                      ) : null}
                      {item.review_status !== "not_requested" ? (
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-700">
                          {item.review_status === "reviewed" ? "已人工复核" : "审核队列中"}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={item.status} />
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-400 transition-all group-hover:bg-teal-600 group-hover:text-white">
                      <ArrowUpRight className="h-4 w-4" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
                <HistoryIcon className="h-6 w-6" />
              </span>
              <p className="mt-3 text-sm font-medium text-slate-700">暂无符合条件的查询记录</p>
              <p className="mt-1 text-xs text-slate-400">
                在“智能问数”工作台发起查询后，所有执行轨迹将自动保存在这里
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  accent
}: {
  icon: typeof Clock3;
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <div className="flex items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${accent}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div>
        <div className="text-xs font-medium text-slate-500">{label}</div>
        <div className="mt-0.5 text-xl font-bold text-slate-900 tabular-nums">{value}</div>
      </div>
    </div>
  );
}
