"""Initialize an independent warehouse demo database; run from backend with python -m db.initialize."""
import json
from pathlib import Path

import psycopg
from psycopg.types.json import Jsonb
from app.core.config import get_settings
from db.catalog import COLUMNS, JOINS, METRIC_AGGREGATIONS, METRICS, TABLES, TERMS

HERE = Path(__file__).resolve().parent

DIMENSION_COLUMNS = {
    "sku",
    "product_name",
    "order_no",
    "warehouse_code",
    "warehouse_name",
    "direction",
    "review_status",
    "record_type",
    "kind",
    "feed",
}


def seed_catalog(cur):
    for table, (label, domain, grain) in TABLES.items():
        cur.execute("""INSERT INTO metadata.table_metadata(table_name,display_name,domain,grain,description)
                       VALUES(%s,%s,%s,%s,%s)
                       ON CONFLICT (schema_name,table_name) DO UPDATE SET
                           display_name=EXCLUDED.display_name,
                           domain=EXCLUDED.domain,
                           grain=EXCLUDED.grain,
                           description=EXCLUDED.description,
                           updated_at=now()""",
                    (table, label, domain, grain, grain))
    cur.execute("""SELECT table_name,column_name,data_type FROM information_schema.columns
                   WHERE table_schema='mart' ORDER BY table_name,ordinal_position""")
    for table, column, dtype in cur.fetchall():
        if table in TABLES:
            cur.execute("""INSERT INTO metadata.column_metadata(table_name,column_name,display_name,data_type,description,is_metric_source,is_dimension)
                VALUES(%s,%s,%s,%s,%s,%s,%s)
                ON CONFLICT(schema_name,table_name,column_name) DO UPDATE SET
                    display_name=EXCLUDED.display_name,
                    data_type=EXCLUDED.data_type,
                    description=EXCLUDED.description,
                    is_metric_source=EXCLUDED.is_metric_source,
                    is_dimension=EXCLUDED.is_dimension,
                    updated_at=now()""",
                        (table, column, COLUMNS[column], dtype, COLUMNS[column], column.endswith("qty"), column in DIMENSION_COLUMNS))
    for code, (label, formula, grain, tables) in METRICS.items():
        agg = METRIC_AGGREGATIONS.get(code, "latest")
        cur.execute("""INSERT INTO metadata.metric_metadata(metric_code,metric_name,description,formula,default_aggregation,grain,source_tables)
                       VALUES(%s,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT(metric_code) DO UPDATE SET
                           metric_name=EXCLUDED.metric_name,
                           description=EXCLUDED.description,
                           formula=EXCLUDED.formula,
                           default_aggregation=EXCLUDED.default_aggregation,
                           grain=EXCLUDED.grain,
                           source_tables=EXCLUDED.source_tables,
                           updated_at=now()""",
                    (code, label, formula, formula, agg, grain, Jsonb(tables)))
    for term, (definition, synonyms, metric, clarify) in TERMS.items():
        cur.execute("""INSERT INTO metadata.business_terms(term,definition,synonyms,default_plan_fragment,clarification_required)
                       VALUES(%s,%s,%s,%s,%s)
                       ON CONFLICT(term) DO UPDATE SET
                           definition=EXCLUDED.definition,
                           synonyms=EXCLUDED.synonyms,
                           default_plan_fragment=EXCLUDED.default_plan_fragment,
                           clarification_required=EXCLUDED.clarification_required,
                           updated_at=now()""",
                    (term, definition, Jsonb(synonyms), Jsonb({"metric_code": metric}), clarify))
    for left, col, right, key in JOINS:
        cur.execute("""INSERT INTO metadata.join_relationships(left_table,left_column,right_table,right_column,description)
                       SELECT %s,%s,%s,%s,%s WHERE NOT EXISTS (SELECT 1 FROM metadata.join_relationships
                       WHERE left_table=%s AND left_column=%s AND right_table=%s AND right_column=%s)""",
                    (left, col, right, key, f"{left}.{col} = {right}.{key}", left, col, right, key))
    examples = [
        (
            "列出当前有发货缺口的订单",
            {
                "intent": "stock_review",
                "scenario": "warehouse_operations",
                "metrics": [{"name": "本单可用库存", "metric_code": "available_qty"}, {"name": "发货缺口", "metric_code": "shortage_qty"}],
                "filters": [{"term": "复核状态", "field_code": "review_status", "operator": "=", "value": "shortage"}],
                "grain": {"level": "order", "keys": ["order_no"]},
                "candidate_tables": ["current_order_stock"],
            },
            "SELECT order_no,available_qty,shortage_qty FROM mart.current_order_stock WHERE review_status='shortage' ORDER BY order_no LIMIT 100",
        ),
        (
            "统计各商品的入库件数",
            {
                "intent": "movement_analysis",
                "scenario": "warehouse_operations",
                "metrics": [{"name": "入库件数", "metric_code": "inbound_qty"}],
                "dimensions": [{"name": "商品编码", "dimension_code": "sku", "role": "group_by"}],
                "filters": [{"term": "方向", "field_code": "direction", "operator": "=", "value": "in"}],
                "grain": {"level": "sku", "keys": ["sku"]},
                "candidate_tables": ["stock_movement"],
            },
            "SELECT sku,sum(qty) AS inbound_qty FROM mart.stock_movement WHERE direction='in' GROUP BY sku ORDER BY sku LIMIT 100",
        ),
        (
            "查当前一张订单的扣减依据",
            {
                "intent": "detail_lookup",
                "scenario": "warehouse_operations",
                "metrics": [{"name": "逐笔扣减量", "metric_code": "deduction_qty"}],
                "filters": [
                    {"term": "订单号", "field_code": "order_no", "operator": "=", "value": "SO-1002"},
                    {"term": "来源类型", "field_code": "record_type", "operator": "in", "value": ["冻结", "其他订单预留", "本单预留"]},
                ],
                "grain": {"level": "record", "keys": ["record_id"]},
                "candidate_tables": ["order_evidence", "demo_clock"],
            },
            "SELECT e.order_no,e.record_id,e.record_type,e.deduction_qty FROM mart.order_evidence e CROSS JOIN mart.demo_clock c WHERE e.order_no='SO-1002' AND e.record_type IN ('冻结','其他订单预留','本单预留') AND e.effective_from<=c.as_of_time AND c.as_of_time<e.effective_to ORDER BY e.record_id LIMIT 100",
        ),
        (
            "列出当前所有数据缺失或数据冲突的异常订单",
            {
                "intent": "stock_review",
                "scenario": "warehouse_operations",
                "metrics": [{"name": "本单可用库存", "metric_code": "available_qty"}, {"name": "发货缺口", "metric_code": "shortage_qty"}],
                "filters": [{"term": "复核状态", "field_code": "review_status", "operator": "in", "value": ["data_missing", "data_conflict"]}],
                "grain": {"level": "order", "keys": ["order_no"]},
                "candidate_tables": ["current_order_stock"],
            },
            "SELECT order_no,warehouse_code,sku,demand_qty,available_qty,shortage_qty,review_status FROM mart.current_order_stock WHERE review_status IN ('data_missing','data_conflict') ORDER BY order_no LIMIT 100",
        ),
        (
            "按仓库汇总近七天的出库件数并从高到低排序",
            {
                "intent": "movement_analysis",
                "scenario": "warehouse_operations",
                "metrics": [{"name": "出库件数", "metric_code": "outbound_qty"}],
                "dimensions": [{"name": "仓库编码", "dimension_code": "warehouse_code", "role": "group_by"}],
                "filters": [{"term": "方向", "field_code": "direction", "operator": "=", "value": "out"}],
                "grain": {"level": "warehouse", "keys": ["warehouse_code"]},
                "candidate_tables": ["stock_movement", "demo_clock"],
            },
            "SELECT m.warehouse_code,w.warehouse_name,sum(m.qty) AS outbound_qty FROM mart.stock_movement m JOIN mart.warehouse w ON w.warehouse_code=m.warehouse_code CROSS JOIN mart.demo_clock c WHERE m.direction='out' AND m.occurred_at>=date_trunc('day',c.as_of_time)-interval '6 days' AND m.occurred_at<date_trunc('day',c.as_of_time)+interval '1 day' GROUP BY m.warehouse_code,w.warehouse_name ORDER BY outbound_qty DESC LIMIT 100",
        ),
        (
            "列出当前账面库存低于50件的商品明细",
            {
                "intent": "metric_query",
                "scenario": "warehouse_operations",
                "metrics": [{"name": "账面库存", "metric_code": "book_qty"}],
                "filters": [{"term": "低库存阈值", "field_code": "book_qty", "operator": "<", "value": 50}],
                "grain": {"level": "warehouse_sku", "keys": ["warehouse_code", "sku"]},
                "candidate_tables": ["stock_snapshot", "product", "demo_clock"],
            },
            "SELECT s.warehouse_code,s.sku,p.product_name,s.book_qty FROM mart.stock_snapshot s JOIN mart.product p ON p.sku=s.sku CROSS JOIN mart.demo_clock c WHERE s.effective_from<=c.as_of_time AND c.as_of_time<s.effective_to AND s.book_qty<50 ORDER BY s.book_qty ASC,s.warehouse_code,s.sku LIMIT 100",
        ),
    ]
    for question, expected_plan, sql in examples:
        cur.execute("""UPDATE metadata.question_examples
                       SET expected_query_plan=%s, expected_sql=%s, updated_at=now()
                       WHERE question=%s""",
                    (Jsonb(expected_plan), sql, question))
        cur.execute("""INSERT INTO metadata.question_examples(question,difficulty,scenario,expected_query_plan,expected_sql,tags)
                       SELECT %s,'medium','warehouse_operations',%s,%s,'["仓储示例"]'::jsonb WHERE NOT EXISTS
                       (SELECT 1 FROM metadata.question_examples WHERE question=%s)""",
                    (question, Jsonb(expected_plan), sql, question))
    cur.execute("""INSERT INTO metadata.rule_constraints(rule_code,rule_name,rule_type,config,description)
                   VALUES ('warehouse_readonly','仓储只读查询','sql','{"readonly":true}', '单条只读 SQL 及字段、行数和超时校验')
                   ON CONFLICT(rule_code) DO NOTHING""")


