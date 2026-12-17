// 对话会话的远端读写：agent_sessions 表按用户隔离，删除以 deleted_at 墓碑同步
import { supabase } from '@/lib/supabase'

const COLUMNS = 'id, title, mode, messages, created_at, updated_at, deleted_at'

// 请求快照只供本机查看，图片本体只存本机 IndexedDB：远端只留文字与图片元数据
const stripForRemote = (messages) => {
  try {
    return JSON.parse(JSON.stringify(Array.isArray(messages) ? messages : [], (key, value) => (
      key === 'requests' || key === 'dataUrl' ? undefined : value
    )))
  } catch {
    return []
  }
}

const toSession = (row) => ({
  id: row.id,
  title: row.title || '新对话',
  mode: row.mode || 'plan',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at || null,
  messages: Array.isArray(row.messages) ? row.messages : []
})

export const fetchAgentSessions = async (userId) => {
  if (!userId) return { success: true, data: [] }
  try {
    const { data, error } = await supabase
      .from('agent_sessions')
      .select(COLUMNS)
      .eq('user_id', userId)

    if (error) return { success: false, error }
    return { success: true, data: (data || []).map(toSession) }
  } catch (error) {
    return { success: false, error }
  }
}

export const saveAgentSessions = async (userId, sessions) => {
  if (!userId || !sessions?.length) return { success: true, data: [] }
  try {
    const ids = sessions.map((session) => session.id)
    const { data: existing, error: readError } = await supabase
      .from('agent_sessions')
      .select('id, updated_at')
      .eq('user_id', userId)
      .in('id', ids)
    if (readError) return { success: false, error: readError }
    const remoteUpdated = new Map((existing || []).map((row) => [row.id, String(row.updated_at || '')]))

    // 远端更新时间更晚时跳过，避免旧本机副本覆盖其他设备的新内容
    const rows = sessions
      .filter((session) => {
        const remote = remoteUpdated.get(session.id)
        return !remote || String(session.updatedAt) >= remote
      })
      .map((session) => ({
        id: session.id,
        user_id: userId,
        title: session.title || '新对话',
        mode: session.mode || 'plan',
        messages: stripForRemote(session.messages),
        created_at: session.createdAt,
        updated_at: session.updatedAt,
        deleted_at: session.deletedAt || null
      }))
    if (!rows.length) return { success: true, data: [] }

    const { error } = await supabase
      .from('agent_sessions')
      .upsert(rows, { onConflict: 'id' })

    if (error) return { success: false, error }
    return { success: true, data: [] }
  } catch (error) {
    return { success: false, error }
  }
}
