-- United Packaging Industries - Production & Stock ERP Schema (PostgreSQL DDL)
-- Matches the approved system blueprint for cloud/Postgres migration.

CREATE TABLE roles (
    id SERIAL PRIMARY KEY,
    code VARCHAR(40) UNIQUE NOT NULL,
    name VARCHAR(80) NOT NULL,
    default_permissions JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    username VARCHAR(60) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role_id INT NOT NULL REFERENCES roles(id),
    custom_permissions JSONB,
    created_by_user_id INT REFERENCES users(id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE system_settings (
    id SERIAL PRIMARY KEY,
    edit_window_days INT NOT NULL DEFAULT 2,
    waste_alert_pct NUMERIC(5,2) NOT NULL DEFAULT 5.00,
    company_name VARCHAR(160) NOT NULL DEFAULT 'United Packaging Industries',
    company_gstin VARCHAR(20) NOT NULL DEFAULT '29AAAFU2674G2ZZ',
    updated_by INT REFERENCES users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE edit_requests (
    id SERIAL PRIMARY KEY,
    table_name VARCHAR(60) NOT NULL,
    record_id INT NOT NULL,
    requested_by INT NOT NULL REFERENCES users(id),
    reason TEXT NOT NULL,
    proposed_changes JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    reviewed_by INT REFERENCES users(id),
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id),
    action VARCHAR(30) NOT NULL,
    table_name VARCHAR(60) NOT NULL,
    record_id INT,
    old_value JSONB,
    new_value JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE parties (
    id SERIAL PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    party_type VARCHAR(20) NOT NULL CHECK (party_type IN ('CUSTOMER', 'SUPPLIER', 'BOTH')),
    gstin VARCHAR(20),
    address TEXT,
    state_code VARCHAR(10)
);

CREATE TABLE items (
    id SERIAL PRIMARY KEY,
    item_code VARCHAR(40) UNIQUE NOT NULL,
    item_name VARCHAR(160) NOT NULL,
    category VARCHAR(20) NOT NULL CHECK (category IN ('BOX', 'PAD', 'PARTITION')),
    customer_id INT REFERENCES parties(id),
    ply INT NOT NULL DEFAULT 3,
    deckle_cm NUMERIC(8,2),
    cutting_size_cm NUMERIC(8,2),
    board_size_label VARCHAR(40),
    ups_per_board INT NOT NULL DEFAULT 1,
    default_gsm INT,
    default_bf INT,
    machine_route JSONB NOT NULL DEFAULT '["CORRUGATION","PASTING","ROTARY","PINNING"]'::jsonb,
    default_sale_type VARCHAR(20) NOT NULL DEFAULT 'REGULAR',
    hsn_code VARCHAR(20) NOT NULL DEFAULT '48191010',
    gst_rate NUMERIC(5,2) NOT NULL DEFAULT 5.00
);

CREATE TABLE purchase_orders (
    id SERIAL PRIMARY KEY,
    po_number VARCHAR(60) UNIQUE NOT NULL,
    customer_id INT NOT NULL REFERENCES parties(id),
    po_date DATE NOT NULL,
    due_date DATE,
    order_type VARCHAR(20) NOT NULL DEFAULT 'REGULAR',
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    created_by INT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE po_items (
    id SERIAL PRIMARY KEY,
    po_id INT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    item_id INT NOT NULL REFERENCES items(id),
    ordered_qty INT NOT NULL,
    rate NUMERIC(12,2) NOT NULL DEFAULT 0,
    produced_qty INT NOT NULL DEFAULT 0,
    dispatched_qty INT NOT NULL DEFAULT 0
);

CREATE TABLE work_orders (
    id SERIAL PRIMARY KEY,
    wo_number VARCHAR(60) UNIQUE NOT NULL,
    po_item_id INT NOT NULL REFERENCES po_items(id),
    planned_date DATE NOT NULL,
    target_qty INT NOT NULL,
    use_ready_board_qty INT NOT NULL DEFAULT 0,
    use_2ply_qty INT NOT NULL DEFAULT 0,
    use_paper_qty INT NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'IN_PRODUCTION',
    executed_by INT REFERENCES users(id),
    final_confirmed_qty INT NOT NULL DEFAULT 0,
    final_confirmed_by INT REFERENCES users(id),
    final_confirmed_at TIMESTAMPTZ
);

CREATE TABLE purchase_bills (
    id SERIAL PRIMARY KEY,
    bill_type VARCHAR(20) NOT NULL CHECK (bill_type IN ('REEL', 'READY_BOARD')),
    supplier_id INT REFERENCES parties(id),
    invoice_no VARCHAR(80) NOT NULL,
    dc_no VARCHAR(80),
    bill_date DATE NOT NULL,
    vehicle_no VARCHAR(40),
    subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
    cgst NUMERIC(12,2) NOT NULL DEFAULT 0,
    sgst NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    entry_mode VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    ai_extracted JSONB,
    entered_by INT REFERENCES users(id),
    verified_by INT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reels (
    id SERIAL PRIMARY KEY,
    reel_no VARCHAR(40) NOT NULL,
    particulars VARCHAR(120) NOT NULL,
    gsm INT NOT NULL,
    deckle_cm NUMERIC(8,2) NOT NULL,
    bf INT NOT NULL,
    grade VARCHAR(20) NOT NULL DEFAULT 'Bf',
    initial_weight_kg NUMERIC(10,2) NOT NULL,
    current_weight_kg NUMERIC(10,2) NOT NULL,
    rate_per_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
    is_bit_reel BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
    purchase_bill_id INT REFERENCES purchase_bills(id)
);

CREATE TABLE semi_finished_stock (
    id SERIAL PRIMARY KEY,
    item_name VARCHAR(160) NOT NULL,
    item_id INT REFERENCES items(id),
    stage VARCHAR(30) NOT NULL CHECK (stage IN ('2_PLY', 'PAPER_SHEET', 'CORRUGATED_BOARD')),
    qty INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE finished_stock (
    id SERIAL PRIMARY KEY,
    item_name VARCHAR(160) NOT NULL,
    item_id INT REFERENCES items(id),
    stage VARCHAR(20) NOT NULL CHECK (stage IN ('BOX', 'PAD')),
    qty INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE stock_ledger (
    id SERIAL PRIMARY KEY,
    stock_category VARCHAR(30) NOT NULL,
    ref_label VARCHAR(160) NOT NULL,
    txn_type VARCHAR(20) NOT NULL,
    qty_delta NUMERIC(12,2) NOT NULL,
    balance_after NUMERIC(12,2) NOT NULL,
    source_table VARCHAR(40),
    source_id INT,
    created_by INT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE corrugation_logs (
    id SERIAL PRIMARY KEY,
    work_order_id INT NOT NULL REFERENCES work_orders(id),
    operator_id INT NOT NULL REFERENCES users(id),
    log_date DATE NOT NULL,
    reel_id INT NOT NULL REFERENCES reels(id),
    reel_used_for VARCHAR(20) NOT NULL,
    consumed_weight_kg NUMERIC(10,2) NOT NULL,
    bit_reel_remaining_kg NUMERIC(10,2) NOT NULL,
    cutting_size_cm NUMERIC(8,2) NOT NULL,
    two_ply_qty INT NOT NULL DEFAULT 0,
    paper_sheet_qty INT NOT NULL DEFAULT 0,
    waste_kg NUMERIC(10,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE machine_stage_logs (
    id SERIAL PRIMARY KEY,
    work_order_id INT NOT NULL REFERENCES work_orders(id),
    machine_code VARCHAR(30) NOT NULL,
    operator_id INT NOT NULL REFERENCES users(id),
    log_date DATE NOT NULL,
    board_size VARCHAR(40),
    ply INT,
    input_qty INT NOT NULL,
    output_qty INT NOT NULL,
    waste_qty INT NOT NULL DEFAULT 0,
    ups_multiplier INT NOT NULL DEFAULT 1,
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'FORWARDED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE dispatches (
    id SERIAL PRIMARY KEY,
    dispatch_no VARCHAR(60) UNIQUE NOT NULL,
    po_item_id INT NOT NULL REFERENCES po_items(id),
    work_order_id INT REFERENCES work_orders(id),
    dispatched_qty INT NOT NULL,
    vehicle_no VARCHAR(40),
    dispatch_date DATE NOT NULL,
    confirmed_by_pa_id INT REFERENCES users(id),
    forwarded_to_accounts_at TIMESTAMPTZ,
    billing_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
);

CREATE TABLE sale_bills (
    id SERIAL PRIMARY KEY,
    invoice_no VARCHAR(60) UNIQUE NOT NULL,
    customer_id INT NOT NULL REFERENCES parties(id),
    bill_date DATE NOT NULL,
    sale_type VARCHAR(20) NOT NULL,
    hsn_code VARCHAR(20) NOT NULL,
    dispatch_id INT REFERENCES dispatches(id),
    total_qty INT NOT NULL,
    subtotal NUMERIC(12,2) NOT NULL,
    cgst NUMERIC(12,2) NOT NULL,
    sgst NUMERIC(12,2) NOT NULL,
    total_amount NUMERIC(12,2) NOT NULL,
    entered_by INT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
