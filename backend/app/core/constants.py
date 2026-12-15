"""Shared warehouse domain constants used across guardrails, services, and evaluation."""

DEFAULT_SENSITIVE_COLUMNS: frozenset[str] = frozenset(
    {
        "phone",
        "mobile",
        "mobile_phone",
        "id_no",
        "id_number",
        "address",
    }
)

METRIC_OUTPUT_ALIASES: dict[str, str] = {
    "available_qty": "available_qty",
    "shortage_qty": "shortage_qty",
    "book_qty": "book_qty",
    "deduction_qty": "deduction_qty",
    "inbound_qty": "inbound_qty",
    "outbound_qty": "outbound_qty",
}

PRESENTATION_ALIASES: dict[str, str] = {
    "订单号": "order_no",
    "仓库编码": "warehouse_code",
    "仓库名称": "warehouse_name",
    "商品编码": "sku",
    "商品名称": "product_name",
    "订单登记需求量": "demand_qty",
    "需求量": "demand_qty",
    "可用量": "available_qty",
    "本单可用量": "available_qty",
    "本单可用库存": "available_qty",
    "缺口": "shortage_qty",
    "发货缺口": "shortage_qty",
    "账面量": "book_qty",
    "账面库存": "book_qty",
    "账面库存量": "book_qty",
    "冻结量": "frozen_qty",
    "本单预留量": "own_reserved_qty",
    "其他订单预留量": "other_reserved_qty",
    "入库量": "inbound_qty",
    "入库件数": "inbound_qty",
    "出库量": "outbound_qty",
    "出库件数": "outbound_qty",
    "本单扣减量": "deduction_qty",
    "逐笔扣减量": "deduction_qty",
    "来源记录编号": "record_id",
    "记录编号": "record_id",
    "来源类型": "record_type",
    "复核状态": "review_status",
}
