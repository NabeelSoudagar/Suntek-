import { Router } from 'express';
import { z } from 'zod';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const uuid = z.uuid();
const timestamp = z.iso.datetime({ offset: true });
const taskFields = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000),
  status: z.enum(['pending', 'in_progress', 'completed']),
});
const logFields = z.strictObject({ started_at: timestamp, ended_at: timestamp });
const validInterval = value => Date.parse(value.ended_at) > Date.parse(value.started_at)
  && Date.parse(value.ended_at) <= Date.now();

function validate(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const { path, message } = result.error.issues[0];
    throw new ApiError(400, path.length ? path.join('.') + ': ' + message : message);
  }
  return result.data;
}

function unpack({ data, error }, conflict = 'This change conflicts with an existing record.') {
  if (error?.code === '23505') throw new ApiError(409, conflict);
  if (error?.code === '23503') throw new ApiError(404, 'Task not found.');
  if (error?.code === '23514') throw new ApiError(400, 'Invalid record values.');
  if (error) throw error;
  return data;
}

function required(row, message) {
  if (!row) throw new ApiError(404, message);
  return row;
}

async function allRows(query, sortField) {
  const rows = [];
  for (let offset = 0; ; offset += 200) {
    const page = unpack(await query().order(sortField, { ascending: false })
      .order('id').range(offset, offset + 199));
    rows.push(...page);
    if (page.length < 200) return rows;
  }
}

const tasks = req => req.db.from('tasks');
const logs = req => req.db.from('time_logs');

async function findTask(req, id) {
  return required(unpack(await tasks(req).select().eq('owner_id', req.userId)
    .eq('id', id).maybeSingle()), 'Task not found.');
}

export function createRouter() {
  const router = Router();

  router.get('/tasks', async (req, res) => {
    res.json(await allRows(() => tasks(req).select().eq('owner_id', req.userId), 'created_at'));
  });
  router.post('/tasks', async (req, res) => {
    const values = validate(taskFields.partial({ description: true, status: true }), req.body);
    res.status(201).json(unpack(await tasks(req).insert({ ...values, owner_id: req.userId }).select().single()));
  });
  router.get('/tasks/:id', async (req, res) => res.json(await findTask(req, validate(uuid, req.params.id))));
  router.patch('/tasks/:id', async (req, res) => {
    const id = validate(uuid, req.params.id);
    const values = validate(taskFields.partial().refine(v => Object.keys(v).length > 0, 'Provide a task field.'), req.body);
    const row = unpack(await tasks(req).update(values).eq('owner_id', req.userId).eq('id', id).select().maybeSingle());
    res.json(required(row, 'Task not found.'));
  });
  router.delete('/tasks/:id', async (req, res) => {
    const id = validate(uuid, req.params.id);
    const row = unpack(await tasks(req).delete().eq('owner_id', req.userId).eq('id', id).select('id').maybeSingle());
    required(row, 'Task not found.');
    res.sendStatus(204);
  });

  router.post('/tasks/:id/start', async (req, res) => {
    const id = validate(uuid, req.params.id);
    await findTask(req, id);
    const result = await logs(req).insert({ owner_id: req.userId, task_id: id }).select().single();
    res.status(201).json(unpack(result, 'A timer is already running. Stop it before starting another.'));
  });
  router.post('/tasks/:id/stop', async (req, res) => {
    const id = validate(uuid, req.params.id);
    const { logId } = validate(z.strictObject({ logId: uuid }), req.body);
    const row = unpack(await logs(req).update({ ended_at: new Date().toISOString() })
      .eq('owner_id', req.userId).eq('task_id', id).eq('id', logId)
      .is('ended_at', null).select().maybeSingle());
    res.json(required(row, 'Running session not found.'));
  });

  router.get('/logs', async (req, res) => {
    const query = validate(z.strictObject({ taskId: uuid.optional() }), req.query);
    res.json(await allRows(() => {
      const selection = logs(req).select().eq('owner_id', req.userId);
      return query.taskId ? selection.eq('task_id', query.taskId) : selection;
    }, 'started_at'));
  });
  router.get('/logs/:id', async (req, res) => {
    const id = validate(uuid, req.params.id);
    const row = unpack(await logs(req).select().eq('owner_id', req.userId).eq('id', id).maybeSingle());
    res.json(required(row, 'Time log not found.'));
  });
  router.post('/logs', async (req, res) => {
    const values = validate(logFields.extend({ task_id: uuid }).refine(validInterval, 'Enter an ordered interval ending in the past.'), req.body);
    await findTask(req, values.task_id);
    res.status(201).json(unpack(await logs(req).insert({ ...values, owner_id: req.userId }).select().single()));
  });
  router.patch('/logs/:id', async (req, res) => {
    const id = validate(uuid, req.params.id);
    const values = validate(logFields.refine(validInterval, 'Enter an ordered interval ending in the past.'), req.body);
    const row = unpack(await logs(req).update(values).eq('owner_id', req.userId).eq('id', id)
      .not('ended_at', 'is', null).select().maybeSingle());
    res.json(required(row, 'Finished time log not found.'));
  });
  router.delete('/logs/:id', async (req, res) => {
    const id = validate(uuid, req.params.id);
    const row = unpack(await logs(req).delete().eq('owner_id', req.userId).eq('id', id).select('id').maybeSingle());
    required(row, 'Time log not found.');
    res.sendStatus(204);
  });
  return router;
}

