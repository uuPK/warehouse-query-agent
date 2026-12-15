import {
  ArrowRight,
  BookOpen,
  Columns3,
  Database,
  GitBranch,
  Library,
  Play,
  Ruler,
  Search,
  Tags,
  X
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  getMetadataOverview,
  getMetadataTable,
  listMetadataExamples,
  listMetadataJoins,
  listMetadataMetrics,
  listMetadataTables,
  listMetadataTerms
} from "../api/client";
import {
  aggregationLabels,
  difficultyMeta,
  grainLabels,
  relationshipLabels
} from "../lib/labels";
import type {
  MetadataBusinessTerm,
  MetadataJoin,
  MetadataMetric,
  MetadataOverview,
  MetadataQuestionExample,
  MetadataTable,
  MetadataTableDetail
} from "../types/query";

type TabKey = "tables" | "metrics" | "terms" | "joins" | "examples";
const tabs: Array<{ key: TabKey; label: string; icon: typeof Database }> = [
  { key: "tables", label: "数据表与视图", icon: Database },
  { key: "metrics", label: "核心指标", icon: Ruler },
  { key: "terms", label: "业务术语", icon: Tags },
  { key: "joins", label: "关联路径", icon: GitBranch },
  { key: "examples", label: "问法样例", icon: Library }
];

export function MetadataPage({
  onTryQuestion
}: {
  onTryQuestion?: (question: string) => void;
}) {
  const [overview, setOverview] = useState<MetadataOverview | null>(null);
  const [tables, setTables] = useState<MetadataTable[]>([]);
  const [metrics, setMetrics] = useState<MetadataMetric[]>([]);
  const [terms, setTerms] = useState<MetadataBusinessTerm[]>([]);
  const [joins, setJoins] = useState<MetadataJoin[]>([]);
  const [examples, setExamples] = useState<MetadataQuestionExample[]>([]);
  const [tab, setTab] = useState<TabKey>("tables");
  const [search, setSearch] = useState("");
  const [selectedTable, setSelectedTable] = useState<MetadataTableDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      getMetadataOverview(),
      listMetadataTables(),
      listMetadataMetrics(),
      listMetadataTerms(),
      listMetadataJoins(),
      listMetadataExamples()
    ])
      .then(([nextOverview, nextTables, nextMetrics, nextTerms, nextJoins, nextExamples]) => {
        setOverview(nextOverview);
        setTables(nextTables);
        setMetrics(nextMetrics);
        setTerms(nextTerms);
        setJoins(nextJoins);
        setExamples(nextExamples);
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  const filtered = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    if (!normalized) return { tables, metrics, terms };
    const matches = (value: string) => value.toLowerCase().includes(normalized);
    return {
      tables: tables.filter((item) =>
        matches(`${item.table_name} ${item.display_name} ${item.domain} ${item.description}`)
      ),
      metrics: metrics.filter((item) =>
        matches(`${item.metric_code} ${item.metric_name} ${item.description} ${item.formula}`)
      ),
      terms: terms.filter((item) =>
        matches(`${item.term} ${item.definition} ${item.synonyms.join(" ")}`)
      )
    };
  }, [metrics, search, tables, terms]);

  async function openTable(table: MetadataTable) {
    try {
      setError("");
      setSelectedTable(await getMetadataTable(table.table_name));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法读取表详情");
    }
  }

  const statItems = [
    { label: "数据表 / 视图", value: overview?.table_count, icon: Database, tone: "bg-teal-50 text-teal-600" },
    { label: "受管字段", value: overview?.column_count, icon: Columns3, tone: "bg-sky-50 text-sky-600" },
    { label: "核心指标", value: overview?.metric_count, icon: Ruler, tone: "bg-emerald-50 text-emerald-600" },
    { label: "业务术语", value: overview?.term_count, icon: Tags, tone: "bg-amber-50 text-amber-600" },
    { label: "关联路径", value: overview?.join_count, icon: GitBranch, tone: "bg-violet-50 text-violet-600" },
    { label: "问法样例", value: overview?.example_count, icon: Library, tone: "bg-rose-50 text-rose-600" }
  ];

  return (
    <div className="min-h-screen bg-surface px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">元数据中心</h1>
          <p className="mt-1 text-sm text-slate-500">
            统一管理仓储表结构、核心指标口径、业务术语与受控关联路径，作为 Agent 规划与 SQL 审核的唯一事实源。
          </p>
        </header>

        <section className="mt-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {statItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card"
              >
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${item.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="mt-3 text-2xl font-bold text-slate-900 tabular-nums">
                  {item.value ?? "--"}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">{item.label}</div>
              </div>
            );
          })}
        </section>

        <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex overflow-x-auto">
              <div className="flex min-w-max gap-1 rounded-xl bg-slate-100/80 p-1">
                {tabs.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setTab(item.key);
                        setSelectedTable(null);
                      }}
                      className={`inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-all ${
                        active
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${active ? "text-teal-600" : ""}`} />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {(["tables", "metrics", "terms"] as TabKey[]).includes(tab) ? (
              <label className="flex h-9 items-center gap-2 rounded-xl bg-slate-50 px-3 text-slate-400 ring-1 ring-slate-200/80 focus-within:bg-white focus-within:ring-teal-500">
                <Search className="h-4 w-4" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索名称、口径或说明..."
                  className="w-56 border-0 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 outline-none"
                />
              </label>
            ) : null}
          </div>

          {error ? (
            <p className="border-b border-rose-200 bg-rose-50 px-5 py-2.5 text-sm text-rose-700">
              {error}
            </p>
          ) : null}

          {tab === "tables" ? (
            <TableCatalog
              items={filtered.tables}
              selected={selectedTable?.table_name}
              onOpen={openTable}
            />
          ) : null}
          {tab === "metrics" ? <MetricCatalog items={filtered.metrics} /> : null}
          {tab === "terms" ? <TermCatalog items={filtered.terms} /> : null}
          {tab === "joins" ? <JoinCatalog items={joins} /> : null}
          {tab === "examples" ? (
            <ExampleCatalog items={examples} onTryQuestion={onTryQuestion} />
          ) : null}
        </section>

        {selectedTable ? (
          <TableDetail table={selectedTable} onClose={() => setSelectedTable(null)} />
        ) : null}
      </div>
    </div>
  );
}

