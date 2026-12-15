from app.guardrails.sql_guardrail import SQLGuardrail


def test_sql_guardrail_rejects_multi_statement_sql() -> None:
    findings = SQLGuardrail().validate(
        "SELECT order_no FROM mart.current_order_stock LIMIT 10; DROP TABLE x"
    )

    assert any(not finding.passed and finding.name == "single_statement" for finding in findings)


def test_sql_guardrail_rejects_select_star() -> None:
    findings = SQLGuardrail().validate("SELECT * FROM mart.current_order_stock LIMIT 10")

    assert any(not finding.passed and finding.name == "select_star" for finding in findings)


def test_sql_guardrail_allows_count_star() -> None:
    findings = SQLGuardrail().validate(
        "SELECT COUNT(*) AS total_count FROM mart.current_order_stock LIMIT 10"
    )

    assert all(finding.passed for finding in findings if finding.severity == "error")


def test_sql_guardrail_rejects_limit_above_max_rows() -> None:
    findings = SQLGuardrail(max_limit=100).validate(
        "SELECT order_no FROM mart.current_order_stock LIMIT 1000"
    )

    assert any(not finding.passed and finding.name == "limit_max_rows" for finding in findings)


def test_sql_guardrail_rejects_unknown_qualified_column() -> None:
    findings = SQLGuardrail(
        allowed_tables={"current_order_stock"},
        allowed_columns_by_table={"current_order_stock": {"order_no", "available_qty"}},
    ).validate("SELECT s.not_a_column FROM mart.current_order_stock s LIMIT 10")

    assert any(not finding.passed and finding.name == "column_whitelist" for finding in findings)


def test_sql_guardrail_allows_known_qualified_columns() -> None:
    findings = SQLGuardrail(
        allowed_tables={"current_order_stock"},
        allowed_columns_by_table={"current_order_stock": {"order_no", "available_qty"}},
    ).validate("SELECT s.order_no FROM mart.current_order_stock s LIMIT 10")

    assert all(finding.passed for finding in findings if finding.severity == "error")
