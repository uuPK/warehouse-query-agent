import re
from app.schemas.query_plan import (
    BusinessEntity, ClarificationQuestion, DataRequirement, QueryFilter, QueryGrain,
    QueryMetric, QueryPlan, QueryValue,
)


class RuleBasedQueryPlanActor:
    """Conservative initial/recovery plan. The configured SQL actor and critics run downstream."""

    def build(self, question: str) -> QueryPlan:
        order = re.search(r"\bSO-\d+\b", question, re.I | re.ASCII)
        clarification = []
        filters = []
        if order:
            filters.append(QueryFilter(term="订单号", operator="=", value=QueryValue(raw=order[0].upper()),
                                       field_code="order_no", is_resolved=True))
        if any(word in question for word in ("来源", "逐笔", "扣减明细")):
            table, grain, metric, label = "order_evidence", "record", "deduction_qty", "本单扣减量"
        elif any(word in question for word in ("出库", "入库", "流水")):
            table = "stock_movement"
            if any(word in question for word in ("按仓", "各仓", "分仓", "仓库编码", "仓库名称")):
                grain = "warehouse"
            elif "明细" in question:
                grain = "movement"
            else:
                grain = "aggregate"
            metric, label = ("outbound_qty", "出库件数") if "出库" in question else ("inbound_qty", "入库件数")
        elif order or any(word in question for word in ("订单", "本单", "这单", "缺口", "可用", "缺货")):
            historical = bool(re.search(r"\d{1,2}[:：]\d{2}|\d点|[昨明]天", question))
            table = "order_stock_history" if historical else "current_order_stock"
            grain, metric, label = "order", "available_qty", "本单可用量"
        else:
            table, grain, metric, label = "stock_snapshot", "sku", "book_qty", "账面库存"
        if not order and any(word in question for word in ("本单", "这单", "这张订单")):
            clarification.append(
                ClarificationQuestion(
                    field="order_no",
                    question="要复核哪张订单？",
                    reason="按订单归属区分本单与其他订单的预留。",
                    options=["SO-1001", "SO-1002", "SO-1003", "SO-1004"],
                )
            )
        has_threshold = bool(
            re.search(r"threshold\s*[：:=]\s*\d+|(?:低库存|低于|小于|阈值)[^\d]{0,6}\d+|\d+\s*件", question, re.I)
        )
        if "低库存" in question and not has_threshold:
            clarification.append(
                ClarificationQuestion(
                    field="threshold",
                    question="账面库存低于多少件时算低库存？",
                    reason="需要统一低库存筛选阈值（件）。",
                    options=["30", "50", "100"],
                )
            )
        subject = "order" if grain in ("order", "record") else "movement" if table == "stock_movement" else "stock"
        intent = "movement_analysis" if table == "stock_movement" else "stock_review" if subject == "order" else "metric_query"
        keys = {"order":"order_no","record":"record_id","warehouse":"warehouse_code","sku":"sku","movement":"movement_id"}
        return QueryPlan(
            question=question, intent=intent, plan_status="needs_clarification" if clarification else "ready",
            subject=BusinessEntity(name=label,entity_type=subject,is_resolved=True),
            metrics=[QueryMetric(name=label,metric_code=metric,is_resolved=True)],
            filters=filters, grain=QueryGrain(level=grain,keys=[keys[grain]] if grain in keys else [],is_resolved=True),
            data_requirements=DataRequirement(domains=["仓储"],candidate_tables=[table]),
            clarifications=clarification, confidence=0.78,
        )

