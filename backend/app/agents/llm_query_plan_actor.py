import json
from dataclasses import dataclass
from textwrap import dedent
from typing import Any, Literal

from app.agents.query_plan_actor import RuleBasedQueryPlanActor
from app.llm.json_parser import extract_json_object
from app.llm.protocols import SupportsLLMComplete
from app.llm.schemas import LLMMessage
from app.schemas.query_plan import QueryPlan
from app.schemas.review import ReviewDecision

ActorSource = Literal["llm", "rule_fallback"]


@dataclass(slots=True)
class QueryPlanBuildResult:
    plan: QueryPlan
    source: ActorSource
    repair_attempt: int = 0
    llm_error: str | None = None
    llm_raw_response: str | None = None
    llm_model: str | None = None
    llm_provider: str | None = None


class LLMQueryPlanActor:
    """Build QueryPlan with an LLM, falling back to the deterministic actor."""

    def __init__(
        self,
        llm_service: SupportsLLMComplete | None,
        fallback_actor: RuleBasedQueryPlanActor | None = None,
    ) -> None:
        self.llm_service = llm_service
        self.fallback_actor = fallback_actor or RuleBasedQueryPlanActor()

    async def build(
        self,
        question: str,
        fallback_plan: QueryPlan | None = None,
        previous_plan: QueryPlan | None = None,
        critic_feedback: list[ReviewDecision] | None = None,
        metadata_context: dict[str, Any] | None = None,
        repair_attempt: int = 0,
    ) -> QueryPlanBuildResult:
        fallback = fallback_plan or previous_plan or self.fallback_actor.build(question)
        if self.llm_service is None:
            return QueryPlanBuildResult(
                plan=fallback,
                source="rule_fallback",
                repair_attempt=repair_attempt,
                llm_error="LLM service is not available or API key is not configured.",
            )

        try:
            response = await self.llm_service.complete(
                messages=self._build_messages(
                    question,
                    previous_plan,
                    critic_feedback,
                    metadata_context=metadata_context,
                ),
                temperature=0.0,
                max_tokens=3000,
                response_format={"type": "json_object"},
            )
            data = extract_json_object(response.content)
            plan = QueryPlan.model_validate(data)
            if plan.question != question:
                plan = plan.model_copy(update={"question": question})
            return QueryPlanBuildResult(
                plan=plan,
                source="llm",
                repair_attempt=repair_attempt,
                llm_raw_response=response.content,
                llm_model=response.model,
                llm_provider=response.provider,
            )
        except Exception as exc:
            return QueryPlanBuildResult(
                plan=fallback,
                source="rule_fallback",
                repair_attempt=repair_attempt,
                llm_error=f"{type(exc).__name__}: {exc}",
            )

    def _build_messages(
        self,
        question: str,
        previous_plan: QueryPlan | None,
        critic_feedback: list[ReviewDecision] | None,
        metadata_context: dict[str, Any] | None = None,
    ) -> list[LLMMessage]:
        schema = json.dumps(QueryPlan.model_json_schema(), ensure_ascii=False)
        metadata_json = json.dumps(
            self._metadata_summary(metadata_context or {}),
            ensure_ascii=False,
            indent=2,
        )
        repair_context = ""
        if previous_plan is not None and critic_feedback:
            previous_plan_json = json.dumps(
                previous_plan.model_dump(mode="json", exclude_none=True),
                ensure_ascii=False,
                indent=2,
            )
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

                上一版 QueryPlan：
                {previous_plan_json}

                Critic 反馈：
                {feedback_json}

                当前任务模式：根据 critic 反馈修复上一版计划。
                修复要求：
                - 优先修复 failed feedback 中指出的字段、粒度、口径或安全问题。
                - 不要删除用户明示条件。
                - 不要为了通过审核而把明确条件改成澄清问题。
                - 如果 critic 指出业务口径被擅自猜测，应改为 needs_clarification。
                """
            )

        user_prompt = dedent(
            f"""
            用户问题：
            {question}
            {repair_context}

            Retrieved metadata context：
            {metadata_json}

            元数据使用要求：
            - metadata context 是已召回的业务证据，只能把其中存在的指标、业务词、表或字段写入 metadata_ref。
            - 如果用户使用了模糊业务词，而 metadata context 未给出明确口径，应返回 needs_clarification。
            - 如果 business_terms 中 clarification_required=true，且用户尚未在原问题或“用户已明确”中给出对应参数，应返回 needs_clarification；一旦用户已提供对应参数，应直接生成 ready 计划。
            - 澄清字段名（clarifications[].field）应优先使用元数据中的标准英文参数/列名（如 order_no、threshold 等），避免随意变更字段名。
            - 若用户未显式指定查询时点或范围维度，默认采用数据库当前参考时钟（mart.demo_clock.as_of_time）与目标视图/表的自然粒度，不要对可默认项发起多余追问。
            - 不要编造 metadata context 中不存在的 metric_code、field_code、table、column 或 join_path。

            QueryPlan JSON Schema：
            {schema}

            输出要求：
            - 只输出一个合法 JSON object。
            - 不要输出 Markdown、解释、SQL、注释或额外文本。
            - JSON 必须能被 QueryPlan schema 校验通过。
            """
        ).strip()

        return [
            LLMMessage(role="system", content=_QUERY_PLAN_ACTOR_SYSTEM_PROMPT),
            LLMMessage(role="user", content=user_prompt),
        ]

    def _metadata_summary(self, metadata_context: dict[str, Any]) -> dict[str, Any]:
        retrieval = metadata_context.get("retrieval")
        tables = metadata_context.get("tables")
        metrics = metadata_context.get("metrics")
        business_terms = metadata_context.get("business_terms")
        examples = metadata_context.get("question_examples")
        return {
            "source": metadata_context.get("source"),
            "error": metadata_context.get("error"),
            "retrieval": retrieval if isinstance(retrieval, dict) else {},
            "table_allowlist": metadata_context.get("table_allowlist", []),
            "tables": self._compact_items(tables, ("name", "display_name", "domain", "grain")),
            "metrics": self._compact_items(
                metrics,
                (
                    "metric_code",
                    "metric_name",
                    "description",
                    "formula",
                    "grain",
                    "source_tables",
                    "required_filters",
                ),
            ),
            "business_terms": self._compact_items(
                business_terms,
                (
                    "term",
                    "definition",
                    "synonyms",
                    "default_plan_fragment",
                    "clarification_required",
                ),
            ),
            "question_examples": self._compact_items(
                examples, ("question", "difficulty", "expected_query_plan", "tags")
            ),
        }

    def _compact_items(
        self, value: object, keys: tuple[str, ...], limit: int = 8
    ) -> list[dict[str, Any]]:
        if not isinstance(value, list):
            return []
        compacted: list[dict[str, Any]] = []
        for item in value[:limit]:
            if not isinstance(item, dict):
                continue
            compacted.append({key: item.get(key) for key in keys if key in item})
        return compacted


_QUERY_PLAN_ACTOR_SYSTEM_PROMPT = dedent(
    """
    你是仓储问数工作台的 QueryPlan Actor，输出匹配给定 JSON Schema 的结构化计划。选择 warehouse_operations 场景。根据仓库、商品、订单、库存口径、时间、阈值、粒度和分组组织计划。单单复核使用订单粒度，报表按用户要求分组，账面库存不可在多张订单间加总。未指定时点时默认使用数据库参考时钟，近七天指含参考日期在内的最近 7 个自然日。保留订单编号、明确日期、需求覆盖值、排序与筛选。仅在核心业务参数缺失且无法按默认口径推断（如指代“本单”但未给订单号，或命中需澄清的模糊业务词且未给阈值）时发起具体澄清，使用标准字段名并设 plan_status=needs_clarification。用户已经补充的条件优先，补充完整后直接设为 ready，避免冗余二次追问。只使用给出的元数据引用，输出只读、安全且有行数限制的计划。
    """
).strip()
