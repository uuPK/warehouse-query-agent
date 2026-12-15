import json
from dataclasses import dataclass
from textwrap import dedent
from typing import Literal

from app.llm.json_parser import extract_json_object
from app.llm.protocols import SupportsLLMComplete
from app.llm.schemas import LLMMessage
from app.schemas.query_plan import QueryPlan
from app.schemas.review import ReviewDecision
from app.schemas.sql import SQLDraft

SQLCriticStatus = Literal["reviewed", "failed"]


@dataclass(slots=True)
class LLMSQLCriticResult:
    status: SQLCriticStatus
    decision: ReviewDecision | None = None
    llm_error: str | None = None
    llm_raw_response: str | None = None
    llm_model: str | None = None
    llm_provider: str | None = None


class LLMSQLCritic:
    """Review whether generated SQL faithfully implements the approved QueryPlan."""

    def __init__(self, llm_service: SupportsLLMComplete | None) -> None:
        self.llm_service = llm_service

    async def review(
        self,
        query_plan: QueryPlan,
        sql_draft: SQLDraft,
        hard_checks: list[ReviewDecision],
    ) -> LLMSQLCriticResult:
        if self.llm_service is None:
            return LLMSQLCriticResult(
                status="failed",
                llm_error="LLM service is required for SQL semantic review.",
            )

        try:
            response = await self.llm_service.complete(
                messages=self._build_messages(query_plan, sql_draft, hard_checks),
                temperature=0.0,
                max_tokens=1800,
                response_format={"type": "json_object"},
            )
            data = extract_json_object(response.content)
            decision = ReviewDecision.model_validate(data)
            if decision.stage != "sql_review":
                decision = decision.model_copy(update={"stage": "sql_review"})
            return LLMSQLCriticResult(
                status="reviewed",
                decision=decision,
                llm_raw_response=response.content,
                llm_model=response.model,
                llm_provider=response.provider,
            )
        except Exception as exc:
            return LLMSQLCriticResult(
                status="failed",
                llm_error=f"{type(exc).__name__}: {exc}",
            )

    def _build_messages(
        self,
        query_plan: QueryPlan,
        sql_draft: SQLDraft,
        hard_checks: list[ReviewDecision],
    ) -> list[LLMMessage]:
        review_schema = json.dumps(ReviewDecision.model_json_schema(), ensure_ascii=False)
        query_plan_json = json.dumps(
            query_plan.model_dump(mode="json", exclude_none=True),
            ensure_ascii=False,
            indent=2,
        )
        sql_draft_json = json.dumps(
            sql_draft.model_dump(mode="json", exclude_none=True),
            ensure_ascii=False,
            indent=2,
        )
        hard_checks_json = json.dumps(
            [check.model_dump(mode="json", exclude_none=True) for check in hard_checks],
            ensure_ascii=False,
            indent=2,
        )

        user_prompt = dedent(
            f"""
            Approved QueryPlan：
            {query_plan_json}

            Generated SQLDraft：
            {sql_draft_json}

            SQL hard guardrail checks：
            {hard_checks_json}

            ReviewDecision JSON Schema：
            {review_schema}

            输出要求：
            - 只输出一个合法 JSON object。
            - JSON 必须能被 ReviewDecision schema 校验通过。
            - stage 必须是 sql_review。
            - 不要输出 Markdown、解释、SQL、注释或额外文本。
            """
        ).strip()

        return [
            LLMMessage(role="system", content=_SQL_CRITIC_SYSTEM_PROMPT),
            LLMMessage(role="user", content=user_prompt),
        ]


_SQL_CRITIC_SYSTEM_PROMPT = dedent(
    """
    你是仓储 SQLCritic，独立验证只读 SQL 与批准计划的一致性。核对字段、聚合粒度、时点、订单归属、过滤条件与 LIMIT。current_order_stock 按业务时钟计算；order_stock_history 需要有效时段；缺失数据与零库存有不同含义。避免按多张订单累计同一份实物库存。近七天以数据参考时点为截止。给出 SQL 或 QueryPlan 中的具体证据和定向修复意见。返回符合 ReviewDecision 的 JSON：stage=sql_review、passed、score、reason、evidence、confidence，需要修复时说明 error_type、repair_hint。
    """
).strip()
