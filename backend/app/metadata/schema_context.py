from __future__ import annotations

from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.core.constants import METRIC_OUTPUT_ALIASES
from app.db.session import engine as default_engine
from app.metadata.retriever import MetadataRetriever
from app.schemas.query_plan import QueryPlan


class SchemaContextProvider:
    """Build a compact SQL generation context from PostgreSQL and metadata tables."""

    def __init__(self, engine: Engine | None = None) -> None:
        self.engine = engine or default_engine

    def load(
        self, query_plan: QueryPlan | None = None, question: str | None = None
    ) -> dict[str, Any]:
        try:
            with self.engine.connect() as connection:
                return self._load_from_database(connection, query_plan, question)
        except Exception as exc:
            return self._empty_context(
                source="unavailable",
                error=f"{type(exc).__name__}: {exc}",
            )

    def _load_from_database(
        self,
        connection: Connection,
        query_plan: QueryPlan | None,
        question: str | None,
    ) -> dict[str, Any]:
        physical_tables = self._load_physical_tables(connection)
        physical_columns = self._load_physical_columns(connection)
        table_metadata = self._load_table_metadata(connection)
        column_metadata = self._load_column_metadata(connection)
        metrics = self._load_metrics(connection)
        business_terms = self._load_business_terms(connection)
        join_relationships = self._load_join_relationships(connection)
        examples = self._load_question_examples(connection)
        reference_date = self._load_reference_date(connection)
        retrieval = MetadataRetriever(connection).retrieve(
            question=question, query_plan=query_plan
        )
        selected_table_names = set(retrieval.table_names)
        selected_table_names.update(self._required_semantic_tables(question, query_plan))
        selected_metric_codes = set(retrieval.metric_codes)
        selected_terms = set(retrieval.business_terms)
        selected_examples = {
            row.get("question")
            for row in retrieval.matched_question_examples
            if isinstance(row.get("question"), str)
        }
        selected_join_pairs = {
            (
                row.get("left_table"),
                row.get("left_column"),
                row.get("right_table"),
                row.get("right_column"),
            )
            for row in retrieval.matched_join_relationships
        }

        tables: list[dict[str, Any]] = []
        table_allowlist: set[str] = set()
        sensitive_columns: set[str] = set()
        allowed_columns_by_table: dict[str, list[str]] = {}

        for table in physical_tables:
            table_name = table["table_name"]
            if selected_table_names and table_name not in selected_table_names:
                continue

            key = (table["table_schema"], table["table_name"])
            metadata = table_metadata.get(key, {})
            columns = []
            for column in physical_columns.get(key, []):
                column_key = (*key, column["column_name"])
                column_meta = column_metadata.get(column_key, {})
                is_sensitive = bool(column_meta.get("is_sensitive", False))
                if is_sensitive:
                    sensitive_columns.add(column["column_name"])
                columns.append(
                    {
                        "name": column["column_name"],
                        "data_type": column["data_type"],
                        "display_name": column_meta.get("display_name", ""),
                        "description": column_meta.get("description", ""),
                        "semantic_type": column_meta.get("semantic_type"),
                        "is_dimension": bool(column_meta.get("is_dimension", False)),
                        "is_metric_source": bool(column_meta.get("is_metric_source", False)),
                        "is_sensitive": is_sensitive,
                    }
                )

            table_allowlist.add(table_name)
            allowed_columns_by_table[table_name] = [column["name"] for column in columns]
            tables.append(
                {
                    "schema": table["table_schema"],
                    "name": table_name,
                    "type": table["table_type"],
                    "display_name": metadata.get("display_name", ""),
                    "domain": metadata.get("domain", ""),
                    "grain": metadata.get("grain"),
                    "description": metadata.get("description", ""),
                    "columns": columns,
                }
            )

        selected_metrics = [
            metric
            for metric in metrics
            if not selected_metric_codes or metric.get("metric_code") in selected_metric_codes
        ]
        selected_business_terms = [
            term
            for term in business_terms
            if selected_terms and term.get("term") in selected_terms
        ]
        selected_join_relationships = [
            relationship
            for relationship in join_relationships
            if not selected_join_pairs
            or (
                relationship.get("left_table"),
                relationship.get("left_column"),
                relationship.get("right_table"),
                relationship.get("right_column"),
            )
            in selected_join_pairs
        ]
        selected_question_examples = [
            example
            for example in examples
            if not selected_examples or example.get("question") in selected_examples
        ]

        return {
            "version": "1.0",
            "source": "database",
            "query_intent": query_plan.intent if query_plan else None,
            "scenario": query_plan.scenario if query_plan else "warehouse_operations",
            "table_count": len(tables),
            "metric_count": len(selected_metrics),
            "retrieval": retrieval.to_context(),
            "tables": tables,
            "metrics": selected_metrics,
            "business_terms": selected_business_terms,
            "join_relationships": selected_join_relationships,
            "question_examples": selected_question_examples,
            "table_allowlist": sorted(table_allowlist),
            "sensitive_columns": sorted(sensitive_columns),
            "allowed_columns_by_table": allowed_columns_by_table,
            "semantic_contract": self._semantic_contract(
                table_allowlist, selected_metrics, sensitive_columns, reference_date
            ),
            "notes": [
                "Use only retrieved tables/views and columns listed in this context.",
                "The retrieval field explains why this metadata context was selected.",
                "For current per-order stock use mart.current_order_stock; for explicit times use mart.order_stock_history.",
                "Use mart.order_evidence for record-level deductions; never aggregate order-grain inventory across orders.",
            ],
        }

    @staticmethod
    def _required_semantic_tables(
        question: str | None, query_plan: QueryPlan | None
    ) -> set[str]:
        """Add the verified physical grain required by unambiguous business semantics."""
        if query_plan is None:
            return set()

        return set(query_plan.data_requirements.candidate_tables)

    def _load_physical_tables(self, connection: Connection) -> list[dict[str, Any]]:
        rows = connection.execute(
            text(
                """
                select table_schema, table_name, table_type
                from information_schema.tables
                where table_schema = 'mart'
                  and table_type in ('BASE TABLE', 'VIEW')
                order by table_type, table_name
                """
            )
        ).mappings()
        return [dict(row) for row in rows]

    def _load_physical_columns(
        self, connection: Connection
    ) -> dict[tuple[str, str], list[dict[str, Any]]]:
        rows = connection.execute(
            text(
                """
                select table_schema, table_name, column_name, data_type, ordinal_position
                from information_schema.columns
                where table_schema = 'mart'
                order by table_schema, table_name, ordinal_position
                """
            )
        ).mappings()

        columns_by_table: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for row in rows:
            key = (row["table_schema"], row["table_name"])
            columns_by_table.setdefault(key, []).append(dict(row))
        return columns_by_table

    def _load_table_metadata(
        self, connection: Connection
    ) -> dict[tuple[str, str], dict[str, Any]]:
        rows = self._safe_metadata_rows(
            connection,
            """
            select schema_name, table_name, display_name, domain, description, grain
            from metadata.table_metadata
            where is_active = true
            """,
        )
        return {
            (row["schema_name"], row["table_name"]): dict(row)
            for row in rows
        }

    def _load_column_metadata(
        self, connection: Connection
    ) -> dict[tuple[str, str, str], dict[str, Any]]:
        rows = self._safe_metadata_rows(
            connection,
            """
            select
                schema_name,
                table_name,
                column_name,
                display_name,
                description,
                semantic_type,
                is_dimension,
                is_metric_source,
                is_sensitive
            from metadata.column_metadata
            where is_active = true
            """,
        )
        return {
            (row["schema_name"], row["table_name"], row["column_name"]): dict(row)
            for row in rows
        }

    def _load_metrics(self, connection: Connection) -> list[dict[str, Any]]:
        rows = self._safe_metadata_rows(
            connection,
            """
            select
                metric_code,
                metric_name,
                description,
                formula,
                default_aggregation,
                grain,
                source_tables,
                required_filters
            from metadata.metric_metadata
            where is_active = true
            order by metric_code
            """,
        )
        return [dict(row) for row in rows]

    def _load_business_terms(self, connection: Connection) -> list[dict[str, Any]]:
        rows = self._safe_metadata_rows(
            connection,
            """
            select term, definition, synonyms, default_plan_fragment, clarification_required
            from metadata.business_terms
            where is_active = true
            order by term
            """,
        )
        return [dict(row) for row in rows]

    def _load_join_relationships(self, connection: Connection) -> list[dict[str, Any]]:
        rows = self._safe_metadata_rows(
            connection,
            """
            select
                left_schema,
                left_table,
                left_column,
                right_schema,
                right_table,
                right_column,
                relationship_type,
                description
            from metadata.join_relationships
            where is_active = true
            order by left_table, right_table
            """,
        )
        return [dict(row) for row in rows]

    def _load_question_examples(self, connection: Connection) -> list[dict[str, Any]]:
        rows = self._safe_metadata_rows(
            connection,
            """
            select question, difficulty, expected_query_plan, expected_sql, tags
            from metadata.question_examples
            where is_active = true
            order by id
            """,
        )
        return [dict(row) for row in rows]

    def _load_reference_date(self, connection: Connection) -> str | None:
        try:
            row = connection.execute(
                text("select as_of_time::text as reference_date from mart.demo_clock")
            ).mappings().first()
            return row["reference_date"] if row and row["reference_date"] else None
        except Exception:
            return None

    @staticmethod
    def _semantic_contract(
        table_allowlist: set[str],
        metrics: list[dict[str, Any]],
        sensitive_columns: set[str],
        reference_date: str | None,
    ) -> dict[str, Any]:
        """Explicit execution rules that prevent an LLM from guessing table semantics."""
        return {
            "rules": [
                "Use mart.demo_clock.as_of_time (Beijing local naive timestamp) for current and relative-time questions.",
                "At a historical instant select effective_from <= t AND t < effective_to (half-open interval [effective_from, effective_to)).",
                "Use order_stock_history for explicit historical times and current_order_stock for now.",
                "For '近七天' / '最近7天', use the 7 inclusive calendar days ending on as_of_time::date: occurred_at >= date_trunc('day', as_of_time) - interval '6 days' AND occurred_at < date_trunc('day', as_of_time) + interval '1 day' (e.g. 2026-12-08 maps to 2026-12-02 through 2026-12-08).",
                "Both stock views use registered order demand. For a requested demand override recalculate shortage only when available_qty is known.",
                "NULL means data_missing or data_conflict. Preserve review_status ('sufficient', 'shortage', 'data_missing', 'data_conflict') and never replace unknown quantities with zero.",
                "Quantities in order-grain views must not be summed across orders as physical warehouse stock.",
                "Use stock_movement for flows: direction is 'in' or 'out', quantities are positive pieces.",
                "In mart.order_evidence, record_type uses Chinese values: '冻结', '本单预留', '其他订单预留', '账面快照', '覆盖记录'. For deduction breakdowns filter record_type IN ('冻结','其他订单预留','本单预留').",
            ],
            "metric_formulas": {m["metric_code"]: m.get("formula") for m in metrics},
            "metric_output_aliases": dict(METRIC_OUTPUT_ALIASES),
            "as_of_time": reference_date,
            "reference_date": reference_date,
            "timezone": "Asia/Shanghai (naive local timestamp)",
            "sensitive_columns_never_select": sorted(sensitive_columns),
        }

    def _safe_metadata_rows(
        self, connection: Connection, sql: str
    ) -> list[dict[str, Any]]:
        try:
            rows = connection.execute(text(sql)).mappings()
            return [dict(row) for row in rows]
        except Exception:
            return []

    def _empty_context(self, source: str, error: str | None = None) -> dict[str, Any]:
        context: dict[str, Any] = {
            "version": "1.0",
            "source": source,
            "table_count": 0,
            "metric_count": 0,
            "retrieval": {
                "strategy": "structured_keyword_retrieval",
                "keywords": [],
                "table_names": [],
                "metric_codes": [],
                "business_terms": [],
                "confidence": 0.0,
            },
            "tables": [],
            "metrics": [],
            "business_terms": [],
            "join_relationships": [],
            "question_examples": [],
            "table_allowlist": [],
            "sensitive_columns": [],
            "allowed_columns_by_table": {},
            "notes": [],
        }
        if error:
            context["error"] = error
        return context
