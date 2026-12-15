"""Warehouse definitions shared by the catalog bootstrap and its acceptance tests."""
TABLES = {
    "warehouse": ("仓库目录", "仓库", "一行一仓"),
    "product": ("商品目录", "商品", "一行一个SKU"),
    "outbound_order": ("出库订单", "订单", "一行一单一商品，记录登记需求"),
    "stock_snapshot": ("库存快照", "库存", "一行一仓一商品在某有效区间的账面量，按时点过滤后可汇总"),
    "stock_hold": ("冻结与预留记录", "库存", "一行一条占用，reserve带所属订单，freeze代表冻结"),
    "data_coverage": ("数据完整性记录", "数据质量", "一行一仓一商品一类数据的完整覆盖区间"),
    "stock_movement": ("仓储出入库流水", "出入库", "一行一笔入库或出库流水，正数按件，按时间筛选"),
    "demo_clock": ("模拟业务时钟", "时间", "唯一一行，当前查询与滚动时间窗口的锚点"),
    "order_stock_history": ("订单时点库存复核", "订单库存", "一行一单一有效区间，左闭右开，含异常及缺口"),
    "current_order_stock": ("当前订单可用库存", "订单库存", "当前模拟时点的一行一张订单，不可跨订单累加账面库存"),
    "order_evidence": ("订单扣减来源明细", "订单库存", "一行一单一条来源记录，查询时必须选取有效时点"),
}

COLUMNS = {
    "warehouse_code":"仓库编码", "warehouse_name":"仓库名称", "sku":"商品编码", "product_name":"商品名称",
    "unit":"计量单位", "record_id":"来源记录编号", "order_no":"订单号", "demand_qty":"订单登记需求量",
    "effective_from":"生效时点（含）", "effective_to":"失效时点（不含）", "book_qty":"账面库存量",
    "kind":"占用类型（freeze冻结、reserve预留）", "qty":"记录件数", "reason":"记录原因",
    "feed":"数据类型（freeze冻结、reserve预留）", "movement_id":"流水号",
    "occurred_at":"流水发生时点", "direction":"方向（in入库、out出库）", "as_of_time":"业务参考时点",
    "singleton":"时钟行标识",
    "review_status":"复核状态（sufficient充足、shortage缺货、data_missing数据缺失、data_conflict数据冲突）",
    "snapshot_count":"有效快照数量",
    "freeze_complete":"冻结数据是否齐全", "reserve_complete":"预留数据是否齐全", "frozen_qty":"冻结量",
    "own_reserved_qty":"本单预留量", "other_reserved_qty":"其他订单预留量", "available_qty":"本单可用量",
    "shortage_qty":"发货缺口", "source_order_no":"预留所属订单号",
    "record_type":"来源类型（冻结、本单预留、其他订单预留、账面快照、覆盖记录）",
    "deduction_qty":"本单扣减量",
}

METRICS = {
    "available_qty": ("本单可用库存", "账面量减有效冻结量和其他订单预留；缺失或冲突时为空","order",["current_order_stock","order_stock_history"]),
    "shortage_qty": ("发货缺口", "max(登记需求量-本单可用量,0)，可用量未知时为空","order",["current_order_stock","order_stock_history"]),
    "book_qty": ("账面库存", "指定时点有效库存快照的book_qty；每仓每SKU应有唯一快照","sku",["stock_snapshot"]),
    "deduction_qty": ("逐笔扣减量", "本单预留扣减为零，其他预留及冻结按件扣减","record",["order_evidence"]),
    "inbound_qty": ("入库件数", "sum(qty) where direction='in'","warehouse",["stock_movement"]),
    "outbound_qty": ("出库件数", "sum(qty) where direction='out'","warehouse",["stock_movement"]),
}

METRIC_AGGREGATIONS = {
    "available_qty": "latest",
    "shortage_qty": "latest",
    "book_qty": "latest",
    "deduction_qty": "latest",
    "inbound_qty": "sum",
    "outbound_qty": "sum",
}

TERMS = {
    "本单可用": ("指定订单可用于发货的库存，包含已为本单预留的部分，不重复扣减本单预留", ["能发多少","可发量","本单可用量","本单可用库存"],"available_qty",False),
    "缺货": ("数据齐全且无冲突，本单可用量小于登记需求量，review_status='shortage'", ["库存不足","发不够","短缺"],"shortage_qty",False),
    "库存充足": ("数据齐全且无冲突，本单可用量大于等于登记需求量，review_status='sufficient'，shortage_qty=0", ["能发齐","可发齐","够发"],"available_qty",False),
    "低库存": ("按当前业务参考时点、逐仓逐商品（warehouse_code, sku）筛选账面库存低于用户给定件数阈值；未给出阈值时须澄清 threshold", ["低库存商品","库存偏低"],"book_qty",True),
    "数据缺失": ("关键库存快照或冻结/预留覆盖凭据缺少，review_status='data_missing'，可用量与缺口为NULL而非0", ["暂无法确认","覆盖缺失"],"available_qty",False),
    "数据冲突": ("同一时点存在多条有效快照或冻结与预留总量超过账面量，review_status='data_conflict'，可用量与缺口为NULL", ["快照冲突","口径冲突"],"available_qty",False),
    "近七天": ("含参考业务日期在内的最近7个自然日，即 [date_trunc('day', as_of_time) - interval '6 days', date_trunc('day', as_of_time) + interval '1 day')，例如参考时点 2026-12-08 10:00 对应 2026-12-02 至 2026-12-08", ["最近7天","近7天","过去7天"],"outbound_qty",False),
}
JOINS = [
    ("outbound_order","warehouse_code","warehouse","warehouse_code"),
    ("outbound_order","sku","product","sku"),
    ("stock_movement","sku","product","sku"),
    ("stock_movement","warehouse_code","warehouse","warehouse_code"),
    ("current_order_stock","order_no","outbound_order","order_no"),
    ("current_order_stock","warehouse_code","warehouse","warehouse_code"),
    ("current_order_stock","sku","product","sku"),
    ("order_stock_history","order_no","outbound_order","order_no"),
    ("order_stock_history","warehouse_code","warehouse","warehouse_code"),
    ("order_stock_history","sku","product","sku"),
    ("order_evidence","order_no","outbound_order","order_no"),
    ("order_evidence","warehouse_code","warehouse","warehouse_code"),
    ("order_evidence","sku","product","sku"),
    ("stock_snapshot","warehouse_code","warehouse","warehouse_code"),
    ("stock_snapshot","sku","product","sku"),
    ("stock_hold","warehouse_code","warehouse","warehouse_code"),
    ("stock_hold","sku","product","sku"),
    ("stock_hold","order_no","outbound_order","order_no"),
    ("data_coverage","warehouse_code","warehouse","warehouse_code"),
    ("data_coverage","sku","product","sku"),
]

