-- 店舗マスタ
CREATE TABLE IF NOT EXISTS stores (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    address VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 動作確認用データ
INSERT INTO stores (
    name,
    address
) VALUES (
    'Restaurant AI Test Store',
    '東京都'
);
