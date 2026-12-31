import { config } from "./config";

export const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS kb_chunks (
  id serial PRIMARY KEY,
  section text NOT NULL,
  content text NOT NULL,
  tokens int NOT NULL,
  embedding vector(${config.embeddingDims}) NOT NULL,
  search tsvector GENERATED ALWAYS AS (to_tsvector('english', section || ' ' || content)) STORED
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  resume_profile jsonb,
  resume_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversations_user ON conversations(user_id, updated_at DESC);

-- Human and AI sentiment are separate columns, so neither can overwrite the other.
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  attachment text,
  jobs jsonb,
  sources jsonb,
  question_type text,
  human_feedback text CHECK (human_feedback IN ('happy', 'neutral', 'not_happy')),
  ai_sentiment text CHECK (ai_sentiment IN ('happy', 'neutral', 'not_happy')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages(conversation_id, created_at);

-- One row per model call. query_id is the assistant message that the call helped to write.
-- No foreign keys: cost history must survive when a user deletes a chat.
CREATE TABLE IF NOT EXISTS llm_calls (
  id bigserial PRIMARY KEY,
  conversation_id uuid,
  query_id uuid,
  stage text NOT NULL,
  model text NOT NULL,
  input_tokens int NOT NULL,
  output_tokens int NOT NULL,
  estimated boolean NOT NULL DEFAULT false,
  cost_usd double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS llm_calls_query ON llm_calls(query_id);
CREATE INDEX IF NOT EXISTS llm_calls_time ON llm_calls(created_at);
`;
