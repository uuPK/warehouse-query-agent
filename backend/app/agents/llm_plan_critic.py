import json
from dataclasses import dataclass
from textwrap import dedent
from typing import Any, Literal

from app.llm.json_parser import extract_json_object
from app.llm.protocols import SupportsLLMComplete
from app.llm.schemas import LLMMessage
from app.schemas.query_plan import QueryPlan
from app.schemas.review import ReviewDecision


CriticStatus = Literal["reviewed", "skipped"]


@dataclass(slots=True)
class LLMPlanCriticResult:
    status: CriticStatus
    decision: ReviewDecision | None = None
    llm_error: str | None = None
    llm_raw_response: str | None = None
    llm_model: str | None = None
    llm_provider: str | None = None


class LLMPlanCritic:
    """Semantic critic for QueryPlan after deterministic hard checks."""

    def __init__(self, llm_service: SupportsLLMComplete | None) -> None:
        self.llm_service = llm_service

    async def review(
        self,
        plan: QueryPlan,
        hard_checks: list[ReviewDecision],
        metadata_context: dict[str, Any] | None = None,
    ) -> LLMPlanCriticResult:
        if self.llm_service is None:
            return LLMPlanCriticResult(
                status="skipped",
                llm_error="LLM service is not available or API key is not configured.",
            )

        try:
            response = await self.llm_service.complete(
                messages=self._build_messages(plan, hard_checks, metadata_context),
                temperature=0.0,
                max_tokens=1800,
                response_format={"type": "json_object"},
            )
            data = extract_json_object(response.content)
            decision = ReviewDecision.model_validate(data)
            if decision.stage != "query_plan_review":
                decision = decision.model_copy(update={"stage": "query_plan_review"})
            return LLMPlanCriticResult(
                status="reviewed",
                decision=decision,
                llm_raw_response=response.content,
                llm_model=response.model,
                llm_provider=response.provider,
            )
        except Exception as exc:
            return LLMPlanCriticResult(
                status="skipped",
                llm_error=f"{type(exc).__name__}: {exc}",
            )

    def _build_messages(
        self,
        plan: QueryPlan,
        hard_checks: list[ReviewDecision],
        metadata_context: dict[str, Any] | None = None,
    ) -> list[LLMMessage]:
        review_schema = json.dumps(ReviewDecision.model_json_schema(), ensure_ascii=False)
        plan_json = json.dumps(
            plan.model_dump(mode="json", exclude_none=True),
            ensure_ascii=False,
            indent=2,
        )
        hard_review_json = json.dumps(
            [check.model_dump(mode="json", exclude_none=True) for check in hard_checks],
            ensure_ascii=False,
            indent=2,
        )
        metadata_json = json.dumps(
            self._metadata_summary(metadata_context or {}),
            ensure_ascii=False,
            indent=2,
        )
        user_prompt = dedent(
            f"""
            待审核 QueryPlan：
            {plan_json}

            已完成的硬条件审核：
            {hard_review_json}

            Retrieved metadata context：
            {metadata_json}

            元数据审核要求：
            - QueryPlan 的 metadata_ref、metric_code、field_code、candidate_tables 应尽量能在 metadata context 中找到依据。
            - 如果计划使用了 metadata context 中没有的具体指标、业务词、表或字段，且不是用户原文明确给出的，应判定 fabricated_metadata。
            - 如果命中的 business_terms 标记 clarification_required=true，且用户在原问题或“用户已明确”补充信息中尚未提供明确参数，但计划直接 ready，应判定 guessed_business_definition；若用户已明确补充对应参数，且默认时点与自然粒度清晰，应允许 ready，不要要求冗余二次追问。
            - 如果元数据召回置信度低，且用户问题依赖模糊业务词，应要求澄清或补充元数据，不要勉强通过。

            ReviewDecision JSON Schema：
            {review_schema}

            输出要求：
            - 只输出一个合法 JSON object。
            - 不要输出 Markdown、解释、SQL、注释或额外文本。
            - JSON 必须能被 ReviewDecision schema 校验通过。
            """
        ).strip()

        return [
            LLMMessage(role="system", content=_PLAN_CRITIC_SYSTEM_PROMPT),
            LLMMessage(role="user", content=user_prompt),
        ]

    def _metadata_summary(self, metadata_context: dict[str, Any]) -> dict[str, Any]:
        retrieval = metadata_context.get("retrieval")
        tables = metadata_context.get("tables")
        metrics = metadata_context.get("metrics")
        business_terms = metadata_context.get("business_terms")
        return {
            "source": metadata_context.get("source"),
            "error": metadata_context.get("error"),
            "retrieval": retrieval if isinstance(retrieval, dict) else {},
            "table_allowlist": metadata_context.get("table_allowlist", []),
            "metrics": self._compact_items(
                metrics,
                ("metric_code", "metric_name", "description", "grain", "required_filters"),
            ),
            "business_terms": self._compact_items(
                business_terms,
                ("term", "definition", "synonyms", "default_plan_fragment", "clarification_required"),
            ),
            "tables": self._compact_items(tables, ("name", "display_name", "domain", "grain")),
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


_PLAN_CRITIC_SYSTEM_PROMPT = dedent(
    """
    你是仓储 QueryPlanCritic，独立审核用户意图、订单归属、时间、指标口径、输出粒度以及只读限制。核对用户明确的阈值、仓库、SKU、排序与输出项。区分订单明细、仓库汇总、流水和来源证据。正确发起澄清的计划可以通过审核。若漏掉时点或把账面量当本单可用量，给出具体证据与定向修复建议。返回 ReviewDecision JSON，stage=query_plan_review，包含 passed、0至100的score、reason、evidence、confidence；失败附 error_type 和 repair_hint。
    """
).strip()
