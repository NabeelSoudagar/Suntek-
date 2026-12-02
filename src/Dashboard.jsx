import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Brand } from './Brand.jsx';
import { duration, logDuration, statuses, summarize } from './time.js';

const calendar = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function TaskForm({ task, save, cancel, busy }) {
  return <form className="task-edit stack" onSubmit={event => {
    event.preventDefault();
    save(Object.fromEntries(new FormData(event.currentTarget)));
  }}>
    <label>Title<input name="title" defaultValue={task.title} required maxLength={160} /></label>
    <label>Description<textarea name="description" defaultValue={task.description} maxLength={4000} rows={3} /></label>
    <label>Status<select name="status" defaultValue={task.status}>
      {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <div className="actions"><button className="primary" disabled={busy}>Save changes</button>
      <button type="button" onClick={cancel}>Cancel</button></div>
  </form>;
}

function TaskList({ tasks, logs, active, now, busy, run }) {
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const totals = new Map();
  for (const log of logs) totals.set(log.task_id, (totals.get(log.task_id) || 0) + logDuration(log, now));

  return <>
    <form className="add-task" onSubmit={async event => {
      event.preventDefault();
      if (await run('/tasks', 'POST', { title: input })) setInput('');
    }}>
      <label>New task<input value={input} onChange={event => setInput(event.target.value)}
        placeholder="e.g. Follow up with the designer" maxLength={160} required /></label>
      <button className="primary" disabled={busy || !input.trim()}>Add task</button>
    </form>
    <section className="panel" aria-labelledby="tasks-heading">
      <div className="section-heading"><h2 id="tasks-heading">All tasks</h2><span>{tasks.length} total</span></div>
      {!tasks.length && <p className="empty">Add your first task to start tracking time.</p>}
      {tasks.map(task => {
        const running = active?.task_id === task.id;
        const path = '/tasks/' + task.id;
        return <article className="task" key={task.id}>
          <div className="task-row">
            <div className="task-name"><h3>{task.title}</h3>{task.description && <p>{task.description}</p>}
              <span className={'status ' + task.status}>{statuses[task.status]}</span></div>
            <div className="task-controls">
              <span className="task-time"><span>Total time</span><strong>{duration(totals.get(task.id) || 0)}</strong></span>
              <div className="actions">
                <button className={running ? 'stop' : 'start'} disabled={busy || (!!active && !running)}
                  aria-label={(running ? 'Stop ' : 'Start ') + task.title} onClick={() => running
                    ? run(path + '/stop', 'POST', { logId: active.id }) : run(path + '/start', 'POST')}>
                  {running ? '■ Stop' : '▶ Start'}</button>
                <button disabled={busy} onClick={() => { setEditing(task.id); setDeleting(null); }}>Edit</button>
                <button className="danger-text" disabled={busy}
                  onClick={() => { setDeleting(task.id); setEditing(null); }}>Delete</button>
              </div>
            </div>
          </div>
          {editing === task.id && <TaskForm task={task} busy={busy} cancel={() => setEditing(null)}
            save={async values => { if (await run(path, 'PATCH', values)) setEditing(null); }} />}
          {deleting === task.id && <div className="confirm">
            <span>Delete this task and its time logs?</span>
            <div className="actions"><button className="stop" disabled={busy}
              onClick={async () => { if (await run(path, 'DELETE')) setDeleting(null); }}>Delete task</button>
              <button onClick={() => setDeleting(null)}>Cancel</button></div>
          </div>}
        </article>;
      })}
    </section>
  </>;
}

function TimeLogs({ tasks, logs, now, busy, run }) {
  const [deleting, setDeleting] = useState(null);
  const titles = new Map(tasks.map(task => [task.id, task.title]));
  return <section className="panel" aria-labelledby="logs-heading">
    <div className="section-heading"><h2 id="logs-heading">Time logs</h2><span>{logs.length} sessions</span></div>
    {!logs.length && <p className="empty">Start a timer on a task to record your first session.</p>}
    {logs.map(log => <article className="task" key={log.id}>
      <div className="task-row">
        <div className="task-name"><h3>{titles.get(log.task_id) || 'Task'}</h3>
          <p>{dateTime.format(new Date(log.started_at))} {log.ended_at
            ? '– ' + dateTime.format(new Date(log.ended_at)) : '· Running'}</p></div>
        <div className="task-controls"><strong className="mono">{duration(logDuration(log, now))}</strong>
          {log.ended_at && <button className="danger-text" disabled={busy}
            onClick={() => setDeleting(log.id)}>Delete</button>}</div>
      </div>
      {deleting === log.id && <div className="confirm"><span>Delete this time log?</span>
        <div className="actions"><button className="stop" disabled={busy}
          onClick={async () => { if (await run('/logs/' + log.id, 'DELETE')) setDeleting(null); }}>Delete log</button>
          <button onClick={() => setDeleting(null)}>Cancel</button></div>
      </div>}
    </article>)}
  </section>;
}

function DailySummary({ summary }) {
  const groups = [
    ['Tasks worked on', summary.worked, 'No time tracked today.'],
    ['Completed today', summary.completed, 'No tasks completed today.'],
    ['Open tasks', summary.outstanding, 'No pending or in-progress tasks.'],
  ];
  return <div className="summary-grid">
    {groups.map(([title, tasks, empty]) => <section className="panel summary-panel" key={title}>
      <div className="section-heading"><h2>{title}</h2><span>{tasks.length}</span></div>
      {tasks.length ? <ul>{tasks.map(task => <li key={task.id}><strong>{task.title}</strong>
        <span className={'status ' + task.status}>{statuses[task.status]}</span></li>)}</ul> : <p className="empty">{empty}</p>}
    </section>)}
  </div>;
}

export function Dashboard({ email, api, signOut, authError }) {
  const [data, setData] = useState(null);
  const [view, setView] = useState('Tasks');
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const locked = useRef(false);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const [tasks, logs] = await Promise.all([api('/tasks'), api('/logs')]);
      if (id === requestId.current) setData({ tasks, logs });
    } catch (failure) {
      if (id === requestId.current) setError(failure.message);
    }
  }, [api]);

  useEffect(() => {
    refresh();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const onFocus = () => { if (!locked.current) refresh(); };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(clock);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  async function run(path, method, values) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await api(path, { method, body: values ? JSON.stringify(values) : undefined });
      await refresh();
      return true;
    } catch (failure) {
      setError(failure.message);
      await refresh();
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const summary = data && summarize(data.tasks, data.logs, now);
  const active = data?.logs.find(log => !log.ended_at);
  const activeTask = data?.tasks.find(task => task.id === active?.task_id);

  return <>
    <header><div className="header-inner"><Brand /><div className="account"><span>{email}</span>
      <button onClick={signOut}>Sign out</button></div></div></header>
    <main className="dashboard">
      <div className="hero"><div><p className="date">{calendar.format(now)}</p><h1>Your workspace</h1></div>
        {active && <div className="active-timer"><div><span>Timer running</span><strong>{activeTask?.title || 'Task'}</strong></div>
          <strong className="mono" role="timer">{duration(logDuration(active, now))}</strong>
          <button className="stop" disabled={busy}
            onClick={() => run('/tasks/' + active.task_id + '/stop', 'POST', { logId: active.id })}>■ Stop</button></div>}
      </div>
      {(error || authError) && <div className="error" role="alert">{error || authError}
        {error && !data && <button onClick={() => { setError(''); refresh(); }}>Retry</button>}</div>}
      {!data && !error && <p role="status">Loading your workspace…</p>}
      {summary && <>
        <div className="stats">
          <div className="stat featured"><span>Time tracked today</span><strong className="mono">{duration(summary.tracked)}</strong></div>
          <div className="stat"><span>Tasks worked on</span><strong>{summary.worked.length}</strong></div>
          <div className="stat"><span>Completed today</span><strong>{summary.completed.length}</strong></div>
          <div className="stat"><span>Open tasks</span><strong>{summary.outstanding.length}</strong></div>
        </div>
        <nav aria-label="Workspace views">{['Tasks', 'Time logs', 'Daily summary'].map(item =>
          <button key={item} aria-pressed={item === view} onClick={() => setView(item)}>{item}</button>)}</nav>
        {view === 'Tasks' && <TaskList {...data} {...{ active, now, busy, run }} />}
        {view === 'Time logs' && <TimeLogs {...data} {...{ now, busy, run }} />}
        {view === 'Daily summary' && <DailySummary summary={summary} />}
      </>}
    </main>
  </>;
}