function TableCatalog({
  items,
  selected,
  onOpen
}: {
  items: MetadataTable[];
  selected?: string;
  onOpen: (item: MetadataTable) => void;
}) {
  if (!items.length) return <Empty />;
  return (
    <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => {
        const isSelected = selected === item.table_name;
        return (
          <button
            key={item.table_name}
            type="button"
            onClick={() => void onOpen(item)}
            className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
              isSelected
                ? "border-teal-400 bg-teal-50/50 ring-2 ring-teal-500/15"
                : "border-slate-200/80 bg-white hover:border-teal-300 hover:bg-slate-50/60"
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900 group-hover:text-teal-900">
                  {item.display_name}
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {item.domain}
                </span>
              </div>
              <div className="mt-1 font-mono text-xs text-teal-700">
                {item.schema_name}.{item.table_name}
              </div>
              <p className="mt-2.5 text-xs leading-5 text-slate-500">{item.description}</p>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
              <span className="tabular-nums">{item.column_count} 个字段</span>
              <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                查看结构 <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function MetricCatalog({ items }: { items: MetadataMetric[] }) {
  if (!items.length) return <Empty />;
  return (
    <div className="grid gap-3 p-4 md:grid-cols-2">
      {items.map((item) => {
        const agg = item.default_aggregation
          ? aggregationLabels[item.default_aggregation] ?? item.default_aggregation
          : null;
        const grain = item.grain ? grainLabels[item.grain] ?? item.grain : null;
        return (
          <div
            key={item.metric_code}
            className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-4"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{item.metric_name}</h3>
                  <div className="mt-0.5 font-mono text-xs text-teal-700">{item.metric_code}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {agg ? (
                    <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-200/70">
                      {agg}
                    </span>
                  ) : null}
                  {grain ? (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                      {grain}
                    </span>
                  ) : null}
                </div>
              </div>
              <p className="mt-2.5 text-xs leading-5 text-slate-600">{item.description}</p>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
              <span className="text-[11px] text-slate-400">来源表：</span>
              {item.source_tables.map((tableName) => (
                <span
                  key={tableName}
                  className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                >
                  mart.{tableName}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TermCatalog({ items }: { items: MetadataBusinessTerm[] }) {
  if (!items.length) return <Empty />;
  return (
    <div className="grid gap-3 p-4 md:grid-cols-2">
      {items.map((item) => (
        <div
          key={item.term}
          className="rounded-xl border border-slate-200/80 bg-white p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{item.term}</h3>
            {item.clarification_required ? (
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                未指明时需澄清
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200/70">
                标准口径
              </span>
            )}
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-600">{item.definition}</p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
            <span className="text-[11px] text-slate-400">同义表达：</span>
            {item.synonyms.length ? (
              item.synonyms.map((syn) => (
                <span
                  key={syn}
                  className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                >
                  {syn}
                </span>
              ))
            ) : (
              <span className="text-xs text-slate-400">--</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function JoinCatalog({ items }: { items: MetadataJoin[] }) {
  if (!items.length) return <Empty />;
  return (
    <div className="divide-y divide-slate-100">
      {items.map((item) => (
        <div
          key={`${item.left_table}:${item.left_column}:${item.right_table}:${item.right_column}`}
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50/70"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-800">
              {item.left_table}.{item.left_column}
            </span>
            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-700 ring-1 ring-teal-200/80">
              {relationshipLabels[item.relationship_type] ?? item.relationship_type}
            </span>
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-800">
              {item.right_table}.{item.right_column}
            </span>
          </div>
          <span className="text-xs text-slate-400">{item.description}</span>
        </div>
      ))}
    </div>
  );
}

function ExampleCatalog({
  items,
  onTryQuestion
}: {
  items: MetadataQuestionExample[];
  onTryQuestion?: (question: string) => void;
}) {
  if (!items.length) return <Empty />;
  return (
    <div className="divide-y divide-slate-100">
      {items.map((item) => {
        const diff = difficultyMeta[item.difficulty] ?? {
          label: item.difficulty,
          className: "bg-slate-100 text-slate-700"
        };
        return (
          <div key={item.question} className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${diff.className}`}>
                  {diff.label}
                </span>
                {item.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              {onTryQuestion ? (
                <button
                  type="button"
                  onClick={() => onTryQuestion(item.question)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-600 hover:text-white"
                >
                  <Play className="h-3 w-3" />
                  在工作台试问
                </button>
              ) : null}
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900">{item.question}</p>
            {item.expected_sql ? (
              <pre className="mt-3 max-h-40 overflow-auto rounded-xl bg-slate-900 p-3.5 font-mono text-xs leading-6 text-slate-100">
                <code>{item.expected_sql}</code>
              </pre>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function TableDetail({ table, onClose }: { table: MetadataTableDetail; onClose: () => void }) {
  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-teal-200/90 bg-white shadow-card">
      <div className="flex items-center justify-between border-b border-slate-100 bg-teal-50/50 px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">{table.display_name}</h2>
            <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs text-teal-700 ring-1 ring-teal-200/80">
              {table.schema_name}.{table.table_name}
            </span>
          </div>
          {table.grain ? <p className="mt-1 text-xs text-slate-500">数据粒度：{table.grain}</p> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <X className="h-3.5 w-3.5" />
          关闭详情
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">字段名称</th>
              <th className="px-5 py-3 font-semibold">数据类型</th>
              <th className="px-5 py-3 font-semibold">业务口径说明</th>
              <th className="px-5 py-3 font-semibold">语义角色</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {table.columns.map((column) => (
              <tr key={column.column_name} className="hover:bg-slate-50/70">
                <td className="px-5 py-3">
                  <span className="font-mono text-xs font-semibold text-slate-900">
                    {column.column_name}
                  </span>
                  <span className="ml-2 text-xs text-slate-500">{column.display_name}</span>
                </td>
                <td className="px-5 py-3 font-mono text-xs text-slate-500">{column.data_type}</td>
                <td className="px-5 py-3 text-xs text-slate-600">{column.description}</td>
                <td className="px-5 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    {column.is_dimension ? (
                      <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                        维度
                      </span>
                    ) : null}
                    {column.is_metric_source ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        指标源
                      </span>
                    ) : null}
                    {column.is_sensitive ? (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                        敏感字段
                      </span>
                    ) : null}
                    {!column.is_dimension && !column.is_metric_source && !column.is_sensitive ? (
                      <span className="text-xs text-slate-400">--</span>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Empty() {
  return (
    <div className="flex flex-col items-center justify-center p-12 text-center text-sm text-slate-400">
      <BookOpen className="h-6 w-6" />
      <p className="mt-2">没有匹配的元数据记录</p>
    </div>
  );
}
