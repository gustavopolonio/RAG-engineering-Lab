BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS poc_chunk_embeddings (
    index_id text NOT NULL,
    filename text NOT NULL,
    start_offset integer NOT NULL CHECK (start_offset >= 0),
    end_offset integer NOT NULL CHECK (end_offset > start_offset),
    content text NOT NULL,
    model text NOT NULL,
    embedding vector(1536) NOT NULL,
    PRIMARY KEY (index_id, filename, start_offset)
);

COMMIT;
