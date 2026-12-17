-- TodoHeap: AI 对话会话跨设备同步
-- id 由客户端生成; 冲突按客户端 updated_at 新者覆盖, 不挂服务器 updated_at 触发器
-- 删除先写 deleted_at 墓碑, 其他设备同步后删除本地副本

CREATE TABLE agent_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '新对话',
    mode TEXT NOT NULL DEFAULT 'plan',
    messages JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ DEFAULT NULL
);

COMMENT ON TABLE agent_sessions IS 'AI 对话会话; messages 只存文字与图片元数据, 图片本体留在本机 IndexedDB';
COMMENT ON COLUMN agent_sessions.deleted_at IS '删除墓碑时间; 非空表示已删除, 供其他设备同步删除';

CREATE INDEX idx_agent_sessions_user_updated ON agent_sessions (user_id, updated_at DESC);

ALTER TABLE agent_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own agent sessions" ON agent_sessions FOR SELECT
    USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Users can insert own agent sessions" ON agent_sessions FOR INSERT
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Users can update own agent sessions" ON agent_sessions FOR UPDATE
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Users can delete own agent sessions" ON agent_sessions FOR DELETE
    USING (user_id = (SELECT auth.uid()));
