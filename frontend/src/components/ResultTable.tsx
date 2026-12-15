import { flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { Inbox } from "lucide-react";
import { useMemo } from "react";

import {
  directionLabels,
  getColumnLabel,
  isQuantityColumn,
  recordTypeMeta,
  reviewStatusMeta
} from "../lib/labels";

export function ResultTable({ rows }: { rows: Array<Record<string, unknown>> }) {
  const keys = useMemo(() => {
    const ordered: string[] = [];
    rows.forEach((row) => {
      Object.keys(row).forEach((key) => {
        if (!ordered.includes(key)) ordered.push(key);
      });
    });
    return ordered;
  }, [rows]);

  const numericCols = useMemo(() => {
    const set = new Set<string>();
    keys.forEach((key) => {
      if (
        isQuantityColumn(key) ||
        rows.some((row) => typeof row[key] === "number")
      ) {
        set.add(key);
      }
    });
    return set;
  }, [keys, rows]);

  const columns = useMemo(
    () =>
      keys.map((key) => ({
        accessorKey: key,
        header: () => {
          const zh = getColumnLabel(key);
          return (
            <div className={numericCols.has(key) ? "text-right" : "text-left"}>
              <div className="text-xs font-semibold text-slate-700">{zh}</div>
              {zh !== key ? (
                <div className="font-mono text-[10px] font-normal text-slate-400">{key}</div>
              ) : null}
            </div>
          );
        },
        cell: ({ getValue }: { getValue: () => unknown }) => renderCell(key, getValue())
      })),
    [keys, numericCols]
  );

  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() });

  if (!rows.length) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 py-12 text-center">
        <Inbox className="h-6 w-6 text-slate-400" />
        <p className="mt-2 text-sm font-medium text-slate-600">查询已完成，未返回匹配记录</p>
        <p className="mt-1 text-xs text-slate-400">可调整筛选条件或核对业务时点</p>
      </div>
    );
  }

  return (
    <div className="max-h-[440px] overflow-auto rounded-xl border border-slate-200/90 bg-white shadow-sm">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th
                  key={header.id}
                  className="whitespace-nowrap border-b border-slate-200 px-4 py-2.5"
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-slate-100">
          {table.getRowModel().rows.map((row, idx) => (
            <tr
              key={row.id}
              className={`transition-colors hover:bg-teal-50/40 ${
                idx % 2 === 1 ? "bg-slate-50/40" : "bg-white"
              }`}
            >
              {row.getVisibleCells().map((cell) => {
                const isNum = numericCols.has(cell.column.id);
                return (
                  <td
                    key={cell.id}
                    className={`max-w-80 whitespace-nowrap px-4 py-3 text-slate-700 ${
                      isNum ? "text-right tabular-nums" : "text-left"
                    }`}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderCell(column: string, value: unknown) {
  if (value === null || value === undefined) {
    return (
      <span
        title="数据缺失或存在冲突，严格保留空值（非零）"
        className="inline-flex items-center rounded-md bg-rose-50 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-600 ring-1 ring-rose-200/80"
      >
        NULL · 未知
      </span>
    );
  }

  if (column === "review_status" && typeof value === "string") {
    const meta = reviewStatusMeta[value];
    if (meta) {
      return (
        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.className}`}>
          {meta.label}
          <span className="ml-1 font-mono text-[10px] opacity-70">{value}</span>
        </span>
      );
    }
  }

  if (column === "record_type" && typeof value === "string") {
    const cls = recordTypeMeta[value] ?? "bg-slate-100 text-slate-700";
    return (
      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>
        {value}
      </span>
    );
  }

  if ((column === "direction" || column === "kind" || column === "feed") && typeof value === "string") {
    const zh = directionLabels[value];
    if (zh) {
      return (
        <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
          {zh}
          <span className="ml-1 font-mono text-[10px] text-slate-400">{value}</span>
        </span>
      );
    }
  }

  if (typeof value === "boolean") {
    return (
      <span
        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
          value ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
        }`}
      >
        {value ? "是" : "否"}
      </span>
    );
  }

  if (typeof value === "number") {
    const formatted = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(value);
    const emphasis =
      column === "shortage_qty" && value > 0
        ? "font-semibold text-amber-700"
        : column === "available_qty"
          ? "font-semibold text-teal-700"
          : "font-medium text-slate-800";
    return <span className={`tabular-nums ${emphasis}`}>{formatted}</span>;
  }

  if (column === "order_no" || column === "sku" || column === "warehouse_code" || column === "record_id" || column === "movement_id") {
    return <span className="font-mono text-xs font-semibold text-slate-800">{String(value)}</span>;
  }

  if (typeof value === "object") {
    return <span className="font-mono text-xs text-slate-600">{JSON.stringify(value)}</span>;
  }

  return <span>{String(value)}</span>;
}
