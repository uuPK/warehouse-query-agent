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
from app.services.sql_executor import SQLExecutionResult


ResultCriticStatus = Literal["reviewed", "failed", "skipped"]


@dataclass(slots=True)
class LLMResultCriticResult:
    status: ResultCriticStatus
    decision: ReviewDecision | None = None
    llm_error: str | None = None
    llm_raw_response: str | None = None
    llm_model: str | None = None
    llm_provider: str | None = None


class LLMResultCritic:
    """Review whether SQL execution results satisfy the user question and QueryPlan."""

    def __init__(self, llm_service: SupportsLLMComplete | None) -> None:
        self.llm_service = llm_service

    async def review(
        self,
        question: str,
        query_plan: QueryPlan,
        sql_draft: SQLDraft,
        execution_result: SQLExecutionResult,
        hard_checks: list[ReviewDecision],
        metadata_context: dict[str, Any],
        preview_rows: int,
    ) -> LLMResultCriticResult:
        if self.llm_service is None:
            return LLMResultCriticResult(
                status="failed",
                llm_error="LLM service is required for result semantic review.",
            )

        try:
            response = await self.llm_service.complete(
                messages=self._build_messages(
                    question=question,
                    query_plan=query_plan,
                    sql_draft=sql_draft,
                    execution_result=execution_result,
                    hard_checks=hard_checks,
                    metadata_context=metadata_context,
                    preview_rows=preview_rows,
                ),
                temperature=0.0,
                max_tokens=1800,
                response_format={"type": "json_object"},
            )
            data = extract_json_object(response.content)
            decision = ReviewDecision.model_validate(data)
            if decision.stage != "result_review":
                decision = decision.model_copy(update={"stage": "result_review"})
            return LLMResultCriticResult(
                status="reviewed",
                decision=decision,
                llm_raw_response=response.content,
                llm_model=response.model,
                llm_provider=response.provider,
            )
        except Exception as exc:
            return LLMResultCriticResult(
                status="failed",
                llm_error=f"{type(exc).__name__}: {exc}",
            )

    def _build_messages(
        self,
        question: str,
        query_plan: QueryPlan,
        sql_draft: SQLDraft,
        execution_result: SQLExecutionResult,
        hard_checks: list[ReviewDecision],
        metadata_context: dict[str, Any],
        preview_rows: int,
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
        result_summary = {
            "status": execution_result.status,
            "columns": execution_result.columns,
            "row_count": execution_result.row_count,
            "truncated": execution_result.truncated,
            "elapsed_ms": execution_result.elapsed_ms,
            "error_type": execution_result.error_type,
            "error_message": execution_result.error_message,
            "preview_rows_limit": preview_rows,
            "preview_rows": execution_result.rows[:preview_rows],
        }
        result_summary_json = json.dumps(result_summary, ensure_ascii=False, indent=2)
        metadata_summary_json = json.dumps(
            self._metadata_summary(metadata_context),
            ensure_ascii=False,
            indent=2,
        )

        user_prompt = dedent(
            f"""
            用户问题：
            {question}

            Approved QueryPlan：
            {query_plan_json}

            Executed SQLDraft：
            {sql_draft_json}

            Result hard checks：
            {hard_checks_json}

            SQL execution result summary，注意这里只包含受控预览行：
            {result_summary_json}

            Metadata summary：
            {metadata_summary_json}

            ReviewDecision JSON Schema：
            {review_schema}

            输出要求：
            - 只输出一个合法 JSON object。
            - JSON 必须能被 ReviewDecision schema 校验通过。
            - stage 必须是 result_review。
            - 不要输出 Markdown、解释、SQL、注释或额外文本。
            """
        ).strip()

        return [
            LLMMessage(role="system", content=_RESULT_CRITIC_SYSTEM_PROMPT),
            LLMMessage(role="user", content=user_prompt),
        ]

    def _metadata_summary(self, metadata_context: dict[str, Any]) -> dict[str, Any]:
        metrics = metadata_context.get("metrics")
        metric_codes: list[str] = []
        if isinstance(metrics, list):
            metric_codes = [
                metric["metric_code"]
                for metric in metrics
                if isinstance(metric, dict) and isinstance(metric.get("metric_code"), str)
            ]
        return {
            "source": metadata_context.get("source"),
            "table_count": metadata_context.get("table_count", 0),
            "metric_count": metadata_context.get("metric_count", 0),
            "table_allowlist": metadata_context.get("table_allowlist", []),
            "metric_codes": metric_codes,
            "sensitive_columns": metadata_context.get("sensitive_columns", []),
        }


_RESULT_CRITIC_SYSTEM_PROMPT = dedent(
    """
    你是仓储 ResultCritic。用实际执行状态、返回字段、预览行、业务口径与用户问题核对结论。检查仓库、SKU、订单或来源记录的标识，聚合字段、单位及必要输出。data_missing / data_conflict 伴随 NULL 可用量与缺口是有效的异常结论；库存为零则应有明确数值。对扣减来源问题核对逐笔编号，对登记需求覆盖问题核对重算。只返回 ReviewDecision JSON，stage=result_review，包含 passed、score、reason、evidence、confidence，错误时提供具体 error_type 和 repair_hint。
    """
).strip()
