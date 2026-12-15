import json
from dataclasses import dataclass
from textwrap import dedent
from typing import Any, Literal

from app.llm.json_parser import extract_json_object
from app.llm.protocols import SupportsLLMComplete
from app.llm.schemas import LLMMessage
from app.schemas.query_plan import QueryPlan
from app.schemas.review import ReviewDecision
from app.schemas.sql import SQLDraft

SQLActorSource = Literal["llm", "rule_fallback", "failed"]


@dataclass(slots=True)
class SQLBuildResult:
    draft: SQLDraft | None
    source: SQLActorSource
    repair_attempt: int = 0
    llm_error: str | None = None
    llm_raw_response: str | None = None
    llm_model: str | None = None
    llm_provider: str | None = None


class LLMSQLActor:
    """Generate PostgreSQL SELECT SQL from an approved QueryPlan."""

    def __init__(self, llm_service: SupportsLLMComplete | None) -> None:
        self.llm_service = llm_service

    async def build(
        self,
        question: str,
        query_plan: QueryPlan,
        metadata_context: dict[str, Any] | None = None,
        previous_sql: str | None = None,
        critic_feedback: list[ReviewDecision] | None = None,
        repair_attempt: int = 0,
    ) -> SQLBuildResult:
        if self.llm_service is None:
            return SQLBuildResult(
                draft=None,
                source="failed",
                repair_attempt=repair_attempt,
                llm_error="LLM service is required for SQL generation.",
            )

        try:
            response = await self.llm_service.complete(
                messages=self._build_messages(
                    question=question,
                    query_plan=query_plan,
                    metadata_context=metadata_context or {},
                    previous_sql=previous_sql,
                    critic_feedback=critic_feedback,
                ),
                temperature=0.0,
                max_tokens=2600,
                response_format={"type": "json_object"},
            )
            data = extract_json_object(response.content)
            draft = SQLDraft.model_validate(data)
            return SQLBuildResult(
                draft=draft,
                source="llm",
                repair_attempt=repair_attempt,
                llm_raw_response=response.content,
                llm_model=response.model,
                llm_provider=response.provider,
            )
        except Exception as exc:
            return SQLBuildResult(
                draft=None,
                source="failed",
                repair_attempt=repair_attempt,
                llm_error=f"{type(exc).__name__}: {exc}",
            )

    def _build_messages(
        self,
        question: str,
        query_plan: QueryPlan,
        metadata_context: dict[str, Any],
        previous_sql: str | None,
        critic_feedback: list[ReviewDecision] | None,
    ) -> list[LLMMessage]:
        draft_schema = json.dumps(SQLDraft.model_json_schema(), ensure_ascii=False)
        query_plan_json = json.dumps(
            query_plan.model_dump(mode="json", exclude_none=True),
            ensure_ascii=False,
            indent=2,
        )
        metadata_json = json.dumps(metadata_context, ensure_ascii=False, indent=2)

        repair_context = ""
        if previous_sql and critic_feedback:
            feedback_json = json.dumps(
                [
                    feedback.model_dump(mode="json", exclude_none=True)
                    for feedback in critic_feedback
                ],
                ensure_ascii=False,
                indent=2,
            )
            repair_context = dedent(
                f"""

                上一版 SQL：
                {previous_sql}

                SQL review feedback：
                {feedback_json}

                当前任务模式：根据 SQL review feedback 修复上一版 SQL。
                修复要求：
                - 优先修复 hard guardrail 或 SQLCritic 指出的失败项。
                - 不要删除 QueryPlan 中明确要求的指标、过滤、时间窗口、粒度和输出字段。
                - 不要为通过审核而弱化 WHERE 条件或放大返回范围。
                - 必须继续使用 metadata context 中的真实表、真实字段和 join 路径。
                """
            )

        user_prompt = dedent(
            f"""
            用户问题：
            {question}

            已审核通过的 QueryPlan：
            {query_plan_json}

            Metadata context，来自当前 PostgreSQL 与 metadata 表：
            {metadata_json}
            {repair_context}

            SQLDraft JSON Schema：
            {draft_schema}

            输出要求：
            - 只输出一个合法 JSON object。
            - JSON 必须能被 SQLDraft schema 校验通过。
            - sql 字段只能包含一条 PostgreSQL SELECT 查询。
            - 不要输出 Markdown、解释、注释或额外文本。
            """
        ).strip()

        return [
            LLMMessage(role="system", content=_SQL_ACTOR_SYSTEM_PROMPT),
            LLMMessage(role="user", content=user_prompt),
        ]


_SQL_ACTOR_SYSTEM_PROMPT = dedent(
    """
    你是仓储 SQL Actor。根据批准的 QueryPlan 和元数据生成单条 PostgreSQL SELECT，显式列出字段，添加不超过上限的 LIMIT。只访问 table_allowlist 和字段清单中的 mart 对象。严格执行 semantic_contract，以 reference_date / demo_clock 解释相对时间，优先读取经核验的业务视图。明细保留相应的仓库编码、订单号、SKU 或记录编号；汇总按意图使用 GROUP BY，排名排序并设 LIMIT。当前订单复核选 current_order_stock，历史时点选 order_stock_history 并按有效区间过滤，扣减来源选 order_evidence 并过滤时点。优先使用标准列名 order_no、demand_qty、available_qty、shortage_qty、review_status。不同订单对应的账面量不能累加。缺失记录保留 NULL。需要替代需求量时仅在 available_qty 已知时重算缺口与结论。只返回符合 SQLDraft Schema 的 JSON。
    """
).strip()
