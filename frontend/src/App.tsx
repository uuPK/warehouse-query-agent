import {
  BarChart3,
  Clock3,
  Cpu,
  Database,
  History,
  Menu,
  MessageSquareText,
  Package,
  ShieldCheck,
  X
} from "lucide-react";
import { useEffect, useState } from "react";

import { getHealth, getLLMStatus } from "./api/client";
import { EvaluationCenter } from "./pages/EvaluationCenter";
import { HistoryPage } from "./pages/HistoryPage";
import { MetadataPage } from "./pages/MetadataPage";
import { QueryWorkbench } from "./pages/QueryWorkbench";
import type { HealthStatus, LLMStatus } from "./types/query";

type PageKey = "query" | "metadata" | "evaluation" | "history";
const activeRunStorageKey = "warehouse-query-agent-active-run-id";

const navItems = [
  {
    key: "query" as const,
    label: "智能问数",
    desc: "库存复核与出入库分析",
    icon: MessageSquareText
  },
  {
    key: "history" as const,
    label: "查询历史",
    desc: "回溯执行轨迹与导出",
    icon: History
  },
  {
    key: "metadata" as const,
    label: "元数据中心",
    desc: "表结构、指标与业务口径",
    icon: Database
  },
  {
    key: "evaluation" as const,
    label: "评测与复核",
    desc: "基准回归与人工裁定",
    icon: BarChart3
  }
];

export default function App() {
  const [page, setPage] = useState<PageKey>("query");
  const [activeRunId, setActiveRunIdState] = useState<string | null>(() =>
    window.localStorage.getItem(activeRunStorageKey)
  );
  const [prefillQuestion, setPrefillQuestion] = useState<string | null>(null);
  const [mobileNav, setMobileNav] = useState(false);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [llmStatus, setLlmStatus] = useState<LLMStatus | null>(null);

  useEffect(() => {
    void getHealth().then(setHealth).catch(() => undefined);
    void getLLMStatus().then(setLlmStatus).catch(() => undefined);
  }, []);

  function navigate(next: PageKey) {
    setPage(next);
    setMobileNav(false);
  }

  function setActiveRunId(queryId: string | null) {
    setActiveRunIdState(queryId);
    if (queryId) window.localStorage.setItem(activeRunStorageKey, queryId);
    else window.localStorage.removeItem(activeRunStorageKey);
  }

  function openQuestionInWorkbench(question: string) {
    setActiveRunId(null);
    setPrefillQuestion(question);
    navigate("query");
  }

  const content =
    page === "query" ? (
      <QueryWorkbench
        activeRunId={activeRunId}
        onRunChange={setActiveRunId}
        asOfTime={health?.as_of_time ?? "2026-12-08 10:00"}
        prefillQuestion={prefillQuestion}
        onPrefillConsumed={() => setPrefillQuestion(null)}
      />
    ) : page === "history" ? (
      <HistoryPage
        onOpen={(queryId) => {
          setActiveRunId(queryId);
          navigate("query");
        }}
      />
    ) : page === "metadata" ? (
      <MetadataPage onTryQuestion={openQuestionInWorkbench} />
    ) : (
      <EvaluationCenter />
    );

  return (
    <div className="min-h-screen bg-surface text-ink">
      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-slate-800 bg-sidebar px-4 text-white lg:hidden">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-teal-400 to-teal-600 text-white shadow-sm">
            <Package className="h-5 w-5" />
          </span>
          <div>
            <div className="text-sm font-semibold tracking-tight">仓储智能问数助手</div>
            <div className="text-[11px] text-slate-400">可信仓储 BI · 模拟数据</div>
          </div>
        </div>
        <button
          type="button"
          title="打开导航"
          onClick={() => setMobileNav((open) => !open)}
          className="grid h-9 w-9 place-items-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          {mobileNav ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      <aside
        className={`${
          mobileNav ? "block" : "hidden"
        } fixed inset-x-0 top-16 z-30 border-b border-slate-800 bg-sidebar text-slate-200 lg:inset-y-0 lg:left-0 lg:top-0 lg:flex lg:w-64 lg:flex-col lg:border-b-0 lg:border-r`}
      >
        <div className="hidden items-center gap-3 border-b border-slate-800/90 px-5 py-5 lg:flex">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-teal-400 to-teal-600 text-white shadow-md shadow-teal-950/50">
            <Package className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold tracking-tight text-white">
              仓储智能问数助手
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Trustworthy Warehouse BI
            </div>
          </div>
        </div>

        <nav className="grid grid-cols-2 gap-1.5 p-3 lg:flex-1 lg:block lg:space-y-1.5 lg:p-3.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = page === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigate(item.key)}
                className={`group relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-all ${
                  active
                    ? "bg-teal-500/15 text-white ring-1 ring-teal-400/30"
                    : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                }`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-teal-400"
                  />
                ) : null}
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? "text-teal-400" : "text-slate-400 group-hover:text-slate-200"
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.label}</span>
                  <span className="hidden truncate text-[11px] text-slate-400 lg:block">
                    {item.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="hidden space-y-2.5 border-t border-slate-800/90 p-4 lg:block">
          <div className="rounded-xl bg-slate-800/60 p-3 ring-1 ring-slate-700/60">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-3.5 w-3.5 text-teal-400" />
                业务参考时钟
              </span>
              <span className="h-2 w-2 rounded-full bg-emerald-400" title="服务正常" />
            </div>
            <div className="mt-1.5 font-mono text-xs font-semibold text-white tabular-nums">
              {health?.as_of_time ?? "2026-12-08 10:00"}
            </div>
            <div className="mt-2 flex items-center gap-1.5 border-t border-slate-700/60 pt-2 text-[11px] text-slate-400">
              <Cpu className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span className="truncate">
                {llmStatus?.api_key_configured
                  ? `${llmStatus.provider} · ${llmStatus.model}`
                  : "模型密钥未配置"}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 px-1 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal-400" />
            <span>只读查询护栏 · 全链路可审计</span>
          </div>
        </div>
      </aside>

      <main className="min-h-screen lg:ml-64">{content}</main>
    </div>
  );
}
