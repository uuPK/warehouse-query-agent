import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient

from app.api import run_routes
from app.main import app
from app.schemas.query import QueryRequest
from app.schemas.run import QueryEvent, QueryRunSnapshot
from app.services.query_service import QueryService
from app.services.run_repository import sanitize_event_payload


class StaticSchemaContextProvider:
    def load(self, query_plan=None, question=None) -> dict:
        return {
            "source": "database",
            "table_count": 1,
            "metric_count": 0,
            "tables": [],
            "metrics": [],
            "business_terms": [],
            "join_relationships": [],
            "question_examples": [],
            "table_allowlist": ["current_order_stock"],
            "sensitive_columns": ["phone"],
            "allowed_columns_by_table": {"current_order_stock": ["order_no", "available_qty"]},
        }


class NoopAuditLogger:
    def start_query_run(self, *args, **kwargs) -> None:
        return None

    def finish_query_run(self, *args, **kwargs) -> None:
        return None


def test_event_payload_redacts_secrets_and_sensitive_fields() -> None:
    payload = sanitize_event_payload(
        {
            "api_key": "secret",
            "authorization": "Bearer token-value",
            "phone": "13800000000",
            "message": "failed at postgresql://user:password@localhost/db",
            "safe": "current_order_stock",
        }
    )

    assert payload["api_key"] == "[REDACTED]"
    assert payload["authorization"] == "[REDACTED]"
    assert payload["phone"] == "[REDACTED]"
    assert payload["message"] == "failed at [REDACTED_DATABASE_URL]"
    assert payload["safe"] == "current_order_stock"


def test_query_service_emits_stage_events_in_order() -> None:
    events: list[dict] = []

    async def collect(event: dict) -> None:
        events.append(event)

    response = asyncio.run(
        QueryService(
            enable_llm=False,
            schema_context_provider=StaticSchemaContextProvider(),
            audit_logger=NoopAuditLogger(),
            event_sink=collect,
        ).run(QueryRequest(question="请帮我复核本单能不能发齐。"))
    )

    assert response.status == "needs_clarification"
    assert [event["stage"] for event in events[:3]] == [
        "receive_question",
        "retrieve_metadata",
        "retrieve_metadata",
    ]
    assert any(event["stage"] == "build_query_plan" for event in events)
    assert any(event["stage"] == "query_plan_hard_review" for event in events)
    assert all(
        event["type"] in {"stage.started", "stage.completed", "stage.failed"} for event in events
    )


def test_low_stock_clarification_resolves_after_threshold_reply() -> None:
    from app.agents.query_plan_actor import RuleBasedQueryPlanActor

    actor = RuleBasedQueryPlanActor()
    initial = actor.build("找出低库存商品。")
    assert initial.plan_status == "needs_clarification"
    assert [c.field for c in initial.clarifications] == ["threshold"]

    resolved = actor.build("找出低库存商品。\n用户已明确：threshold：50")
    assert resolved.plan_status == "ready"
    assert resolved.clarifications == []


def test_resumed_clarification_surfaces_llm_402_instead_of_looping() -> None:
    from app.agents.query_plan_actor import RuleBasedQueryPlanActor
    from app.llm.client import LLMClientError

    class FailingBalanceLLM:
        async def complete(self, *args, **kwargs):
            raise LLMClientError(
                'deepseek request failed with status 402: {"error":{"message":"Insufficient Balance"}}'
            )

    previous_plan = RuleBasedQueryPlanActor().build("请帮我复核本单能不能发齐。")
    assert previous_plan.plan_status == "needs_clarification"

    response = asyncio.run(
        QueryService(
            llm_service=FailingBalanceLLM(),
            schema_context_provider=StaticSchemaContextProvider(),
            audit_logger=NoopAuditLogger(),
        ).run(
            QueryRequest(question="请帮我复核本单能不能发齐。\n用户已明确：order_no：SO-1002"),
            previous_plan=previous_plan,
        )
    )

    assert response.status == "failed"
    assert "余额不足" in response.answer
    assert "402" in response.answer


def test_resumed_clarification_surfaces_generic_llm_outage_instead_of_looping() -> None:
    from app.agents.query_plan_actor import RuleBasedQueryPlanActor
    from app.llm.client import LLMClientError

    class FailingServerLLM:
        async def complete(self, *args, **kwargs):
            raise LLMClientError("deepseek request failed with status 503: Service Unavailable")

    previous_plan = RuleBasedQueryPlanActor().build("找出低库存商品。")
    response = asyncio.run(
        QueryService(
            llm_service=FailingServerLLM(),
            schema_context_provider=StaticSchemaContextProvider(),
            audit_logger=NoopAuditLogger(),
        ).run(
            QueryRequest(question="找出低库存商品。\n用户已明确：threshold：50"),
            previous_plan=previous_plan,
        )
    )

    assert response.status == "failed"
    assert "5xx" in response.answer


def test_sse_replays_only_events_after_cursor(monkeypatch) -> None:
    query_id = uuid4()
    now = datetime.now(UTC)
    terminal = QueryEvent(
        event_id=2,
        query_id=query_id,
        type="run.completed",
        stage="final_response",
        status="passed",
        summary="查询已完成",
        occurred_at=now,
    )
    snapshot = QueryRunSnapshot(
        query_id=query_id,
        user_id="client",
        question="当前缺货订单数量",
        status="completed",
        created_at=now,
        updated_at=now,
    )

    class FakeRepository:
        def get_run(self, requested_id, include_events=True):
            return snapshot if requested_id == query_id else None

        def list_events(self, requested_id, after=0):
            return [terminal] if requested_id == query_id and after < 2 else []

    monkeypatch.setattr(
        run_routes,
        "get_run_manager",
        lambda: SimpleNamespace(repository=FakeRepository()),
    )

    with TestClient(app) as client:
        response = client.get(
            f"/api/chat/runs/{query_id}/events",
            headers={"Last-Event-ID": "1"},
        )

    assert response.status_code == 200
    assert "id: 2" in response.text
    assert "event: run.completed" in response.text
    assert '"event_id":2' in response.text
