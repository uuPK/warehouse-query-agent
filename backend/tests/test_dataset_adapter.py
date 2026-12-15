import json
from pathlib import Path

from app.data.dataset_adapter import DatasetAdapter, DatasetManifest


def write_csv(path: Path, headers: str) -> None:
    path.write_text(f"{headers}\nSO-1001,WH-A,SKU-101,70\n", encoding="utf-8")


def test_dataset_manifest_validates_a_mapped_csv(tmp_path: Path) -> None:
    write_csv(tmp_path / "outbound_order.csv", "order_no,warehouse_code,sku,demand_qty")
    manifest = DatasetManifest.model_validate(
        {
            "dataset_version": "warehouse-v1",
            "tables": [
                {
                    "source_file": "outbound_order.csv",
                    "target_table": "mart.outbound_order",
                    "columns": {"order_no": "order_no", "warehouse_code": "warehouse_code"},
                    "required_source_columns": ["sku", "demand_qty"],
                }
            ],
        }
    )

    result = DatasetAdapter().validate(manifest, tmp_path)

    assert result.valid is True
    assert result.checked_files == 1
    assert result.errors == []


def test_dataset_manifest_reports_missing_columns_and_duplicate_targets(tmp_path: Path) -> None:
    write_csv(tmp_path / "outbound_order.csv", "order_no,warehouse_code,sku,demand_qty")
    (tmp_path / "stock_snapshot.csv").write_text(
        "record_id,warehouse_code,sku,book_qty\nS-01,WH-A,SKU-101,100\n", encoding="utf-8"
    )
    manifest = DatasetManifest.model_validate_json(
        json.dumps(
            {
                "dataset_version": "warehouse-v1",
                "tables": [
                    {
                        "source_file": "outbound_order.csv",
                        "target_table": "mart.outbound_order",
                        "columns": {"order_no": "order_no"},
                    },
                    {
                        "source_file": "stock_snapshot.csv",
                        "target_table": "mart.outbound_order",
                        "columns": {"effective_from": "effective_from"},
                    },
                ],
            }
        )
    )

    result = DatasetAdapter().validate(manifest, tmp_path)

    assert result.valid is False
    assert "Duplicate target table mapping: mart.outbound_order" in result.errors
