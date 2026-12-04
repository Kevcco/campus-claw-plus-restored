import type { Principal } from '../auth/client'

// Presentation only: authorization still comes from the authenticated principal.
export type ClassroomRole = Principal['role']
export function roleCopy(role: ClassroomRole) {
  const teacher = role === 'teacher'
  return {
    space: teacher ? '教师教学空间' : '学生学习空间',
    home: teacher ? '教学工作台' : '学习工作台',
    materials: teacher ? '教学资料' : '学习资料',
    assignments: teacher ? '作业管理' : '我的作业',
    assistant: teacher ? '教学助手' : '学习助手',
    settings: teacher ? '教学助手设置' : '学习助手设置',
    skills: teacher ? '教学技能' : '学习技能',
    tools: teacher ? '教学工具' : '学习工具',
    memory: teacher ? '教学助手记忆' : '学习记忆',
  }
}
