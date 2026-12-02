export const statuses = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
};

export function duration(milliseconds) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return [hours, minutes, total % 60].map(part => String(part).padStart(2, '0')).join(':');
}

export function logDuration(log, now) {
  return Math.max(0, (log.ended_at ? Date.parse(log.ended_at) : now) - Date.parse(log.started_at));
}

export function summarize(tasks, logs, now) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const worked = new Set();
  let tracked = 0;
  for (const log of logs) {
    const overlap = Math.min(end.getTime(), log.ended_at ? Date.parse(log.ended_at) : now)
      - Math.max(start.getTime(), Date.parse(log.started_at));
    if (overlap <= 0) continue;
    tracked += overlap;
    worked.add(log.task_id);
  }

  return {
    tracked,
    worked: tasks.filter(task => worked.has(task.id)),
    completed: tasks.filter(task => {
      const completed = Date.parse(task.completed_at);
      return completed >= start.getTime() && completed < end.getTime();
    }),
    outstanding: tasks.filter(task => task.status !== 'completed'),
  };
}