def seed_benchmark(cur):
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    for case in cases:
        columns = []
        rows = []
        if case["sql"]:
            cur.execute(case["sql"])
            columns = [field.name for field in cur.description]
            raw = [list(row) for row in cur.fetchall()]
            if raw != case["rows"]:
                raise ValueError(f"模拟数据与验收基准不符：{case['code']}，请检查数据库版本。")
            rows = [dict(zip(columns,row)) for row in raw]
        expected_plan = {"clarification_fields":case["clarify"]} if "clarify" in case else {}
        cur.execute("""INSERT INTO evaluation.eval_cases(case_code,question,difficulty,scenario,expected_query_plan,
                    expected_sql,expected_result,expected_status,dataset_version,tags)
                    VALUES(%s,%s,%s,'warehouse_operations',%s,%s,%s,%s,'warehouse-v1','["仓储"]'::jsonb)
                    ON CONFLICT(case_code) DO UPDATE SET
                        question=EXCLUDED.question,
                        difficulty=EXCLUDED.difficulty,
                        expected_query_plan=EXCLUDED.expected_query_plan,
                        expected_sql=EXCLUDED.expected_sql,
                        expected_result=EXCLUDED.expected_result,
                        expected_status=EXCLUDED.expected_status,
                        updated_at=now()""",
                    ("wh-"+case["code"],case["question"],case["difficulty"],Jsonb(expected_plan),case["sql"],
                     Jsonb({"columns":columns,"rows":rows,"row_count":len(rows)}),
                     "needs_clarification" if "clarify" in case else "completed"))
    return len(cases)


def main():
    url = get_settings().database_url.replace("postgresql+psycopg://","postgresql://",1)
    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(61487203)")
        cur.execute("SELECT to_regclass('mart.customer_info')")
        if cur.fetchone()[0]:
            raise ValueError("此连接指向金融业务数据库，请使用独立的仓储库。")
        for path in [HERE/"schema.sql", *sorted((HERE/"migrations").glob("*.sql")), HERE/"warehouse.sql", HERE/"demo_records.sql"]:
            cur.execute(path.read_text(encoding="utf-8"),prepare=False)
        seed_catalog(cur)
        count = seed_benchmark(cur)
    print(f"仓储库初始化完成，已核对 {count} 个基准案例。")


if __name__ == "__main__":
    main()

